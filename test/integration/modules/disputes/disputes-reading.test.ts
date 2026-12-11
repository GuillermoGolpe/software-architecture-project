import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize } from 'sequelize'
import { createDisputesReading } from '../../../../src/modules/disputes/index'
import {
  createIsolatedSchema
  , type IsolatedSchema
} from '../../isolated-schema'
import { createFarmer } from '../skills/skill-fixtures'

// The disputes that the history of F19 explains, by event (ADR-0014). In a
// schema of its own: the disputes it leaves pending would reach the list of
// every Moderator in the shared one.
describe('the disputes by event', function describeDisputesReading () {
  let schema: IsolatedSchema
  let database: Sequelize

  beforeAll(async function connect () {
    schema = await createIsolatedSchema()
    database = schema.database
  })

  afterAll(async function disconnect () {
    await schema.drop()
  })

  async function insertDispute (eventId: string): Promise<string> {
    const [{ id }] = await database.query<{ id: string }>(`
      INSERT INTO disputes (event_id, battle_id, farmer_id, reason)
      VALUES ($1, $2, $3, 'No pasó así') RETURNING id`
    , { bind: [eventId, randomUUID(), await createFarmer(database)]
      , type: QueryTypes.SELECT })
    return id
  }

  async function resolve (
    disputeId: string
    , decision: string
    , moderatorId: string | null
  ): Promise<void> {
    await database.query(`INSERT INTO dispute_resolutions
      (dispute_id, moderator_id, decision) VALUES ($1, $2, $3)`
    , { bind: [disputeId, moderatorId, decision] })
  }

  it('reads the disputes of the events asked for, with how each ended'
    , async function readsAsked () {
      const [disputed, pending, other] = [randomUUID(), randomUUID()
        , randomUUID()]
      const moderatorId = await createFarmer(database)
      const annulled = await insertDispute(disputed)
      const voided = await insertDispute(disputed)
      const waiting = await insertDispute(pending)
      await insertDispute(other)
      await resolve(annulled, 'ANNULLED', moderatorId)
      await resolve(voided, 'VOIDED', null)

      const disputes = await createDisputesReading(database)([disputed
        , pending])

      expect(disputes.map(({ id, eventId, resolution }) => ({ id, eventId
        , decision: resolution?.decision ?? null
        , moderatorId: resolution?.moderatorId ?? null })))
        .toEqual([
          { id: annulled, eventId: disputed, decision: 'ANNULLED'
            , moderatorId }
          , { id: voided, eventId: disputed, decision: 'VOIDED'
            , moderatorId: null }
          , { id: waiting, eventId: pending, decision: null
            , moderatorId: null }
        ])
      expect(disputes[0]).toMatchObject({ reason: 'No pasó así'
        , resolution: { disputeId: annulled
          , resolvedAt: expect.any(Date) as Date } })
    })

  it('reads nothing for no events', async function readsNothing () {
    expect(await createDisputesReading(database)([])).toEqual([])
  })
})
