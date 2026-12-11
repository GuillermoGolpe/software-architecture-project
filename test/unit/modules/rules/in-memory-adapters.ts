import { randomUUID } from 'node:crypto'
import type {
  Change
  , RulesRepository
} from '../../../../src/modules/rules/application/ports'
import type {
  Category
  , ScoringRule
} from '../../../../src/modules/rules/domain/scoring-rule'

interface Use {
  battleId: string
  ruleId: string
  released: boolean
}

export interface InMemoryRulesRepository extends RulesRepository {
  categories: Category[]
  rules: ScoringRule[]
  uses: Use[]
  // The action of each recorded operation, in order (R6).
  operations: Array<{ action: string, change: Change }>
}

// The rules of ADR-0010 without Postgres: the locks and triggers are proved
// in the integration tests.
export function createInMemoryRulesRepository (): InMemoryRulesRepository {
  const categories: Category[] = []
  const rules: ScoringRule[] = []
  const uses: Use[] = []
  const operations: InMemoryRulesRepository['operations'] = []

  function isInUse (ruleId: string): boolean {
    return uses.some((use) => use.ruleId === ruleId && !use.released)
  }

  return {
    categories
    , rules
    , uses
    , operations
    , listCategories: async function listCategories () {
      return await Promise.resolve([...categories])
    }
    , createCategory: async function createCategory (category, change) {
      await Promise.resolve()
      if (categories.some(({ name }) =>
        name.toLowerCase() === category.name.toLowerCase())) {
        return { status: 'name-taken' }
      }
      const created = { id: randomUUID(), ...category }
      categories.push(created)
      operations.push({ action: 'CATEGORY_CREATED', change })
      return { status: 'created', category: created }
    }
    , deleteCategory: async function deleteCategory (id, change) {
      await Promise.resolve()
      const index = categories.findIndex((category) => category.id === id)
      if (index === -1) {
        return 'not-found'
      }
      if (rules.some(({ category, inForce }) =>
        inForce && category === categories[index].name)) {
        return 'in-use'
      }
      categories.splice(index, 1)
      operations.push({ action: 'CATEGORY_DELETED', change })
      return 'deleted'
    }
    , listRules: async function listRules (inForce) {
      return await Promise.resolve(rules.filter((rule) =>
        inForce === null || rule.inForce === inForce))
    }
    , createRule: async function createRule (rule, change) {
      await Promise.resolve()
      const category = categories.find(({ name }) =>
        name.toLowerCase() === rule.category.toLowerCase())
      if (category === undefined) {
        return { status: 'unknown-category' }
      }
      const created = {
        ...rule
        , id: randomUUID()
        , category: category.name
        , inForce: true
      }
      rules.push(created)
      operations.push({ action: 'SCORING_RULE_CREATED', change })
      return { status: 'created', rule: created }
    }
    , switchOffRule: async function switchOffRule (id, change) {
      await Promise.resolve()
      const rule = rules.find((candidate) => candidate.id === id)
      if (rule === undefined) {
        return { status: 'not-found' }
      }
      if (!rule.inForce) {
        return { status: 'unchanged', rule }
      }
      if (isInUse(id)) {
        return { status: 'in-use' }
      }
      rule.inForce = false
      operations.push({ action: 'SCORING_RULE_SWITCHED_OFF', change })
      return { status: 'switched-off', rule }
    }
    , lockRulesInForce: async function lockRulesInForce (ruleIds) {
      return await Promise.resolve(rules.filter(({ id, inForce }) =>
        inForce && ruleIds.includes(id)))
    }
    , insertUses: async function insertUses (battleId, ruleIds) {
      await Promise.resolve()
      for (const ruleId of ruleIds) {
        uses.push({ battleId, ruleId, released: false })
      }
    }
    , releaseRules: async function releaseRules (battleId) {
      await Promise.resolve()
      for (const use of uses) {
        if (use.battleId === battleId) {
          use.released = true
        }
      }
    }
    , rulesOf: async function rulesOf (battleId) {
      return await Promise.resolve(rules.filter(({ id }) =>
        uses.some((use) => use.battleId === battleId && use.ruleId === id)))
    }
  }
}
