import { QueryTypes, type Sequelize, type Transaction } from 'sequelize'
import { recordOperation } from '../../../../platform/operations'
import { publishNotice } from '../../../../platform/queue/outbox'
import type {
  AuraRollRepository
  , FindRolls
  , FindSecondChances
  , RollTransaction
  , UsedSecondChance
} from '../../application/ports'
import {
  type AuraRoll
  , ROLL_REGISTERED_NOTICE
  , type RollStatus
} from '../../domain/aura-roll'

const ROLL_COLUMNS = `id, battle_id AS "battleId", farmer_id AS "farmerId"
  , description, evidence, status, registered_at AS "registeredAt"
  , in_review_since AS "inReviewSince"`

export function createPostgresAuraRollRepository (
  database: Sequelize
): AuraRollRepository {
  async function queryRolls (
    sql: string
    , bind: unknown[]
    , transaction: RollTransaction | null = null
  ): Promise<AuraRoll[]> {
    return await database.query<AuraRoll>(sql, {
      bind
      , transaction: transaction as Transaction | null
      , type: QueryTypes.SELECT
    })
  }

  // Changes the state only from the expected one, and tells whether it did:
  // a repeated notice or a second moderator changes nothing (ADR-0002, R4).
  async function changeStatus (
    id: string
    , from: RollStatus
    , to: RollStatus
    , transaction: RollTransaction
  ): Promise<boolean> {
    // A roll that goes to review keeps when, for the metrics (ADR-0009).
    const [, changed] = await database.query(`
      UPDATE aura_rolls SET status = $3
        , in_review_since = CASE WHEN $3 = 'IN_REVIEW' THEN now()
          ELSE in_review_since END
      WHERE id = $1 AND status = $2`
    , {
      bind: [id, from, to]
      , transaction: transaction as Transaction
      , type: QueryTypes.UPDATE
    })
    return changed === 1
  }

  return {
    runInTransaction: async function runInTransaction (work) {
      return await database.transaction(work)
    }
    , findByIdempotencyKey: async function findByIdempotencyKey (
      farmerId
      , idempotencyKey
      , transaction
    ) {
      const [roll] = await queryRolls(`SELECT ${ROLL_COLUMNS} FROM aura_rolls
        WHERE farmer_id = $1 AND idempotency_key = $2`
      , [farmerId, idempotencyKey], transaction)
      return roll ?? null
    }
    // The roll, its notice and its operation are written in one transaction,
    // so they exist all or none (ADR-0005). ON CONFLICT leaves a concurrent
    // repeat without a row, and then nothing else is written (R4).
    , insert: async function insert (roll, requestId, transaction) {
      const [created] = await queryRolls(`
        INSERT INTO aura_rolls
          (battle_id, farmer_id, idempotency_key, description, evidence)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (farmer_id, idempotency_key) DO NOTHING
        RETURNING ${ROLL_COLUMNS}
      `, [roll.battleId, roll.farmerId, roll.idempotencyKey, roll.description
        , roll.evidence], transaction)
      if (created === undefined) {
        return null
      }
      const sqlTransaction = transaction as Transaction
      await publishNotice(database, sqlTransaction, {
        type: ROLL_REGISTERED_NOTICE
        , payload: { rollId: created.id }
      })
      await recordOperation(database, sqlTransaction, {
        actor: { type: 'user', id: roll.farmerId }
        , action: 'ROLL_REGISTERED'
        , entityType: 'aura-roll'
        , entityId: created.id
        , requestId
      })
      return created
    }
    , findById: async function findById (id) {
      const [roll] = await queryRolls(
        `SELECT ${ROLL_COLUMNS} FROM aura_rolls WHERE id = $1`, [id])
      return roll ?? null
    }
    , leavePending: async function leavePending (id, outcome, transaction) {
      return await changeStatus(id, 'PENDING', outcome, transaction)
    }
    , listInReview: async function listInReview (excludedBattleIds, limit) {
      return await queryRolls(`SELECT ${ROLL_COLUMNS} FROM aura_rolls
        WHERE status = 'IN_REVIEW' AND battle_id <> ALL($1::uuid[])
        ORDER BY registered_at, id LIMIT $2`, [excludedBattleIds, limit])
    }
    , leaveReview: async function leaveReview (id, outcome, transaction) {
      return await changeStatus(id, 'IN_REVIEW', outcome, transaction)
    }
    , hasSecondChance: async function hasSecondChance (rollId, transaction) {
      const found = await database.query(
        'SELECT 1 FROM second_chances WHERE roll_id = $1'
        , { bind: [rollId]
          , transaction: (transaction ?? null) as Transaction | null
          , type: QueryTypes.SELECT })
      return found.length === 1
    }
    , returnToPending: async function returnToPending (id, transaction) {
      return await changeStatus(id, 'EVALUATED', 'PENDING', transaction)
    }
    // The same notice as a new roll, so the evaluation worker asks the AI
    // again (ADR-0016, point 2). The roll is already pending, so its
    // conditional UPDATE takes it.
    , insertSecondChance: async function insertSecondChance (
      secondChance
      , requestId
      , transaction
    ) {
      const sqlTransaction = transaction as Transaction
      const created = await database.query<{ id: string }>(`
        INSERT INTO second_chances (roll_id, event_id, farmer_id, skill)
        VALUES ($1, $2, $3, $4::jsonb)
        ON CONFLICT (roll_id) DO NOTHING
        RETURNING id
      `, {
        bind: [secondChance.rollId, secondChance.eventId
          , secondChance.farmerId, JSON.stringify(secondChance.skill)]
        , transaction: sqlTransaction
        , type: QueryTypes.SELECT
      })
      if (created.length === 0) {
        return false
      }
      await publishNotice(database, sqlTransaction, {
        type: ROLL_REGISTERED_NOTICE
        , payload: { rollId: secondChance.rollId }
      })
      await recordOperation(database, sqlTransaction, {
        actor: { type: 'user', id: secondChance.farmerId }
        , action: 'SECOND_CHANCE_USED'
        , entityType: 'aura-roll'
        , entityId: secondChance.rollId
        , requestId
      })
      return true
    }
  }
}

// The rolls that other modules explain, by id (F19, ADR-0014).
export function createRollsReading (database: Sequelize): FindRolls {
  return async function findRolls (ids) {
    return await database.query<AuraRoll>(`SELECT ${ROLL_COLUMNS}
      FROM aura_rolls WHERE id = ANY($1::uuid[])`
    , { bind: [ids], type: QueryTypes.SELECT })
  }
}

// The Second Chances of the events that the history of F19 explains: each
// event has at most one, because a roll has at most one (ADR-0016).
export function createSecondChancesReading (
  database: Sequelize
): FindSecondChances {
  return async function findSecondChances (eventIds) {
    return await database.query<UsedSecondChance>(`SELECT id
      , roll_id AS "rollId", event_id AS "eventId", farmer_id AS "farmerId"
      , skill, used_at AS "usedAt"
      FROM second_chances WHERE event_id = ANY($1::uuid[])`
    , { bind: [eventIds], type: QueryTypes.SELECT })
  }
}
