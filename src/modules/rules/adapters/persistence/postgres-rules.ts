import type { Sequelize, Transaction } from 'sequelize'
import { createQueryRows } from '../../../../platform/database/query'
import { recordOperation } from '../../../../platform/operations'
import type {
  Change
  , FindRules
  , RulesRepository
  , RulesTransaction
} from '../../application/ports'
import type { Category, ScoringRule } from '../../domain/scoring-rule'

const CATEGORY_COLUMNS = 'id, name, description'
const RULE_COLUMNS = `id, category, impact, magnitude, value
  , in_force AS "inForce"`
// The order a person reads a catalog in.
const RULE_ORDER = 'ORDER BY category, impact, magnitude, value, id'

export function createPostgresRulesRepository (
  database: Sequelize
): RulesRepository {
  const query = createQueryRows(database)

  // The transaction comes opaque from the application (ADR-0002).
  async function queryRows<T extends object> (
    sql: string
    , bind: unknown[]
    , transaction: RulesTransaction | null = null
  ): Promise<T[]> {
    return await query<T>(sql, bind, transaction as Transaction | null)
  }

  async function recordChange (
    transaction: Transaction
    , change: Change
    , action: string
    , entityType: 'category' | 'scoring-rule'
    , entityId: string
  ): Promise<void> {
    await recordOperation(database, transaction, {
      actor: { type: 'user', id: change.adminId }
      , action
      , entityType
      , entityId
      , requestId: change.requestId
    })
  }

  return {
    listCategories: async function listCategories () {
      return await queryRows<Category>(
        `SELECT ${CATEGORY_COLUMNS} FROM categories ORDER BY name`, [])
    }
    // The unique name index leaves a repeated name without a row (R4).
    , createCategory: async function createCategory (category, change) {
      return await database.transaction(async function create (transaction) {
        const [created] = await queryRows<Category>(`
          INSERT INTO categories (name, description) VALUES ($1, $2)
          ON CONFLICT DO NOTHING
          RETURNING ${CATEGORY_COLUMNS}
        `, [category.name, category.description], transaction)
        if (created === undefined) {
          return { status: 'name-taken' } as const
        }
        await recordChange(transaction, change, 'CATEGORY_CREATED'
          , 'category', created.id)
        return { status: 'created', category: created } as const
      })
    }
    // FOR UPDATE first: a rule created meanwhile holds the category with
    // FOR SHARE, so this waits for it and then, in a new statement, sees it.
    , deleteCategory: async function deleteCategory (id, change) {
      return await database.transaction(async function remove (transaction) {
        const [category] = await queryRows<{ name: string }>(
          'SELECT name FROM categories WHERE id = $1 FOR UPDATE'
          , [id], transaction)
        if (category === undefined) {
          return 'not-found'
        }
        const rules = await queryRows(`SELECT 1 FROM scoring_rules
          WHERE category = $1 AND in_force LIMIT 1`
        , [category.name], transaction)
        if (rules.length > 0) {
          return 'in-use'
        }
        await queryRows('DELETE FROM categories WHERE id = $1 RETURNING id'
          , [id], transaction)
        await recordChange(transaction, change, 'CATEGORY_DELETED'
          , 'category', id)
        return 'deleted'
      })
    }
    , listRules: async function listRules (inForce) {
      return await queryRows<ScoringRule>(`SELECT ${RULE_COLUMNS}
        FROM scoring_rules WHERE $1::boolean IS NULL OR in_force = $1
        ${RULE_ORDER}`, [inForce])
    }
    // The category is held with FOR SHARE, so it is not deleted until the
    // rule is saved. The rule keeps its name as the category has it.
    , createRule: async function createRule (rule, change) {
      return await database.transaction(async function create (transaction) {
        const [category] = await queryRows<{ name: string }>(`SELECT name
          FROM categories WHERE lower(name) = lower($1) FOR SHARE`
        , [rule.category], transaction)
        if (category === undefined) {
          return { status: 'unknown-category' } as const
        }
        const [created] = await queryRows<ScoringRule>(`
          INSERT INTO scoring_rules (category, impact, magnitude, value)
          VALUES ($1, $2, $3, $4)
          RETURNING ${RULE_COLUMNS}
        `, [category.name, rule.impact, rule.magnitude, rule.value]
        , transaction)
        await recordChange(transaction, change, 'SCORING_RULE_CREATED'
          , 'scoring-rule', created.id)
        return { status: 'created', rule: created } as const
      })
    }
    // FOR UPDATE first, and the use is checked in a later statement: a
    // single UPDATE ... WHERE NOT EXISTS would not see a battle that took
    // the rule while it waited for the lock (ADR-0010).
    , switchOffRule: async function switchOffRule (id, change) {
      return await database.transaction(async function switchOff (
        transaction
      ) {
        const [rule] = await queryRows<ScoringRule>(`SELECT ${RULE_COLUMNS}
          FROM scoring_rules WHERE id = $1 FOR UPDATE`, [id], transaction)
        if (rule === undefined) {
          return { status: 'not-found' } as const
        }
        if (!rule.inForce) {
          return { status: 'unchanged', rule } as const
        }
        const uses = await queryRows(`SELECT 1 FROM scoring_rule_uses
          WHERE rule_id = $1 AND released_at IS NULL LIMIT 1`
        , [id], transaction)
        if (uses.length > 0) {
          return { status: 'in-use' } as const
        }
        const [switchedOff] = await queryRows<ScoringRule>(`
          UPDATE scoring_rules SET in_force = false
          WHERE id = $1 AND in_force
          RETURNING ${RULE_COLUMNS}
        `, [id], transaction)
        await recordChange(transaction, change, 'SCORING_RULE_SWITCHED_OFF'
          , 'scoring-rule', id)
        return { status: 'switched-off', rule: switchedOff } as const
      })
    }
    , lockRulesInForce: async function lockRulesInForce (
      ruleIds
      , transaction
    ) {
      return await queryRows<ScoringRule>(`SELECT ${RULE_COLUMNS}
        FROM scoring_rules WHERE id = ANY($1::uuid[]) AND in_force
        ORDER BY id FOR SHARE`, [ruleIds], transaction)
    }
    , insertUses: async function insertUses (battleId, ruleIds, transaction) {
      await queryRows(`
        INSERT INTO scoring_rule_uses
          (battle_id, rule_id, category, impact, magnitude)
        SELECT $1, id, category, impact, magnitude
        FROM scoring_rules WHERE id = ANY($2::uuid[])
        RETURNING rule_id
      `, [battleId, ruleIds], transaction)
    }
    , releaseRules: async function releaseRules (battleId, transaction) {
      await queryRows(`UPDATE scoring_rule_uses SET released_at = now()
        WHERE battle_id = $1 AND released_at IS NULL RETURNING rule_id`
      , [battleId], transaction)
    }
    , rulesOf: async function rulesOf (battleId, transaction) {
      return await queryRows<ScoringRule>(`SELECT ${RULE_COLUMNS}
        FROM scoring_rules
        WHERE id IN (SELECT rule_id FROM scoring_rule_uses
          WHERE battle_id = $1)
        ${RULE_ORDER}`, [battleId], transaction)
    }
  }
}

// The rules that other modules explain, by id (F19, ADR-0014).
export function createRulesReading (database: Sequelize): FindRules {
  const query = createQueryRows(database)
  return async function findRules (ids) {
    return await query<ScoringRule>(`SELECT ${RULE_COLUMNS}
      FROM scoring_rules WHERE id = ANY($1::uuid[]) ${RULE_ORDER}`, [ids])
  }
}
