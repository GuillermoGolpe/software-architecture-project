import type { Sequelize, Transaction } from 'sequelize'
import {
  createQueryRows
  , isUniqueViolation
} from '../../../../platform/database/query'
import { recordOperation } from '../../../../platform/operations'
import type { Change, SkillRepository } from '../../application/ports'
import type {
  NewSkill
  , Skill
  , SkillDefinition
} from '../../domain/skill'

// The conditions come back as one object, as the domain has them.
const SKILL_COLUMNS = `id, name, description, price
  , valid_from AS "validFrom", valid_until AS "validUntil", effect
  , effect_value AS "effectValue"
  , json_build_object('category', condition_category
    , 'impact', condition_impact, 'magnitude', condition_magnitude)
    AS conditions
  , consumable, enabled`

// The columns of a definition, in the order of definitionValues.
const DEFINITION_COLUMNS = `name, description, price, valid_from, valid_until
  , effect, effect_value, condition_category, condition_impact
  , condition_magnitude`

function definitionValues (definition: SkillDefinition): unknown[] {
  const { conditions } = definition
  return [definition.name, definition.description, definition.price
    , definition.validFrom, definition.validUntil, definition.effect
    , definition.effectValue, conditions.category, conditions.impact
    , conditions.magnitude]
}

// A name another Skill has, in any case, breaks the unique index: the one
// way creating and modifying report it.
async function withUniqueName<T> (
  save: () => Promise<T>
): Promise<T | { status: 'name-taken' }> {
  try {
    return await save()
  } catch (error) {
    if (isUniqueViolation(error, 'skills_name')) {
      return { status: 'name-taken' }
    }
    throw error
  }
}

export function createPostgresSkillRepository (
  database: Sequelize
): SkillRepository {
  const queryRows = createQueryRows(database)

  async function querySkills (
    sql: string
    , bind: unknown[]
    , transaction: Transaction | null = null
  ): Promise<Skill[]> {
    return await queryRows<Skill>(sql, bind, transaction)
  }

  async function recordChange (
    transaction: Transaction
    , change: Change
    , action: string
    , skillId: string
  ): Promise<void> {
    await recordOperation(database, transaction, {
      actor: { type: 'user', id: change.adminId }
      , action
      , entityType: 'skill'
      , entityId: skillId
      , requestId: change.requestId
    })
  }

  return {
    list: async function list () {
      return await querySkills(
        `SELECT ${SKILL_COLUMNS} FROM skills ORDER BY name`, [])
    }
    , findById: async function findById (id, transaction) {
      const [skill] = await querySkills(
        `SELECT ${SKILL_COLUMNS} FROM skills WHERE id = $1`, [id]
        , (transaction ?? null) as Transaction | null)
      return skill ?? null
    }
    , create: async function create (skill: NewSkill, change) {
      return await withUniqueName(async function save () {
        return await database.transaction(async function insert (transaction) {
          const [created] = await querySkills(`
            INSERT INTO skills (${DEFINITION_COLUMNS}, consumable)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            RETURNING ${SKILL_COLUMNS}
          `, [...definitionValues(skill), skill.consumable], transaction)
          await recordChange(transaction, change, 'SKILL_CREATED', created.id)
          return { status: 'created', skill: created } as const
        })
      })
    }
    , update: async function update (id, definition, change) {
      return await withUniqueName(async function save () {
        return await database.transaction(async function write (transaction) {
          const [updated] = await querySkills(`
            UPDATE skills SET (${DEFINITION_COLUMNS})
              = ($2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            WHERE id = $1
            RETURNING ${SKILL_COLUMNS}
          `, [id, ...definitionValues(definition)], transaction)
          if (updated === undefined) {
            return { status: 'not-found' } as const
          }
          await recordChange(transaction, change, 'SKILL_MODIFIED', id)
          return { status: 'updated', skill: updated } as const
        })
      })
    }
    // Changes only from the other state, so a repeat records nothing (R4).
    , setEnabled: async function setEnabled (id, enabled, change) {
      return await database.transaction(async function toggle (transaction) {
        const [changed] = await querySkills(`
          UPDATE skills SET enabled = $2 WHERE id = $1 AND enabled <> $2
          RETURNING ${SKILL_COLUMNS}
        `, [id, enabled], transaction)
        if (changed !== undefined) {
          await recordChange(transaction, change
            , enabled ? 'SKILL_ENABLED' : 'SKILL_DISABLED', id)
          return { status: 'changed', skill: changed } as const
        }
        const [current] = await querySkills(
          `SELECT ${SKILL_COLUMNS} FROM skills WHERE id = $1`
          , [id], transaction)
        return current === undefined
          ? { status: 'not-found' } as const
          : { status: 'unchanged', skill: current } as const
      })
    }
  }
}
