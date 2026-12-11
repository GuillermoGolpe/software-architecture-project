import type {
  Category
  , NewCategory
  , NewScoringRule
  , ScoringRule
} from '../domain/scoring-rule'
import type { Change, RulesRepository } from './ports'

export type RulesFailure =
  | 'CATEGORY_NAME_TAKEN'
  | 'CATEGORY_NOT_FOUND'
  | 'CATEGORY_IN_USE'
  | 'UNKNOWN_CATEGORY'
  | 'SCORING_RULE_NOT_FOUND'
  | 'SCORING_RULE_IN_USE'

export class RulesError extends Error {
  readonly reason: RulesFailure

  constructor (reason: RulesFailure) {
    super(`Rules change failed: ${reason}`)
    this.name = 'RulesError'
    this.reason = reason
  }
}

// What the Admin does with categories and rules (F8, ADR-0010). Every change
// is recorded in operations with who made it (R6).
export interface ManageRules {
  listCategories: () => Promise<Category[]>
  createCategory: (category: NewCategory, change: Change) => Promise<Category>
  deleteCategory: (id: string, change: Change) => Promise<void>
  listRules: (inForce: boolean | null) => Promise<ScoringRule[]>
  createRule: (rule: NewScoringRule, change: Change) => Promise<ScoringRule>
  switchOffRule: (id: string, change: Change) => Promise<ScoringRule>
}

export function createManageRules (rules: RulesRepository): ManageRules {
  return {
    listCategories: rules.listCategories
    , createCategory: async function createCategory (category, change) {
      const result = await rules.createCategory(category, change)
      if (result.status === 'name-taken') {
        throw new RulesError('CATEGORY_NAME_TAKEN')
      }
      return result.category
    }
    , deleteCategory: async function deleteCategory (id, change) {
      const result = await rules.deleteCategory(id, change)
      if (result === 'not-found') {
        throw new RulesError('CATEGORY_NOT_FOUND')
      }
      if (result === 'in-use') {
        throw new RulesError('CATEGORY_IN_USE')
      }
    }
    , listRules: rules.listRules
    , createRule: async function createRule (rule, change) {
      const result = await rules.createRule(rule, change)
      if (result.status === 'unknown-category') {
        throw new RulesError('UNKNOWN_CATEGORY')
      }
      return result.rule
    }
    // Switching off a rule that is already off answers with the rule as it
    // is (R4).
    , switchOffRule: async function switchOffRule (id, change) {
      const result = await rules.switchOffRule(id, change)
      if (result.status === 'not-found') {
        throw new RulesError('SCORING_RULE_NOT_FOUND')
      }
      if (result.status === 'in-use') {
        throw new RulesError('SCORING_RULE_IN_USE')
      }
      return result.rule
    }
  }
}
