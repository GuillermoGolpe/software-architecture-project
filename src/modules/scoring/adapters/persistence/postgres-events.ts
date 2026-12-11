import type { Sequelize, Transaction } from 'sequelize'
import { createQueryRows } from '../../../../platform/database/query'
import { closeNotice } from '../../../../platform/queue/outbox'
import type {
  EventStore
  , ScoringTransaction
} from '../../application/ports'
import type { AuraEvent, BattleScore } from '../../domain/aura-event'
import type { StreakEvent } from '../../domain/aura-moment'
import type { CompensatingEntry } from '../../domain/score-change'

// Scores are BIGINT, which pg reads as text. As a double they come as a
// number, exact up to 2^53, far beyond any score of a battle.
export function scoreColumn (
  expression: string
  , alias: string = expression
): string {
  return `${expression}::float8 AS "${alias}"`
}

export const EVENT_COLUMNS = `id, sequence, roll_id AS "rollId"
  , battle_id AS "battleId", farmer_id AS "farmerId", category, impact
  , magnitude, evaluated_by AS "evaluatedBy", source_id AS "sourceId"
  , moderator_id AS "moderatorId", battle_rule_ids AS "battleRuleIds"
  , applied_rule_id AS "appliedRuleId", base_value AS "baseValue", result
  , applied_skill AS "appliedSkill"
  , ${scoreColumn('score_before', 'scoreBefore')}
  , ${scoreColumn('score_after', 'scoreAfter')}, created_at AS "createdAt"
  , invalidated_at AS "invalidatedAt"`

const COMPENSATION_COLUMNS = `id, event_id AS "eventId"
  , dispute_id AS "disputeId", battle_id AS "battleId"
  , farmer_id AS "farmerId", amount
  , ${scoreColumn('score_before', 'scoreBefore')}
  , ${scoreColumn('score_after', 'scoreAfter')}, sequence
  , created_at AS "createdAt"`

// Highest first.
export const BATTLE_SCORES = `SELECT farmer_id AS "farmerId"
  , ${scoreColumn('score')} FROM battle_scores WHERE battle_id = $1
  ORDER BY score DESC, farmer_id`

// An event is corrected when Second Chance invalidated it or a compensation
// takes it back. Both are checked, so it does not depend on the order in
// which stage 8 saves them. It receives a SQL expression, never a value.
export function isCorrected (eventIdSql: string): string {
  return `(EXISTS (SELECT 1 FROM aura_events invalidated
      WHERE invalidated.id = ${eventIdSql}
        AND invalidated.invalidated_at IS NOT NULL)
    OR EXISTS (SELECT 1 FROM compensating_entries compensation
      WHERE compensation.event_id = ${eventIdSql}))`
}

export function createPostgresEventStore (database: Sequelize): EventStore {
  const query = createQueryRows(database)

  // The transaction comes opaque from the application (ADR-0002).
  async function queryRows<T extends object> (
    sql: string
    , bind: unknown[]
    , transaction: ScoringTransaction | null = null
  ): Promise<T[]> {
    return await query<T>(sql, bind, transaction as Transaction | null)
  }

  return {
    runInTransaction: async function runInTransaction (work) {
      return await database.transaction(work)
    }
    , lockBattleSequence: async function lockBattleSequence (
      battleId
      , transaction
    ) {
      await queryRows(`INSERT INTO battle_sequences (battle_id) VALUES ($1)
        ON CONFLICT DO NOTHING`, [battleId], transaction)
      const [{ sequence }] = await queryRows<{ sequence: number }>(`
        SELECT last_sequence AS sequence FROM battle_sequences
        WHERE battle_id = $1 FOR UPDATE`, [battleId], transaction)
      return sequence
    }
    , setBattleSequence: async function setBattleSequence (
      battleId
      , sequence
      , transaction
    ) {
      await queryRows(`UPDATE battle_sequences SET last_sequence = $2
        WHERE battle_id = $1`, [battleId, sequence], transaction)
    }
    , lockBattleScore: async function lockBattleScore (
      battleId
      , farmerId
      , transaction
    ) {
      await queryRows(`INSERT INTO battle_scores (battle_id, farmer_id)
        VALUES ($1, $2) ON CONFLICT DO NOTHING`
      , [battleId, farmerId], transaction)
      const [{ score }] = await queryRows<{ score: number }>(`
        SELECT ${scoreColumn('score')} FROM battle_scores
        WHERE battle_id = $1 AND farmer_id = $2 FOR UPDATE`
      , [battleId, farmerId], transaction)
      return score
    }
    , standings: async function standings (battleId, transaction) {
      return await queryRows<BattleScore>(BATTLE_SCORES, [battleId]
        , transaction)
    }
    , streakEvents: async function streakEvents (
      battleId
      , farmerId
      , limit
      , transaction
    ) {
      return await queryRows<StreakEvent>(`SELECT id, result
        FROM aura_events event WHERE battle_id = $1 AND farmer_id = $2
          AND NOT ${isCorrected('event.id')}
        ORDER BY sequence DESC LIMIT $3`, [battleId, farmerId, limit]
      , transaction)
    }
    , highestScore: async function highestScore (battleId, transaction) {
      const [{ highest }] = await queryRows<{ highest: number }>(
        `SELECT ${scoreColumn('COALESCE(max(score_after), 0)', 'highest')}
          FROM score_changes WHERE battle_id = $1`, [battleId], transaction)
      return highest
    }
    // Only a repeated origin is skipped: a second valid event for the roll
    // breaks the other unique index and fails, as it should (ADR-0013).
    , insertEvent: async function insertEvent (event, transaction) {
      const appliedSkill = event.appliedSkill === null
        ? null
        : JSON.stringify(event.appliedSkill)
      const [created] = await queryRows<AuraEvent>(`
        INSERT INTO aura_events (sequence, roll_id, battle_id, farmer_id
          , category, impact, magnitude, evaluated_by, source_id, moderator_id
          , battle_rule_ids, applied_rule_id, base_value, result
          , applied_skill, score_before, score_after)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::uuid[], $12, $13
          , $14, $15::jsonb, $16, $17)
        ON CONFLICT (source_id) DO NOTHING
        RETURNING ${EVENT_COLUMNS}
      `, [event.sequence, event.rollId, event.battleId, event.farmerId
        , event.category, event.impact, event.magnitude, event.evaluatedBy
        , event.sourceId, event.moderatorId, event.battleRuleIds
        , event.appliedRuleId, event.baseValue, event.result, appliedSkill
        , event.scoreBefore, event.scoreAfter]
      , transaction)
      return created ?? null
    }
    , setBattleScore: async function setBattleScore (
      battleId
      , farmerId
      , score
      , transaction
    ) {
      await queryRows(`UPDATE battle_scores SET score = $3
        WHERE battle_id = $1 AND farmer_id = $2`
      , [battleId, farmerId, score], transaction)
    }
    // In one statement, whatever the number of moments.
    , insertAuraMoments: async function insertAuraMoments (
      moments
      , transaction
    ) {
      if (moments.length === 0) {
        return
      }
      await queryRows(`
        INSERT INTO aura_moments (kind, battle_id, farmer_id, change_kind
          , change_id, sequence, detail)
        SELECT kind, "battleId", "farmerId", "changeKind", "changeId"
          , sequence, detail
        FROM jsonb_to_recordset($1::jsonb) AS moment (kind TEXT
          , "battleId" UUID, "farmerId" UUID, "changeKind" TEXT
          , "changeId" UUID, sequence INTEGER, detail JSONB)
      `, [JSON.stringify(moments)], transaction)
    }
    , closeNotice: async function closeEventNotice (noticeId, transaction) {
      return await closeNotice(database, transaction as Transaction
        , noticeId)
    }
    , findEvent: async function findEvent (eventId, transaction) {
      const [event] = await queryRows<AuraEvent>(`SELECT ${EVENT_COLUMNS}
        FROM aura_events WHERE id = $1`, [eventId], transaction)
      return event ?? null
    }
    // FOR SHARE waits for an invalidation in progress, and then reads the
    // event as that transaction left it.
    , lockEvent: async function lockEvent (eventId, transaction) {
      const [event] = await queryRows<AuraEvent>(`SELECT ${EVENT_COLUMNS}
        FROM aura_events WHERE id = $1 FOR SHARE`, [eventId], transaction)
      return event ?? null
    }
    , insertCompensation: async function insertCompensation (
      entry
      , transaction
    ) {
      const [created] = await queryRows<CompensatingEntry>(`
        INSERT INTO compensating_entries (event_id, dispute_id, battle_id
          , farmer_id, amount, score_before, score_after, sequence)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (event_id) DO NOTHING
        RETURNING ${COMPENSATION_COLUMNS}
      `, [entry.eventId, entry.disputeId, entry.battleId, entry.farmerId
        , entry.amount, entry.scoreBefore, entry.scoreAfter, entry.sequence]
      , transaction)
      return created ?? null
    }
    , invalidateEvent: async function invalidateEvent (eventId, transaction) {
      const invalidated = await queryRows(`UPDATE aura_events
        SET invalidated_at = now()
        WHERE id = $1 AND invalidated_at IS NULL
        RETURNING id`, [eventId], transaction)
      return invalidated.length === 1
    }
    , findEventOfRoll: async function findEventOfRoll (rollId) {
      const [event] = await queryRows<AuraEvent>(`SELECT ${EVENT_COLUMNS}
        FROM aura_events WHERE roll_id = $1 AND invalidated_at IS NULL`
      , [rollId])
      return event ?? null
    }
  }
}
