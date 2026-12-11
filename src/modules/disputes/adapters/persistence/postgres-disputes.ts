import type { Sequelize, Transaction } from 'sequelize'
import { createQueryRows } from '../../../../platform/database/query'
import { recordOperation } from '../../../../platform/operations'
import type {
  DisputeStore
  , DisputeTransaction
  , FindDisputesOfEvents
  , NewResolution
} from '../../application/ports'
import type {
  Dispute
  , DisputeOfEvent
  , Resolution
} from '../../domain/dispute'

const DISPUTE_COLUMNS = `id, event_id AS "eventId", battle_id AS "battleId"
  , farmer_id AS "farmerId", reason, created_at AS "createdAt"`

const RESOLUTION_COLUMNS = `id, dispute_id AS "disputeId"
  , moderator_id AS "moderatorId", decision, resolved_at AS "resolvedAt"`

const PENDING = `NOT EXISTS (SELECT 1 FROM dispute_resolutions r
  WHERE r.dispute_id = d.id)`

export function createPostgresDisputeStore (database: Sequelize): DisputeStore {
  const query = createQueryRows(database)

  // The transaction comes opaque from the application (ADR-0002).
  async function queryRows<T extends object> (
    sql: string
    , bind: unknown[]
    , transaction: DisputeTransaction | null = null
  ): Promise<T[]> {
    return await query<T>(sql, bind, transaction as Transaction | null)
  }

  async function recordResolution (
    resolution: Omit<NewResolution, 'decision'>
    , transaction: DisputeTransaction
  ): Promise<void> {
    await recordOperation(database, transaction as Transaction, {
      actor: { type: 'user', id: resolution.moderatorId }
      , action: 'DISPUTE_RESOLVED'
      , entityType: 'dispute'
      , entityId: resolution.disputeId
      , requestId: resolution.requestId
    })
  }

  return {
    runInTransaction: async function runInTransaction (work) {
      return await database.transaction(work)
    }
    , insertDispute: async function insertDispute (dispute, transaction) {
      const [created] = await queryRows<Dispute>(`
        INSERT INTO disputes (event_id, battle_id, farmer_id, reason)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (event_id, farmer_id) DO NOTHING
        RETURNING ${DISPUTE_COLUMNS}
      `, [dispute.eventId, dispute.battleId, dispute.farmerId, dispute.reason]
      , transaction)
      if (created === undefined) {
        return null
      }
      await recordOperation(database, transaction as Transaction, {
        actor: { type: 'user', id: dispute.farmerId }
        , action: 'DISPUTE_FILED'
        , entityType: 'dispute'
        , entityId: created.id
        , requestId: dispute.requestId
      })
      return created
    }
    , findDispute: async function findDispute (disputeId) {
      const [dispute] = await queryRows<Dispute>(`SELECT ${DISPUTE_COLUMNS}
        FROM disputes WHERE id = $1`, [disputeId])
      return dispute ?? null
    }
    , listPending: async function listPending (excludedBattleIds, limit) {
      return await queryRows<Dispute>(`SELECT ${DISPUTE_COLUMNS}
        FROM disputes d
        WHERE ${PENDING} AND NOT (battle_id = ANY ($1::uuid[]))
        ORDER BY created_at, id LIMIT $2`, [excludedBattleIds, limit])
    }
    // In the order of their ids, so two actions never wait for each other in
    // a circle. The annulment is read once the locks are held, so it sees a
    // resolution committed while it waited.
    , lockEventDisputes: async function lockEventDisputes (
      eventId
      , transaction
    ) {
      await queryRows(`SELECT id FROM disputes WHERE event_id = $1
        ORDER BY id FOR UPDATE`, [eventId], transaction)
      const [{ annulled }] = await queryRows<{ annulled: boolean }>(`
        SELECT EXISTS (SELECT 1 FROM disputes d
          JOIN dispute_resolutions r ON r.dispute_id = d.id
          WHERE d.event_id = $1 AND r.decision = 'ANNULLED') AS annulled
      `, [eventId], transaction)
      return { annulled }
    }
    , insertResolution: async function insertResolution (
      resolution
      , transaction
    ) {
      const [created] = await queryRows<Resolution>(`
        INSERT INTO dispute_resolutions (dispute_id, moderator_id, decision)
        VALUES ($1, $2, $3)
        ON CONFLICT (dispute_id) DO NOTHING
        RETURNING ${RESOLUTION_COLUMNS}
      `, [resolution.disputeId, resolution.moderatorId, resolution.decision]
      , transaction)
      if (created === undefined) {
        return null
      }
      await recordResolution(resolution, transaction)
      return created
    }
    , annulPending: async function annulPending (
      eventId
      , resolution
      , transaction
    ) {
      const annulled = await queryRows<{ disputeId: string }>(`
        INSERT INTO dispute_resolutions (dispute_id, moderator_id, decision)
        SELECT id, $2, 'ANNULLED' FROM disputes d
        WHERE event_id = $1 AND ${PENDING}
        RETURNING dispute_id AS "disputeId"
      `, [eventId, resolution.moderatorId], transaction)
      for (const { disputeId } of annulled) {
        await recordResolution({ ...resolution, disputeId }, transaction)
      }
    }
    // The operation of the Second Chance names its roll, and second_chances
    // its event, so these leave none of their own (ADR-0016, point 6).
    , voidPending: async function voidPending (eventId, transaction) {
      await queryRows(`
        INSERT INTO dispute_resolutions (dispute_id, moderator_id, decision)
        SELECT id, NULL, 'VOIDED' FROM disputes d
        WHERE event_id = $1 AND ${PENDING}
      `, [eventId], transaction)
    }
  }
}

interface DisputeRow extends Dispute {
  resolutionId: string | null
  moderatorId: string | null
  decision: Resolution['decision'] | 'VOIDED' | null
  resolvedAt: Date | null
}

function resolutionOf (row: DisputeRow): DisputeOfEvent['resolution'] {
  const { resolutionId, moderatorId, decision, resolvedAt } = row
  if (resolutionId === null || decision === null || resolvedAt === null) {
    return null
  }
  const resolution = { id: resolutionId, disputeId: row.id, resolvedAt }
  // The table keeps a Moderator for every decision but VOIDED (ADR-0016).
  return decision === 'VOIDED' || moderatorId === null
    ? { ...resolution, moderatorId: null, decision: 'VOIDED' }
    : { ...resolution, moderatorId, decision }
}

function toDisputeOfEvent (row: DisputeRow): DisputeOfEvent {
  const { id, eventId, battleId, farmerId, reason, createdAt } = row
  return { id, eventId, battleId, farmerId, reason, createdAt
    , resolution: resolutionOf(row) }
}

// The disputes of the events that the history of F19 explains, with their
// resolution, in the order they were filed (ADR-0014).
export function createDisputesReading (
  database: Sequelize
): FindDisputesOfEvents {
  const query = createQueryRows(database)
  return async function findDisputesOfEvents (eventIds) {
    // The columns of both tables, with their prefix: id is in both.
    const rows = await query<DisputeRow>(`SELECT d.id, d.event_id AS "eventId"
      , d.battle_id AS "battleId", d.farmer_id AS "farmerId", d.reason
      , d.created_at AS "createdAt", r.id AS "resolutionId"
      , r.moderator_id AS "moderatorId", r.decision
      , r.resolved_at AS "resolvedAt"
      FROM disputes d LEFT JOIN dispute_resolutions r ON r.dispute_id = d.id
      WHERE d.event_id = ANY($1::uuid[])
      ORDER BY d.created_at, d.id`, [eventIds])
    return rows.map(toDisputeOfEvent)
  }
}
