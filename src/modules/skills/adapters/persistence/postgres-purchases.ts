import type { Sequelize, Transaction } from 'sequelize'
import {
  createQueryRows
  , isUniqueViolation
} from '../../../../platform/database/query'
import { recordOperation } from '../../../../platform/operations'
import type { PurchaseRepository } from '../../application/ports'
import type { InventoryItem, Purchase } from '../../domain/purchase'

const PURCHASE_COLUMNS = `id, farmer_id AS "farmerId", skill_id AS "skillId"
  , units, unit_price AS "unitPrice", consumable, status, version
  , created_at AS "createdAt"`

const PAYMENT_ACTIONS = {
  APPROVED: 'PURCHASE_APPROVED'
  , REJECTED: 'PURCHASE_REJECTED'
} as const

export function createPostgresPurchaseRepository (
  database: Sequelize
): PurchaseRepository {
  const queryRows = createQueryRows(database)

  async function findOne (
    sql: string
    , bind: unknown[]
    , transaction: Transaction | null = null
  ): Promise<Purchase | null> {
    const [purchase] = await queryRows<Purchase>(
      `SELECT ${PURCHASE_COLUMNS} FROM purchases WHERE ${sql}`
      , bind, transaction)
    return purchase ?? null
  }

  return {
    findByIdempotencyKey: async function findByIdempotencyKey (
      farmerId
      , idempotencyKey
    ) {
      return await findOne('farmer_id = $1 AND idempotency_key = $2'
        , [farmerId, idempotencyKey])
    }
    , findById: async function findById (id) {
      return await findOne('id = $1', [id])
    }
    // ON CONFLICT leaves a concurrent repeat without a row (R4).
    , create: async function create (purchase, requestId) {
      try {
        return await database.transaction(async function save (transaction) {
          const [created] = await queryRows<Purchase>(`
            INSERT INTO purchases (farmer_id, skill_id, units, unit_price
              , consumable, idempotency_key)
            VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (farmer_id, idempotency_key) DO NOTHING
            RETURNING ${PURCHASE_COLUMNS}
          `, [purchase.farmerId, purchase.skillId, purchase.units
            , purchase.unitPrice, purchase.consumable
            , purchase.idempotencyKey], transaction)
          if (created === undefined) {
            return { status: 'repeated' } as const
          }
          await recordOperation(database, transaction, {
            actor: { type: 'user', id: purchase.farmerId }
            , action: 'PURCHASE_STARTED'
            , entityType: 'purchase'
            , entityId: created.id
            , requestId
          })
          return { status: 'created', purchase: created } as const
        })
      } catch (error) {
        // The second purchase of a Skill that is never spent (ADR-0012).
        if (isUniqueViolation(error, 'purchases_one_non_consumable')) {
          return { status: 'owned' }
        }
        throw error
      }
    }
    // One conditional UPDATE decides: a newer version, and only from
    // pending. The units enter the inventory in the same transaction, so a
    // repeated or concurrent answer never delivers them twice (F15, R4).
    , applyPayment: async function applyPayment (purchaseId, payment) {
      return await database.transaction(async function apply (transaction) {
        const [changed] = await queryRows<Purchase>(`
          UPDATE purchases SET status = $2, version = $3
          WHERE id = $1 AND version < $3 AND status = 'PENDING'
          RETURNING ${PURCHASE_COLUMNS}
        `, [purchaseId, payment.status, payment.version], transaction)
        if (changed === undefined) {
          const exists = await findOne('id = $1', [purchaseId], transaction)
          return exists === null ? 'not-found' : 'stale'
        }
        if (changed.status === 'PENDING') {
          return 'applied'
        }
        if (changed.status === 'APPROVED') {
          await queryRows(`
            INSERT INTO inventory (farmer_id, skill_id, available)
            VALUES ($1, $2, $3)
            ON CONFLICT (farmer_id, skill_id)
            DO UPDATE SET available = inventory.available + excluded.available
            RETURNING farmer_id
          `, [changed.farmerId, changed.skillId, changed.units], transaction)
        }
        await recordOperation(database, transaction, {
          actor: { type: 'service', id: 'payments' }
          , action: PAYMENT_ACTIONS[changed.status]
          , entityType: 'purchase'
          , entityId: purchaseId
          , requestId: null
        })
        return 'applied'
      })
    }
    , listPendingSince: async function listPendingSince (createdBefore) {
      return await queryRows<Purchase>(`SELECT ${PURCHASE_COLUMNS}
        FROM purchases WHERE status = 'PENDING' AND created_at < $1
        ORDER BY created_at`, [createdBefore])
    }
    , inventoryOf: async function inventoryOf (farmerId) {
      return await queryRows<InventoryItem>(`
        SELECT i.skill_id AS "skillId", s.name, i.available, i.reserved
        FROM inventory i JOIN skills s ON s.id = i.skill_id
        WHERE i.farmer_id = $1 ORDER BY s.name
      `, [farmerId])
    }
  }
}
