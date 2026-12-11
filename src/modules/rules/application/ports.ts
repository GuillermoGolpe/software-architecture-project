import type {
  Category
  , NewCategory
  , NewScoringRule
  , ScoringRule
} from '../domain/scoring-rule'

// The transaction in progress, opaque here so the application never sees the
// ORM (ADR-0002). battles passes its own, so taking the rules is part of
// creating the battle (ADR-0001, rule 6).
export type RulesTransaction = object

// Who asked for a change, for operations (R6, ADR-0004).
export interface Change {
  adminId: string
  requestId: string | null
}

export type CategoryCreation =
  | { status: 'created', category: Category }
  | { status: 'name-taken' }

// in-use: a rule in force still names it (ADR-0010).
export type CategoryDeletion = 'deleted' | 'not-found' | 'in-use'

export type RuleCreation =
  | { status: 'created', rule: ScoringRule }
  | { status: 'unknown-category' }

// in-use: a battle took it and did not release it yet. unchanged: it was
// already off, so nothing changes and nothing is recorded (R4).
export type RuleSwitchOff =
  | { status: 'switched-off', rule: ScoringRule }
  | { status: 'unchanged', rule: ScoringRule }
  | { status: 'not-found' }
  | { status: 'in-use' }

export interface RulesRepository {
  listCategories: () => Promise<Category[]>
  // Records the operation in the same transaction.
  createCategory: (
    category: NewCategory
    , change: Change
  ) => Promise<CategoryCreation>
  deleteCategory: (id: string, change: Change) => Promise<CategoryDeletion>
  listRules: (inForce: boolean | null) => Promise<ScoringRule[]>
  createRule: (rule: NewScoringRule, change: Change) => Promise<RuleCreation>
  switchOffRule: (id: string, change: Change) => Promise<RuleSwitchOff>
  // The rules in force among the ids, locked with FOR SHARE until the
  // transaction ends, so none is switched off meanwhile (ADR-0010).
  lockRulesInForce: (
    ruleIds: string[]
    , transaction: RulesTransaction
  ) => Promise<ScoringRule[]>
  insertUses: (
    battleId: string
    , ruleIds: string[]
    , transaction: RulesTransaction
  ) => Promise<void>
  // Releasing twice changes nothing (R4).
  releaseRules: (
    battleId: string
    , transaction: RulesTransaction
  ) => Promise<void>
  // The rules version of a battle (F9), released or not.
  rulesOf: (
    battleId: string
    , transaction: RulesTransaction | null
  ) => Promise<ScoringRule[]>
}

// The rules of the history of F19, by id, in force or not: the rules are
// never edited, so each one still has the value an event used (ADR-0010,
// ADR-0014).
export type FindRules = (ids: string[]) => Promise<ScoringRule[]>
