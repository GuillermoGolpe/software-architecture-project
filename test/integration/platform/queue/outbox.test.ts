import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize } from 'sequelize'
import { closeNotice } from '../../../../src/platform/queue/outbox'
import { createTestDatabase } from '../../test-database'

// Each test uses notices of a type of its own, so the others do not count.
describe('the outbox', function describeOutbox () {
  let database: Sequelize

  beforeAll(function connect () {
    database = createTestDatabase()
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  async function publishedAgo (type: string, seconds: number)
    : Promise<string> {
    const [{ id }] = await database.query<{ id: string }>(`
      INSERT INTO outbox (type, payload, created_at)
      VALUES ($1, '{}', now() - make_interval(secs => $2)) RETURNING id`
    , { bind: [type, seconds], type: QueryTypes.SELECT })
    return id
  }

  async function close (id: string): Promise<number | null> {
    return await database.transaction(async function closeIt (transaction) {
      return await closeNotice(database, transaction, id)
    })
  }

  describe('closeNotice', function describeCloseNotice () {
    it('returns how long the notice waited since it was published'
      , async function returnsWait () {
        const id = await publishedAgo(randomUUID(), 30)

        const waited = await close(id)

        expect(waited).toBeGreaterThanOrEqual(30)
        expect(waited).toBeLessThan(60)
      })

    it('returns null for a notice already closed, a repeated one (R4)'
      , async function repeated () {
        const id = await publishedAgo(randomUUID(), 5)
        await close(id)

        expect(await close(id)).toBeNull()
      })
  })
})
