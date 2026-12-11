import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize } from 'sequelize'
import {
  createEvaluationsReading
} from '../../../../src/modules/evaluation/index'
import { createTestDatabase } from '../../test-database'

// The evaluations that the history of F19 explains (ADR-0014).
describe('the evaluations by id', function describeEvaluationsReading () {
  let database: Sequelize

  beforeAll(function connect () {
    database = createTestDatabase()
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  async function insertId (sql: string, bind: unknown[]): Promise<string> {
    const [{ id }] = await database.query<{ id: string }>(sql
      , { bind, type: QueryTypes.SELECT })
    return id
  }

  async function insertAiEvaluation (): Promise<string> {
    return await insertId(`INSERT INTO ai_evaluations (roll_id, decision
      , category, impact, magnitude, confidence, suggested_score
      , is_concrete_action, confidence_threshold, rubric_version, categories)
      VALUES ($1, 'EVALUATED', 'Deportiva', 'positive', 'epic', 0.97, 920
        , true, 0.7, 1, '[]') RETURNING id`, [randomUUID()])
  }

  async function insertDecision (decision: 'CLASSIFIED' | 'REJECTED')
    : Promise<string> {
    const classified = decision === 'CLASSIFIED'
    return await insertId(`INSERT INTO moderation_decisions (roll_id
      , moderator_id, decision, category, impact, magnitude, reason)
      VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`
    , [randomUUID(), randomUUID(), decision
      , classified ? 'Social' : null, classified ? 'negative' : null
      , classified ? 'medium' : null, classified ? null : 'No es una acción'])
  }

  it('reads the evaluations of the AI and the classifications of the '
    + 'Moderators', async function readsBoth () {
    const byAi = await insertAiEvaluation()
    const byModerator = await insertDecision('CLASSIFIED')
    await insertAiEvaluation()

    const evaluations = await createEvaluationsReading(database)([byAi
      , byModerator])

    expect(evaluations).toHaveLength(2)
    expect(evaluations).toContainEqual(expect.objectContaining({ id: byAi
      , by: 'ai', category: 'Deportiva', impact: 'positive'
      , magnitude: 'epic', confidence: 0.97, suggestedScore: 920 }))
    expect(evaluations).toContainEqual(expect.objectContaining({
      id: byModerator, by: 'moderator', category: 'Social'
      , impact: 'negative', magnitude: 'medium'
      , moderatorId: expect.any(String) as string }))
  })

  it('leaves out a rejection, which never reaches an event'
    , async function leavesRejection () {
      const rejection = await insertDecision('REJECTED')
      expect(await createEvaluationsReading(database)([rejection]))
        .toEqual([])
    })
})
