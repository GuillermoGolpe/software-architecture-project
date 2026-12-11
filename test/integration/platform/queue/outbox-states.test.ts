import {
  createInMemoryMetrics
} from '../../../../src/platform/metrics/in-memory'
import type {
  StateReading
} from '../../../../src/platform/metrics/metrics'
import { registerOutboxStates } from '../../../../src/platform/queue/metrics'
import {
  createIsolatedSchema
  , type IsolatedSchema
} from '../../isolated-schema'

const TYPES = ['roll-registered', 'roll-evaluated']

// Reads the whole outbox, so it uses a schema of its own (AGENTS.md).
describe('the open notices of R7', function describeOpenNotices () {
  let schema: IsolatedSchema

  beforeEach(async function createSchema () {
    schema = await createIsolatedSchema()
  })

  afterEach(async function dropSchema () {
    await schema.drop()
  })

  // A notice created some seconds ago, still open or already processed.
  async function insertNotice (
    type: string
    , secondsAgo: number
    , closed: boolean
  ): Promise<void> {
    await schema.database.query(`
      INSERT INTO outbox (type, payload, created_at, closed_at)
      VALUES ($1, '{}', now() - make_interval(secs => $2)
        , CASE WHEN $3 THEN now() END)`
    , { bind: [type, secondsAgo, closed] })
  }

  async function readOldest (): Promise<StateReading[]> {
    const metrics = createInMemoryMetrics()
    registerOutboxStates(metrics, schema.database, TYPES)
    return await metrics.readState('outbox_oldest_open_seconds')
  }

  it('reports the age of the oldest open notice of each type'
    , async function reportsOldest () {
      await insertNotice('roll-evaluated', 30, false)
      await insertNotice('roll-evaluated', 10, false)
      await insertNotice('roll-registered', 5, false)

      const [registered, evaluated] = await readOldest()

      expect(registered.labels).toEqual({ type: 'roll-registered' })
      expect(registered.value).toBeGreaterThanOrEqual(5)
      expect(registered.value).toBeLessThan(10)
      expect(evaluated.labels).toEqual({ type: 'roll-evaluated' })
      expect(evaluated.value).toBeGreaterThanOrEqual(30)
      expect(evaluated.value).toBeLessThan(35)
    })

  it('counts the open notices of each type, without the closed ones'
    , async function countsOpen () {
      await insertNotice('roll-evaluated', 30, false)
      await insertNotice('roll-evaluated', 10, false)
      await insertNotice('roll-evaluated', 60, true)
      const metrics = createInMemoryMetrics()
      registerOutboxStates(metrics, schema.database, TYPES)

      expect(await metrics.readState('outbox_open')).toEqual([
        { labels: { type: 'roll-registered' }, value: 0 }
        , { labels: { type: 'roll-evaluated' }, value: 2 }
      ])
    })

  // A processed notice no longer delays anything, however old it is.
  it('reports zero when every notice is closed', async function reportsZero () {
    await insertNotice('roll-evaluated', 120, true)

    expect(await readOldest()).toEqual([
      { labels: { type: 'roll-registered' }, value: 0 }
      , { labels: { type: 'roll-evaluated' }, value: 0 }
    ])
  })
})
