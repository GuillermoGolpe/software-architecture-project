import { parseId } from '../../../platform/schemas'
import {
  hasRepeatedCombination
  , type ScoringRule
} from '../domain/scoring-rule'
import type { RulesRepository, RulesTransaction } from './ports'

// unavailable: ids that do not exist or are switched off.
export type RulesTaking =
  | { status: 'taken' }
  | { status: 'unavailable', ruleIds: string[] }
  | { status: 'repeated-combination' }

// What battles needs from rules (ADR-0010). battles calls it in its own
// transaction: rules cannot ask battles which rules are in use, because
// battles already depends on rules (ADR-0001).
export interface BattleRules {
  // When a battle is created: only rules in force, without repeating a
  // combination.
  take: (
    battleId: string
    , ruleIds: string[]
    , transaction: RulesTransaction
  ) => Promise<RulesTaking>
  // When the battle is finished or cancelled, so its rules can be switched
  // off. The battle keeps them as its rules version.
  release: (battleId: string, transaction: RulesTransaction) => Promise<void>
  rulesOf: (
    battleId: string
    , transaction: RulesTransaction | null
  ) => Promise<ScoringRule[]>
}

export function createBattleRules (rules: RulesRepository): BattleRules {
  return {
    take: async function take (battleId, ruleIds, transaction) {
      // A value that is not a UUID cannot be a rule.
      const ids = ruleIds.map(parseId).filter((id) => id !== null)
      const locked = await rules.lockRulesInForce(ids, transaction)
      const unavailable = ruleIds.filter(function isMissing (id) {
        return !locked.some((rule) => rule.id === id.toLowerCase())
      })
      if (unavailable.length > 0) {
        return { status: 'unavailable', ruleIds: unavailable }
      }
      // The same id twice is also the same combination twice.
      if (ids.length !== locked.length || hasRepeatedCombination(locked)) {
        return { status: 'repeated-combination' }
      }
      await rules.insertUses(battleId, ids, transaction)
      return { status: 'taken' }
    }
    , release: rules.releaseRules
    , rulesOf: rules.rulesOf
  }
}
