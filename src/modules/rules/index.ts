import type { Router } from 'express'
import type { Database } from '../../platform/database/connection'
import type { AccessControl } from '../../platform/http/access-control'
import { createRulesRouter } from './adapters/http/rules-router'
import {
  createPostgresRulesRepository
  , createRulesReading
} from './adapters/persistence/postgres-rules'
import { type BattleRules, createBattleRules } from './application/battle-rules'
import { createManageRules } from './application/manage-rules'
import type { Category } from './domain/scoring-rule'

export type { BattleRules, RulesTaking } from './application/battle-rules'
export type { FindRules, RulesTransaction } from './application/ports'
// The history of F19 reads the rules of each event (ADR-0014).
export { createRulesReading }
export type {
  Category
  , Combination
  , Impact
  , Magnitude
  , ScoringRule
} from './domain/scoring-rule'
// The impacts and magnitudes of the letter, owned here with the categories.
export { IMPACTS, MAGNITUDES } from './domain/scoring-rule'

export interface RulesModuleOptions {
  database: Database
  // From the users module, which knows who each request comes from.
  access: AccessControl
}

export interface RulesModule {
  router: Router
}

export function createRulesModule (options: RulesModuleOptions): RulesModule {
  return {
    router: createRulesRouter({
      manageRules: createManageRules(
        createPostgresRulesRepository(options.database))
      , access: options.access
    })
  }
}

// What battles calls in its own transactions: take the rules when a battle
// is created and release them when it ends (ADR-0010). Also the rules of a
// battle, for its events (F9).
export function createBattleRulesAccess (database: Database): BattleRules {
  return createBattleRules(createPostgresRulesRepository(database))
}

// Every existing category, for the AI rubric and the moderation (F7, F17,
// ADR-0006).
export function createCategoryList (
  database: Database
): () => Promise<Category[]> {
  return createPostgresRulesRepository(database).listCategories
}
