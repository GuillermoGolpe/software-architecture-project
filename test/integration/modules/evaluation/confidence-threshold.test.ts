import { randomUUID } from 'node:crypto'
import { QueryTypes } from 'sequelize'
import {
  createPostgresEvaluationStore
} from
  '../../../../src/modules/evaluation/adapters/persistence/postgres-evaluations'
import {
  createIsolatedSchema
  , type IsolatedSchema
} from '../../isolated-schema'

// Its own schema: changing the one minimum of the test database would change
// how the other tests evaluate.
describe('changing the confidence minimum in Postgres'
  , function describeThreshold () {
    let schema: IsolatedSchema

    beforeEach(async function createSchema () {
      schema = await createIsolatedSchema()
    })

    afterEach(async function dropSchema () {
      await schema.drop()
    })

    it('starts at 0.7', async function startsAt () {
      const store = createPostgresEvaluationStore(schema.database)
      expect(await store.findConfidenceThreshold()).toBe(0.7)
    })

    it('changes the minimum and records who changed it'
      , async function changes () {
        const store = createPostgresEvaluationStore(schema.database)
        const adminId = randomUUID()
        await store.changeConfidenceThreshold(
          { value: 0.85, adminId, requestId: 'r-1' })

        expect(await store.findConfidenceThreshold()).toBe(0.85)
        const operations = await schema.database.query(`
          SELECT actor_id AS "actorId", action, request_id AS "requestId"
          FROM operations WHERE entity_type = 'evaluation-settings'
        `, { type: QueryTypes.SELECT })
        expect(operations).toEqual([{
          actorId: adminId
          , action: 'CONFIDENCE_THRESHOLD_CHANGED'
          , requestId: 'r-1'
        }])
      })
  })
