import { randomUUID } from 'node:crypto'
import {
  createPostgresAuraRollRepository
} from
  '../../../../src/modules/aura-rolls/adapters/persistence/postgres-aura-rolls'
import { createTestDatabase } from '../../test-database'

// When a roll goes to review is kept, so the metrics measure the wait of
// the Moderator (ADR-0009).
describe('in_review_since', function describeInReviewSince () {
  const database = createTestDatabase()
  const rolls = createPostgresAuraRollRepository(database)

  afterAll(async function closeDatabase () {
    await database.close()
  })

  async function insertRoll (): Promise<string> {
    const roll = await rolls.runInTransaction(async function insert (tx) {
      return await rolls.insert({
        battleId: randomUUID()
        , farmerId: randomUUID()
        , idempotencyKey: randomUUID()
        , description: 'Corrí 10 km'
        , evidence: null
      }, null, tx)
    })
    if (roll === null) {
      throw new Error('The roll was not saved')
    }
    return roll.id
  }

  it('is set when the roll goes to review', async function setsDate () {
    const id = await insertRoll()
    expect((await rolls.findById(id))?.inReviewSince).toBeNull()

    await rolls.runInTransaction(async function toReview (tx) {
      await rolls.leavePending(id, 'IN_REVIEW', tx)
    })

    expect((await rolls.findById(id))?.inReviewSince).toBeInstanceOf(Date)
  })

  it('stays null for a roll the AI evaluates', async function staysNull () {
    const id = await insertRoll()
    await rolls.runInTransaction(async function evaluate (tx) {
      await rolls.leavePending(id, 'EVALUATED', tx)
    })

    expect((await rolls.findById(id))?.inReviewSince).toBeNull()
  })
})
