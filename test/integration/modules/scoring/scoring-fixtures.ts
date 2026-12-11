import { randomUUID } from 'node:crypto'
import type { Sequelize } from 'sequelize'
import { createBattleRulesAccess } from '../../../../src/modules/rules/index'
import {
  createPostgresRulesRepository
} from '../../../../src/modules/rules/adapters/persistence/postgres-rules'
import {
  createPostgresEventStore
} from '../../../../src/modules/scoring/adapters/persistence/postgres-events'
import {
  createGenerateEvent
  , type GenerateEvent
} from '../../../../src/modules/scoring/application/generate-event'
import type {
  DetectAuraMoments
} from '../../../../src/modules/scoring/domain/aura-moment'
import { createRollSkills } from '../../../../src/modules/skills/index'
import { createLogger } from '../../../../src/platform/logger'

// What the Aura Events need from other tables, each test with its own, so
// the shared test database needs no cleaning (ADR-0002).

export function createGenerate (
  database: Sequelize
  , detectAuraMoments: DetectAuraMoments = () => []
): GenerateEvent {
  return createGenerateEvent({
    store: createPostgresEventStore(database)
    , rulesOf: createBattleRulesAccess(database).rulesOf
    , applySkill: createRollSkills(database).apply
    , measures: { processed: () => {}, duration: () => {}, lag: () => {} }
    , logger: createLogger('silent')
    , detectAuraMoments
  })
}

// A battle that took one rule: Category + positive + epic = 1000.
export async function createBattle (database: Sequelize): Promise<{
  battleId: string
  category: string
}> {
  const rules = createPostgresRulesRepository(database)
  const change = { adminId: randomUUID(), requestId: null }
  const created = await rules.createCategory(
    { name: `Category ${randomUUID()}`, description: 'test' }, change)
  if (created.status !== 'created') {
    throw new Error('The category was not created')
  }
  const category = created.category.name
  const rule = await rules.createRule({ category, impact: 'positive'
    , magnitude: 'epic', value: 1000 }, change)
  if (rule.status !== 'created') {
    throw new Error('The rule was not created')
  }
  const battleId = randomUUID()
  await database.transaction(async function take (transaction) {
    await createBattleRulesAccess(database).take(battleId, [rule.rule.id]
      , transaction)
  })
  return { battleId, category }
}

export async function openNotice (database: Sequelize): Promise<string> {
  const [[{ id }]] = await database.query(`INSERT INTO outbox (type, payload)
    VALUES ('roll-evaluated', '{}') RETURNING id`) as unknown as
    [[{ id: string }]]
  return id
}

export function evaluatedRoll (
  battleId: string
  , farmerId: string
  , category: string
  , magnitude = 'epic'
): Record<string, unknown> {
  return { rollId: randomUUID(), battleId, farmerId, category
    , impact: 'positive', magnitude, evaluatedBy: 'ai'
    , evaluationId: randomUUID() }
}
