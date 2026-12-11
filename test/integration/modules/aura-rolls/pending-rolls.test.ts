import { randomUUID } from 'node:crypto'
import {
  registerRollStates
} from '../../../../src/modules/aura-rolls/index'
import {
  createInMemoryMetrics
} from '../../../../src/platform/metrics/in-memory'
import {
  createIsolatedSchema
  , type IsolatedSchema
} from '../../isolated-schema'

// Counts the whole table, so it uses a schema of its own (AGENTS.md).
describe('the pending rolls of R7', function describePendingRolls () {
  let schema: IsolatedSchema

  beforeEach(async function createSchema () {
    schema = await createIsolatedSchema()
  })

  afterEach(async function dropSchema () {
    await schema.drop()
  })

  async function insertRoll (status: string): Promise<void> {
    await schema.database.query(`
      INSERT INTO aura_rolls
        (battle_id, farmer_id, idempotency_key, description, status)
      VALUES ($1, $2, $3, 'Corrí 10 km', $4)`
    , { bind: [randomUUID(), randomUUID(), randomUUID(), status] })
  }

  it('separates the rolls that wait for the AI and for a Moderator'
    , async function separates () {
      await insertRoll('PENDING')
      await insertRoll('PENDING')
      await insertRoll('IN_REVIEW')
      await insertRoll('EVALUATED')
      const metrics = createInMemoryMetrics()
      registerRollStates(metrics, schema.database)

      expect(await metrics.readState('rolls_pending')).toEqual([
        { labels: { waiting: 'ai' }, value: 2 }
        , { labels: { waiting: 'moderator' }, value: 1 }
      ])
    })

  it('reports zero when nothing waits', async function reportsZero () {
    const metrics = createInMemoryMetrics()
    registerRollStates(metrics, schema.database)

    expect(await metrics.readState('rolls_pending')).toEqual([
      { labels: { waiting: 'ai' }, value: 0 }
      , { labels: { waiting: 'moderator' }, value: 0 }
    ])
  })
})
