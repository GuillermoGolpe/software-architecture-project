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
  createReviewRolls
} from '../../../../src/modules/aura-rolls/application/review-rolls'
import {
  createPostgresEvaluationStore
} from
  '../../../../src/modules/evaluation/adapters/persistence/postgres-evaluations'
import {
  createModeration
  , type Moderation
} from '../../../../src/modules/evaluation/application/moderation'
import type {
  ModerationOutcome
} from '../../../../src/modules/evaluation/application/ports'
import { createRollSkills } from '../../../../src/modules/skills/index'
import { createLogger } from '../../../../src/platform/logger'
import {
  createInMemoryCategories
} from '../../../unit/modules/evaluation/in-memory-adapters'
import { createIsolatedSchema } from '../../isolated-schema'
import { createTestDatabase } from '../../test-database'
import {
  createFarmer
  , createSkill
  , giveUnits
  , inventoryOf
} from '../skills/skill-fixtures'

const MODERATOR_ID = randomUUID()
const OWN_BATTLE_ID = randomUUID()

const CLASSIFIED: ModerationOutcome = {
  decision: 'CLASSIFIED'
  , classification: { category: 'Deportiva', impact: 'positive'
    , magnitude: 'high' }
}
const REJECTED: ModerationOutcome = { decision: 'REJECTED', reason: 'Vago' }

function moderationOn (database: Sequelize): Moderation {
  return createModeration({
    rolls: createReviewRolls(createPostgresAuraRollRepository(database)
      , createInMemoryBattles([{ id: OWN_BATTLE_ID, status: 'IN_PROGRESS'
        , participantIds: [MODERATOR_ID] }]))
    , store: createPostgresEvaluationStore(database)
    , releaseSkill: createRollSkills(database).release
    , categories: createInMemoryCategories(
      [{ name: 'Deportiva', description: 'deportes' }])
    , logger: createLogger('silent')
    , measures: createEvaluationMeasures(createInMemoryMetrics())
  })
}

// A roll that the AI already sent to review. Each test uses its own, and the
// database is not cleaned (ADR-0002).
async function saveRollInReview (
  database: Sequelize
  , battleId = randomUUID()
  , farmerId: string = randomUUID()
): Promise<string> {
  const [{ id }] = await database.query<{ id: string }>(`
    INSERT INTO aura_rolls
      (battle_id, farmer_id, idempotency_key, description, status)
    VALUES ($1, $2, $3, 'Corrí 10 km', 'IN_REVIEW')
    RETURNING id
  `, { bind: [battleId, farmerId, randomUUID()]
    , type: QueryTypes.SELECT })
  return id
}

interface Written {
  status: string
  decisions: number
  operations: number
  published: number
}

async function written (database: Sequelize, rollId: string): Promise<Written> {
  const [row] = await database.query<Written>(`
    SELECT r.status
      , (SELECT count(*)::int FROM moderation_decisions WHERE roll_id = r.id)
        AS decisions
      , (SELECT count(*)::int FROM operations
          WHERE entity_type = 'aura-roll' AND entity_id = r.id::text
          AND action IN ('ROLL_CLASSIFIED', 'ROLL_REJECTED')) AS operations
      , (SELECT count(*)::int FROM outbox WHERE type = 'roll-evaluated'
          AND payload->>'rollId' = r.id::text) AS published
    FROM aura_rolls r WHERE r.id = $1
  `, { bind: [rollId], type: QueryTypes.SELECT })
  return row
}

describe('moderating a roll in Postgres', function describeModeration () {
  const database = createTestDatabase()
  const moderation = moderationOn(database)

  afterAll(async function closeDatabase () {
    await database.close()
  })

  it('classifies it, records the operation and publishes it together'
    , async function classifies () {
      const rollId = await saveRollInReview(database)
      const decision = await moderation.moderate({ rollId
        , moderatorId: MODERATOR_ID, requestId: 'r-1', outcome: CLASSIFIED })

      expect(await written(database, rollId)).toEqual(
        { status: 'EVALUATED', decisions: 1, operations: 1, published: 1 })
      const [notice] = await database.query<{ payload: object }>(`
        SELECT payload FROM outbox
        WHERE type = 'roll-evaluated' AND payload->>'rollId' = $1
      `, { bind: [rollId], type: QueryTypes.SELECT })
      expect(notice.payload).toMatchObject({ evaluatedBy: 'moderator'
        , moderatorId: MODERATOR_ID, decisionId: decision.id })
    })

  it('rejects it without publishing anything', async function rejects () {
    const rollId = await saveRollInReview(database)
    await moderation.moderate({ rollId, moderatorId: MODERATOR_ID
      , requestId: null, outcome: REJECTED })

    expect(await written(database, rollId)).toEqual(
      { status: 'REJECTED', decisions: 1, operations: 1, published: 0 })
  })

  it('releases the Skill armed in the roll it rejects (F16)'
    , async function releases () {
      const farmerId = await createFarmer(database)
      const skillId = await createSkill(database)
      await giveUnits(database, farmerId, skillId, 1)
      const rollId = await saveRollInReview(database, randomUUID(), farmerId)
      await database.transaction(async function arm (transaction) {
        await createRollSkills(database).reserve({ rollId, farmerId, skillId }
          , transaction)
      })

      await moderation.moderate({ rollId, moderatorId: MODERATOR_ID
        , requestId: null, outcome: REJECTED })

      expect(await inventoryOf(database, farmerId, skillId))
        .toEqual({ available: 1, reserved: 0 })
    })

  it('lets only one of two moderators at once decide (R4)'
    , async function firstWins () {
      const rollId = await saveRollInReview(database)
      const results = await Promise.allSettled([
        moderation.moderate({ rollId, moderatorId: randomUUID()
          , requestId: null, outcome: CLASSIFIED })
        , moderation.moderate({ rollId, moderatorId: randomUUID()
          , requestId: null, outcome: REJECTED })
      ])

      const failures = results.flatMap(function failure (result): unknown[] {
        return result.status === 'rejected' ? [result.reason] : []
      })
      expect(failures).toHaveLength(1)
      expect(failures[0]).toMatchObject({ reason: 'ROLL_NOT_IN_REVIEW' })
      // What the roll shows is the decision of the winner.
      const classifiedWon = results[0].status === 'fulfilled'
      expect(await written(database, rollId)).toEqual({
        status: classifiedWon ? 'EVALUATED' : 'REJECTED'
        , decisions: 1
        , operations: 1
        , published: classifiedWon ? 1 : 0
      })
    })

  it('leaves the roll in review when the decision fails to save'
    , async function rollsBack () {
      const rollId = await saveRollInReview(database)
      // The column rejects it after the state already changed.
      await expect(moderation.moderate({ rollId, moderatorId: 'not-a-uuid'
        , requestId: null, outcome: CLASSIFIED })).rejects.toThrow()

      expect(await written(database, rollId)).toEqual(
        { status: 'IN_REVIEW', decisions: 0, operations: 0, published: 0 })
    })

  it('keeps the decisions append-only (ADR-0002)'
    , async function appendOnly () {
      const rollId = await saveRollInReview(database)
      await moderation.moderate({ rollId, moderatorId: MODERATOR_ID
        , requestId: null, outcome: REJECTED })
      await expect(database.query(
        'UPDATE moderation_decisions SET reason = $2 WHERE roll_id = $1'
        , { bind: [rollId, 'Otro'] })).rejects.toThrow('append-only')
    })
})

// Its own schema, with one row: a row trigger only fires on a row, and a
// DELETE that worked must not empty the shared tables.
describe('the history of the AI in Postgres', function describeHistory () {
  it.each(['ai_evaluations', 'ai_invalid_answers'])(
    'keeps %s append-only (ADR-0002)', async function protectsHistory (table) {
      const schema = await createIsolatedSchema()
      try {
        await schema.database.query(`
          INSERT INTO ai_invalid_answers (roll_id, reason, rubric_version)
          VALUES (gen_random_uuid(), 'not json', 1);
          INSERT INTO ai_evaluations (roll_id, decision, category, impact
            , magnitude, confidence, suggested_score, is_concrete_action
            , confidence_threshold, rubric_version, categories)
          VALUES (gen_random_uuid(), 'EVALUATED', 'Deportiva', 'positive'
            , 'medium', 0.9, 10, true, 0.7, 1, '[]');
        `)
        await expect(schema.database.query(`DELETE FROM ${table}`))
          .rejects.toThrow('append-only')
        await expect(schema.database.query(`TRUNCATE ${table}`))
          .rejects.toThrow('append-only')
      } finally {
        await schema.drop()
      }
    })
})

// Its own schema: the shared one may hold more than 100 rolls in review left
// by other tests.
describe('listing the rolls in review in Postgres', function describeList () {
  it('gives them oldest first, with what the AI said, and without the '
    + 'battles of the moderator', async function lists () {
    const schema = await createIsolatedSchema()
    try {
      const { database } = schema
      const evaluated = await saveRollInReview(database)
      const invalid = await saveRollInReview(database)
      await saveRollInReview(database, OWN_BATTLE_ID)
      await database.query(`
        INSERT INTO ai_evaluations (roll_id, decision, category, impact
          , magnitude, confidence, suggested_score, is_concrete_action
          , confidence_threshold, rubric_version, categories)
        VALUES ($1, 'IN_REVIEW', 'Deportiva', 'positive', 'medium', 0.4, 10
          , true, 0.7, 1, '[]')
      `, { bind: [evaluated] })
      await database.query(`
        INSERT INTO ai_invalid_answers (roll_id, reason, rubric_version)
        VALUES ($1, 'not json', 1), ($1, 'no category', 1)
      `, { bind: [invalid] })

      const listed = await moderationOn(database).listRolls(MODERATOR_ID)

      expect(listed.map(({ id, lastEvaluation, invalidReasons }) => ({
        id, lastEvaluation, invalidReasons
      }))).toEqual([
        {
          id: evaluated
          , lastEvaluation: { category: 'Deportiva', impact: 'positive'
            , magnitude: 'medium', confidence: 0.4 }
          , invalidReasons: []
        }
        , {
          id: invalid
          , lastEvaluation: null
          , invalidReasons: ['not json', 'no category']
        }
      ])
    } finally {
      await schema.drop()
    }
  })
})
