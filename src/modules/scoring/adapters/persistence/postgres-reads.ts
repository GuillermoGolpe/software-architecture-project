import type { Sequelize } from 'sequelize'
import { createQueryRows } from '../../../../platform/database/query'
import type { ScoringReads } from '../../application/ports'
import type {
  AuraEvent
  , BattleScore
  , FarmerScore
} from '../../domain/aura-event'
import type { AuraMoment } from '../../domain/aura-moment'
import type {
  BattleChange
  , ScoreChange
} from '../../domain/score-change'
import {
  BATTLE_SCORES
  , EVENT_COLUMNS
  , isCorrected
  , scoreColumn
} from './postgres-events'

// The events and the compensations together, from the view of the migration.
const CHANGE_COLUMNS = `kind, id, event_id AS "eventId"
  , battle_id AS "battleId", farmer_id AS "farmerId", sequence, amount
  , ${scoreColumn('score_before', 'scoreBefore')}
  , ${scoreColumn('score_after', 'scoreAfter')}, created_at AS "createdAt"`

export function createPostgresScoringReads (
  database: Sequelize
): ScoringReads {
  const query = createQueryRows(database)

  return {
    battleScores: async function battleScores (battleId) {
      return await query<BattleScore>(BATTLE_SCORES, [battleId])
    }
    , globalRanking: async function globalRanking () {
      return await query<FarmerScore>(`SELECT farmer_id AS "farmerId"
        , ${scoreColumn('score')} FROM farmer_scores
        ORDER BY score DESC, farmer_id`, [])
    }
    , latestChanges: async function latestChanges (battleId, limit) {
      return await query<BattleChange>(`WITH changes AS (
          SELECT ${CHANGE_COLUMNS} FROM score_changes WHERE battle_id = $1
          ORDER BY sequence DESC LIMIT $2)
        SELECT changes.*, events.category, events.impact, events.magnitude
          , events.applied_skill ->> 'name' AS "skillName"
        FROM changes JOIN aura_events events ON events.id = changes."eventId"
        ORDER BY changes.sequence DESC`, [battleId, limit])
    }
    , auraMomentsOf: async function auraMomentsOf (battleId) {
      return await query<AuraMoment>(`SELECT id, kind
        , battle_id AS "battleId", farmer_id AS "farmerId"
        , change_kind AS "changeKind", change_id AS "changeId", sequence
        , detail, created_at AS "createdAt"
        FROM aura_moments WHERE battle_id = $1
          AND NOT (kind = 'positive_streak' AND EXISTS (SELECT 1
            FROM jsonb_array_elements_text(detail -> 'eventIds') streak (id)
            WHERE ${isCorrected('streak.id::uuid')}))
        ORDER BY sequence, created_at, id`, [battleId])
    }
    // The events of the chosen changes come in a second query, by id: a
    // compensation points to an event that may be older than the limit.
    // The page goes on from the key of the change before, read in the
    // database, which keeps the microseconds of created_at: the order is
    // unique, so no change repeats or is skipped, and each page costs the
    // same at any depth (R1, R2).
    , changesOfFarmer: async function changesOfFarmer (
      farmerId
      , limit
      , before
    ) {
      const changes = await query<ScoreChange>(`SELECT ${CHANGE_COLUMNS}
        FROM score_changes WHERE farmer_id = $1
          AND ($3::uuid IS NULL OR (created_at, battle_id, sequence)
            < (SELECT created_at, battle_id, sequence FROM score_changes
              WHERE id = $3 AND farmer_id = $1))
        ORDER BY created_at DESC, battle_id DESC, sequence DESC LIMIT $2`
      , [farmerId, limit, before])
      const events = await query<AuraEvent>(`SELECT ${EVENT_COLUMNS}
        FROM aura_events WHERE id = ANY($1::uuid[])`
      , [[...new Set(changes.map((change) => change.eventId))]])
      const eventsById = new Map(events.map((event) => [event.id, event]))
      return changes.map(function withEvent (change) {
        const event = eventsById.get(change.eventId)
        if (event === undefined) {
          throw new Error(`Score change ${change.id} has no event`)
        }
        return { change, event }
      })
    }
  }
}
