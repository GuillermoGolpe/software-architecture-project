import { randomUUID } from 'node:crypto'
import type { Sequelize } from 'sequelize'
import {
  createQueryRows
  , type Transaction
} from '../../../../platform/database/query'
import { recordOperation } from '../../../../platform/operations'
import type { LockEnabledFarmers } from '../../../farmers/index'
import type {
  BattleParticipation
  , BattleRepository
  , Change
  , RulesUse
} from '../../application/ports'
import {
  type Battle
  , type BattleActivity
  , type Status
  , toBattleAccess
  , type Transition
  , TRANSITIONS
} from '../../domain/battle'

// The window of F5: from the start until the start plus the duration.
const INSIDE_WINDOW = `now() >= b.starts_at
  AND now() < b.starts_at + b.duration_minutes * interval '1 minute'`

const BATTLE_COLUMNS = `b.id, b.modality, b.starts_at AS "startsAt"
  , b.duration_minutes AS "durationMinutes", b.rule_ids AS "ruleIds"
  , b.status
  , coalesce(array_agg(p.farmer_id ORDER BY p.farmer_id)
    FILTER (WHERE p.farmer_id IS NOT NULL), '{}') AS "participantIds"`

const ACTIONS: Record<Transition, string> = {
  start: 'BATTLE_STARTED'
  , finish: 'BATTLE_FINISHED'
  , cancel: 'BATTLE_CANCELLED'
}

export function createPostgresBattleRepository (
  database: Sequelize
  , lockEnabledFarmers: LockEnabledFarmers
  , rules: RulesUse
): BattleRepository {
  const queryRows = createQueryRows(database)

  async function findInTransaction (
    id: string
    , transaction: Transaction | null
  ): Promise<Battle | null> {
    const [battle] = await queryRows<Battle>(`
      SELECT ${BATTLE_COLUMNS}
      FROM battles b LEFT JOIN battle_participants p ON p.battle_id = b.id
      WHERE b.id = $1 GROUP BY b.id
    `, [id], transaction)
    return battle ?? null
  }

  async function recordChange (
    transaction: Transaction
    , action: string
    , battleId: string
    , change: Change
  ): Promise<void> {
    await recordOperation(database, transaction, {
      actor: { type: 'user', id: change.actorId }
      , action
      , entityType: 'battle'
      , entityId: battleId
      , requestId: change.requestId
    })
  }

  return {
    create: async function create (battle, change) {
      return await database.transaction(async function save (transaction) {
        const enabled = await lockEnabledFarmers(transaction
          , battle.participantIds)
        const notEnabled = battle.participantIds.filter(
          function isNotEnabled (id) {
            return !enabled.includes(id)
          })
        if (notEnabled.length > 0) {
          return { status: 'farmers-not-enabled', farmerIds: notEnabled }
        }
        // The id comes first because rules keeps the use by battle. A rule
        // that cannot be taken writes nothing, so the battle is not saved.
        const id = randomUUID()
        const taking = await rules.take(id, battle.ruleIds, transaction)
        if (taking.status === 'unavailable') {
          return { status: 'rules-unavailable', ruleIds: taking.ruleIds }
        }
        if (taking.status === 'repeated-combination') {
          return { status: 'repeated-rule-combination' }
        }
        await queryRows(`
          INSERT INTO battles
            (id, modality, starts_at, duration_minutes, rule_ids, status
            , created_by)
          VALUES ($1, $2, $3, $4, $5, 'CREATED', $6)
        `, [id, battle.modality, battle.startsAt, battle.durationMinutes
          , battle.ruleIds, change.actorId], transaction)
        await queryRows(`
          INSERT INTO battle_participants (battle_id, farmer_id)
          SELECT $1, unnest($2::uuid[])
        `, [id, battle.participantIds], transaction)
        await recordChange(transaction, 'BATTLE_CREATED', id, change)
        const created = await findInTransaction(id, transaction)
        if (created === null) {
          throw new Error(`Battle ${id} vanished after its creation`)
        }
        return { status: 'created', battle: created }
      })
    }
    , findById: function findById (id) {
      return findInTransaction(id, null)
    }
    , transition: async function transition (id, name, change) {
      const { from, to } = TRANSITIONS[name]
      const window = name === 'start' ? `AND ${INSIDE_WINDOW}` : ''
      return await database.transaction(async function move (transaction) {
        const updated = await queryRows(`
          UPDATE battles b SET status = $2, updated_at = now()
          WHERE b.id = $1 AND b.status = ANY($3::text[]) ${window}
          RETURNING b.id
        `, [id, to, from], transaction)
        if (updated.length === 0) {
          const current = await findInTransaction(id, transaction)
          if (current === null) {
            return { status: 'not-found' }
          }
          const fromStatuses: readonly Status[] = from
          return fromStatuses.includes(current.status)
            ? { status: 'outside-window' }
            : { status: 'invalid-transition' }
        }
        await recordChange(transaction, ACTIONS[name], id, change)
        if (name !== 'start') {
          await rules.release(id, transaction)
        }
        const battle = await findInTransaction(id, transaction)
        if (battle === null) {
          throw new Error(`Battle ${id} vanished after its transition`)
        }
        return { status: 'changed', battle }
      })
    }
  }
}

// For F6: whether the battle accepts rolls and the Farmer takes part. The
// shared lock makes a closing UPDATE wait for the rolls that read the
// battle as active, and a later roll reread it closed (ADR-0008). For F17:
// the battles of a user, so a Moderator never moderates their own.
export function createBattleParticipation (
  database: Sequelize
): BattleParticipation {
  const queryRows = createQueryRows(database)
  return {
    check: async function check (battleId, farmerId, transaction) {
      const [row] = await queryRows<BattleActivity>(`
        SELECT (b.status = 'IN_PROGRESS' AND ${INSIDE_WINDOW}) AS active
          , EXISTS (SELECT 1 FROM battle_participants p
            WHERE p.battle_id = b.id AND p.farmer_id = $2) AS participates
        FROM battles b WHERE b.id = $1
        FOR SHARE OF b
      `, [battleId, farmerId], transaction as Transaction)
      return toBattleAccess(row ?? null)
    }
    , battlesOf: async function battlesOf (userId) {
      const rows = await queryRows<{ battleId: string }>(`
        SELECT battle_id AS "battleId" FROM battle_participants
        WHERE farmer_id = $1
      `, [userId])
      return rows.map(({ battleId }) => battleId)
    }
  }
}
