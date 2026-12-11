import { randomUUID } from 'node:crypto'
import type {
  BattleRepository
  , BattleScoring
} from '../../../../src/modules/battles/application/ports'
import type {
  AuraMoment
  , BattleChange
  , BattleScore
} from '../../../../src/modules/scoring/index'
import {
  type Battle
  , endsAt
  , type Status
  , TRANSITIONS
} from '../../../../src/modules/battles/domain/battle'

const ACTIONS = { start: 'BATTLE_STARTED', finish: 'BATTLE_FINISHED'
  , cancel: 'BATTLE_CANCELLED' } as const

// Two rules in force of the catalog with the same combination, for the
// battles of the tests.
export const RULE_IN_FORCE_ID = randomUUID()
export const SAME_COMBINATION_RULE_ID = randomUUID()

export interface InMemoryBattleRepository extends BattleRepository {
  battles: Battle[]
  enabledFarmers: Set<string>
  operations: string[]
  // The combination of each rule that can be taken, and the battles that
  // released theirs, as the rules module keeps them (ADR-0010).
  rulesInForce: Map<string, string>
  releasedBattles: string[]
}

// Unit tests use it instead of Postgres (AGENTS.md, "Pruebas"), with the
// same rules as the conditional UPDATE and the licence check.
export function createInMemoryBattleRepository (
): InMemoryBattleRepository {
  const battles: Battle[] = []
  const enabledFarmers = new Set<string>()
  const operations: string[] = []
  const rulesInForce = new Map<string, string>([
    [RULE_IN_FORCE_ID, 'Deportiva/positive/epic']
    , [SAME_COMBINATION_RULE_ID, 'Deportiva/positive/epic']
  ])
  const releasedBattles: string[] = []

  function find (id: string): Battle | null {
    return battles.find(function hasId (battle) {
      return battle.id === id
    }) ?? null
  }

  return {
    battles
    , enabledFarmers
    , operations
    , rulesInForce
    , releasedBattles
    , create: async function create (battle) {
      await Promise.resolve()
      const notEnabled = battle.participantIds.filter(function isOut (id) {
        return !enabledFarmers.has(id)
      })
      if (notEnabled.length > 0) {
        return { status: 'farmers-not-enabled', farmerIds: notEnabled }
      }
      const unavailable = battle.ruleIds.filter(function isOff (id) {
        return !rulesInForce.has(id)
      })
      if (unavailable.length > 0) {
        return { status: 'rules-unavailable', ruleIds: unavailable }
      }
      const combinations = battle.ruleIds.map((id) => rulesInForce.get(id))
      if (new Set(combinations).size !== combinations.length) {
        return { status: 'repeated-rule-combination' }
      }
      const created: Battle = { ...battle, id: randomUUID(), status: 'CREATED' }
      battles.push(created)
      operations.push('BATTLE_CREATED')
      return { status: 'created', battle: { ...created } }
    }
    , findById: async function findById (id) {
      await Promise.resolve()
      const battle = find(id)
      return battle === null ? null : { ...battle }
    }
    , transition: async function transition (id, name) {
      await Promise.resolve()
      const battle = find(id)
      if (battle === null) {
        return { status: 'not-found' }
      }
      const { from, to } = TRANSITIONS[name]
      const fromStatuses: readonly Status[] = from
      if (!fromStatuses.includes(battle.status)) {
        return { status: 'invalid-transition' }
      }
      const time = new Date()
      if (name === 'start' && (time < battle.startsAt
        || time >= endsAt(battle))) {
        return { status: 'outside-window' }
      }
      battle.status = to
      operations.push(ACTIONS[name])
      if (name !== 'start') {
        releasedBattles.push(id)
      }
      return { status: 'changed', battle: { ...battle } }
    }
  }
}

export interface InMemoryBattleScoring extends BattleScoring {
  // By battle, as scoring would return them.
  scores: Map<string, BattleScore[]>
  changes: Map<string, BattleChange[]>
  auraMoments: Map<string, AuraMoment[]>
  // The limits the query asked for.
  limits: number[]
}

// The reads of scoring that battles receives from src/index.ts (ADR-0014),
// without Postgres: what they filter is proved in the scoring integration
// tests.
export function createInMemoryBattleScoring (): InMemoryBattleScoring {
  const scores = new Map<string, BattleScore[]>()
  const changes = new Map<string, BattleChange[]>()
  const auraMoments = new Map<string, AuraMoment[]>()
  const limits: number[] = []

  return {
    scores
    , changes
    , auraMoments
    , limits
    , battleScores: async function battleScores (battleId) {
      return await Promise.resolve(scores.get(battleId) ?? [])
    }
    , latestChanges: async function latestChanges (battleId, limit) {
      limits.push(limit)
      return await Promise.resolve(
        (changes.get(battleId) ?? []).slice(0, limit))
    }
    , auraMomentsOf: async function auraMomentsOf (battleId) {
      return await Promise.resolve(auraMoments.get(battleId) ?? [])
    }
  }
}
