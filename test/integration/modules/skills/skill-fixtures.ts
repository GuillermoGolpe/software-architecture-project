import { randomUUID } from 'node:crypto'
import type { Sequelize } from 'sequelize'
import {
  createPostgresSkillRepository
} from '../../../../src/modules/skills/adapters/persistence/postgres-skills'
import type { NewSkill } from '../../../../src/modules/skills/domain/skill'

// Rows of other tables that the Skills need, each test with its own, so the
// shared test database needs no cleaning (ADR-0002).
export async function createFarmer (database: Sequelize): Promise<string> {
  const [[{ id }]] = await database.query(`INSERT INTO users
    (email, auth_subject) VALUES ($1, $2) RETURNING id`
  , { bind: [`${randomUUID()}@test.demo`, randomUUID()] }) as unknown as
    [[{ id: string }]]
  return id
}

export async function createSkill (
  database: Sequelize
  , fields: Partial<NewSkill> = {}
): Promise<string> {
  const result = await createPostgresSkillRepository(database).create({
    name: `Skill ${randomUUID()}`
    , description: 'Para un test'
    , price: 100
    , validFrom: new Date('2026-01-01T00:00:00.000Z')
    , validUntil: null
    , effect: 'MULTIPLY'
    , effectValue: 2
    , conditions: { category: null, impact: null, magnitude: null }
    , consumable: true
    , ...fields
  }, { adminId: randomUUID(), requestId: null })
  if (result.status !== 'created') {
    throw new Error('The Skill was not created')
  }
  return result.skill.id
}

// As a confirmed purchase leaves them (F15).
export async function giveUnits (
  database: Sequelize
  , farmerId: string
  , skillId: string
  , units: number
): Promise<void> {
  await database.query(`INSERT INTO inventory (farmer_id, skill_id, available)
    VALUES ($1, $2, $3)`, { bind: [farmerId, skillId, units] })
}

export interface Inventory {
  available: number
  reserved: number
}

export async function inventoryOf (
  database: Sequelize
  , farmerId: string
  , skillId: string
): Promise<Inventory> {
  const [[row]] = await database.query(`SELECT available, reserved
    FROM inventory WHERE farmer_id = $1 AND skill_id = $2`
  , { bind: [farmerId, skillId] }) as unknown as [[Inventory]]
  return row
}
