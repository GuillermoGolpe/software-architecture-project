import { randomUUID } from 'node:crypto'
import {
  createEvaluationMeasures
} from
  '../../../../src/modules/evaluation/adapters/metrics/evaluation-measures'
import {
  createInMemoryMetrics
} from '../../../../src/platform/metrics/in-memory'
import { QueryTypes, type Sequelize } from 'sequelize'
import {
  createInMemoryBattles
} from '../../../unit/modules/aura-rolls/in-memory-adapters'
import {
  createPostgresAuraRollRepository
} from
  '../../../../src/modules/aura-rolls/adapters/persistence/postgres-aura-rolls'
import {
  createRegisterRoll
} from '../../../../src/modules/aura-rolls/application/register-roll'
import { createRollSkills } from '../../../../src/modules/skills/index'
import {
  createRollRegisteredHandler
} from '../../../../src/modules/evaluation'
import {
  createAskAi
} from '../../../../src/modules/evaluation/application/ask-ai'
import type {
  AiAnswer
} from '../../../../src/modules/evaluation/application/ports'
import {
  ExternalServiceUnavailableError
} from '../../../../src/platform/external-service'
import { createLogger } from '../../../../src/platform/logger'
import type { QueuedNotice } from '../../../../src/platform/queue/producer'
import {
  createInMemoryCategories
  , createInMemoryEvaluator
} from '../../../unit/modules/evaluation/in-memory-adapters'
import { createTestDatabase } from '../../test-database'
import {
  createFarmer
  , createSkill
  , giveUnits
  , inventoryOf
} from '../skills/skill-fixtures'

const CATEGORIES = [{ name: 'Deportiva', description: 'deportes' }]
const MAX_INVALID_ANSWERS = 2
// Under the 0.7 the migration sets, which these tests never change.
const LOW_CONFIDENCE = 0.5

function answered (confidence = 0.9, isConcreteAction = true): AiAnswer {
  return {
    status: 'answered'
    , answer: {
      category: 'Deportiva'
      , impact: 'positive'
      , magnitude: 'medium'
      , confidence
      , suggestedScore: 25
      , isConcreteAction
    }
  }
}

interface Written {
  status: string
  evaluations: number
  invalidAnswers: number
  published: number
  noticeClosed: boolean
}

interface Armed {
  farmerId: string
  skillId: string
}

// Registers a roll as the API does, so it has its notice in the outbox.
// Each test uses its own roll, and the database is not cleaned (ADR-0002).
async function registerRoll (
  database: Sequelize
  , armed: Armed | null = null
): Promise<QueuedNotice> {
  const farmerId = armed?.farmerId ?? randomUUID()
  const battleId = randomUUID()
  const registerRoll = createRegisterRoll(
    createPostgresAuraRollRepository(database)
    , createInMemoryBattles([
      { id: battleId, status: 'IN_PROGRESS', participantIds: [farmerId] }
    ])
    , createRollSkills(database))
  const { roll } = await registerRoll({
    roll: {
      battleId
      , farmerId
      , idempotencyKey: randomUUID()
      , description: 'Corrí 10 km'
      , evidence: null
    }
    , skillId: armed?.skillId ?? null
    , requestId: null
  })
  const [notice] = await database.query<QueuedNotice>(`
    SELECT id, type, payload FROM outbox
    WHERE type = 'roll-registered' AND payload->>'rollId' = $1
  `, { bind: [roll.id], type: QueryTypes.SELECT })
  return notice
}

async function written (
  database: Sequelize
  , notice: QueuedNotice
): Promise<Written> {
  const [row] = await database.query<Written>(`
    SELECT r.status
      , (SELECT count(*)::int FROM ai_evaluations WHERE roll_id = r.id)
        AS evaluations
      , (SELECT count(*)::int FROM ai_invalid_answers WHERE roll_id = r.id)
        AS "invalidAnswers"
      , (SELECT count(*)::int FROM outbox WHERE type = 'roll-evaluated'
          AND payload->>'rollId' = r.id::text) AS published
      , (SELECT closed_at IS NOT NULL FROM outbox WHERE id = $2)
        AS "noticeClosed"
    FROM aura_rolls r WHERE r.id = $1
  `, { bind: [notice.payload.rollId, notice.id], type: QueryTypes.SELECT })
  return row
}

describe('evaluating a roll in Postgres', function describeEvaluateRoll () {
  const database = createTestDatabase()

  function handler (
    answers: Array<AiAnswer | Error>
  ): (notice: QueuedNotice) => Promise<void> {
    return createRollRegisteredHandler({
      database
      , askAi: createAskAi(createInMemoryEvaluator(answers)
        , createInMemoryCategories(CATEGORIES))
      , maxInvalidAnswers: MAX_INVALID_ANSWERS
      , releaseSkill: createRollSkills(database).release
      , logger: createLogger('silent')
      , measures: createEvaluationMeasures(createInMemoryMetrics())
    })
  }

  afterAll(async function closeDatabase () {
    await database.close()
  })

  it('saves the evaluation, publishes it and closes the notice together'
    , async function evaluates () {
      const notice = await registerRoll(database)
      await handler([answered()])(notice)

      expect(await written(database, notice)).toEqual({
        status: 'EVALUATED'
        , evaluations: 1
        , invalidAnswers: 0
        , published: 1
        , noticeClosed: true
      })
    })

  it('releases the Skill of a roll it rejects, in the same transaction (F16)'
    , async function releases () {
      const armed = { farmerId: await createFarmer(database)
        , skillId: await createSkill(database) }
      await giveUnits(database, armed.farmerId, armed.skillId, 1)
      const notice = await registerRoll(database, armed)

      await handler([answered(0.9, false)])(notice)

      expect((await written(database, notice)).status).toBe('REJECTED')
      expect(await inventoryOf(database, armed.farmerId, armed.skillId))
        .toEqual({ available: 1, reserved: 0 })
    })

  it('applies the minimum of evaluation_settings'
    , async function appliesThreshold () {
      const notice = await registerRoll(database)
      await handler([answered(LOW_CONFIDENCE)])(notice)

      expect(await written(database, notice))
        .toMatchObject({ status: 'IN_REVIEW', evaluations: 1, published: 0 })
      const [{ threshold }] = await database.query<{ threshold: number }>(`
        SELECT confidence_threshold AS threshold FROM ai_evaluations
        WHERE roll_id = $1
      `, { bind: [notice.payload.rollId], type: QueryTypes.SELECT })
      expect(threshold).toBe(0.7)
    })

  it('keeps one evaluation and one notice for the scoring when the same '
    + 'notice arrives twice at once (R4)', async function concurrentRepeat () {
    const notice = await registerRoll(database)
    await Promise.all([
      handler([answered()])(notice)
      , handler([answered()])(notice)
    ])

    expect(await written(database, notice)).toMatchObject({
      status: 'EVALUATED'
      , evaluations: 1
      , published: 1
      , noticeClosed: true
    })
  })

  it('leaves the roll pending and its notice open while the AI is down'
    , async function aiDown () {
      const notice = await registerRoll(database)
      await expect(handler([new ExternalServiceUnavailableError('ai')])(notice))
        .rejects.toThrow(ExternalServiceUnavailableError)

      expect(await written(database, notice)).toEqual({
        status: 'PENDING'
        , evaluations: 0
        , invalidAnswers: 0
        , published: 0
        , noticeClosed: false
      })
    })

  it('keeps each invalid answer, and sends the roll to review at the limit'
    , async function invalidLimit () {
      const notice = await registerRoll(database)
      const invalid: AiAnswer = { status: 'answered', answer: null }
      const evaluate = handler([invalid, invalid])
      await expect(evaluate(notice)).rejects.toThrow('Invalid answer')
      expect(await written(database, notice))
        .toMatchObject({ status: 'PENDING', invalidAnswers: 1 })

      await evaluate(notice)
      expect(await written(database, notice)).toEqual({
        status: 'IN_REVIEW'
        , evaluations: 0
        , invalidAnswers: MAX_INVALID_ANSWERS
        , published: 0
        , noticeClosed: true
      })
    })

  // A Second Chance puts back in pending a roll that a moderator classified
  // after the AI failed (ADR-0016, point 2).
  it('counts the invalid answers only since the roll was last closed'
    , async function countsSinceClosed () {
      const notice = await registerRoll(database)
      const invalid: AiAnswer = { status: 'answered', answer: null }
      const failing = handler([invalid, invalid])
      await expect(failing(notice)).rejects.toThrow('Invalid answer')
      await failing(notice)
      const rollId = String(notice.payload.rollId)
      await database.query(`INSERT INTO moderation_decisions (roll_id
        , moderator_id, decision, category, impact, magnitude)
        VALUES ($1, $2, 'CLASSIFIED', 'Deportiva', 'positive', 'medium')`
      , { bind: [rollId, randomUUID()] })
      await database.query(
        'UPDATE aura_rolls SET status = \'PENDING\' WHERE id = $1'
        , { bind: [rollId] })

      await handler([answered()])(notice)

      expect(await written(database, notice)).toMatchObject({
        status: 'EVALUATED'
        , evaluations: 1
        , invalidAnswers: MAX_INVALID_ANSWERS
      })
    })

  it('closes a notice without rollId, so the relay never sends it again'
    , async function invalidNotice () {
      const notice = await registerRoll(database)
      await handler([])({ ...notice, payload: {} })

      expect(await written(database, notice)).toMatchObject({
        status: 'PENDING'
        , evaluations: 0
        , noticeClosed: true
      })
    })
})
