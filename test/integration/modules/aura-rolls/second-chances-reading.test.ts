import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize } from 'sequelize'
import {
  createSecondChancesReading
} from '../../../../src/modules/aura-rolls/index'
import { createIsolatedSchema } from '../../isolated-schema'
import { createTestDatabase } from '../../test-database'

// The Second Chances that the history of F19 explains, by the event each one
// invalidated (ADR-0014, ADR-0016).
describe('the Second Chances by event', function describeSecondChances () {
  let database: Sequelize

  beforeAll(function connect () {
    database = createTestDatabase()
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  async function useSecondChance (eventId: string): Promise<string> {
    const [{ id: rollId }] = await database.query<{ id: string }>(`
      INSERT INTO aura_rolls
        (battle_id, farmer_id, idempotency_key, description, status)
      VALUES ($1, $2, $3, 'Rendí el final', 'PENDING') RETURNING id`
    , { bind: [randomUUID(), randomUUID(), randomUUID()]
      , type: QueryTypes.SELECT })
    await database.query(`INSERT INTO second_chances
      (roll_id, event_id, farmer_id, skill) VALUES ($1, $2, $3, $4::jsonb)`
    , { bind: [rollId, eventId, randomUUID()
      , JSON.stringify({ name: 'Second Chance' })] })
    return rollId
  }

  it('reads the Second Chance of each event asked for, with its Skill'
    , async function readsAsked () {
      const [asked, other] = [randomUUID(), randomUUID()]
      const rollId = await useSecondChance(asked)
      await useSecondChance(other)

      expect(await createSecondChancesReading(database)([asked]))
        .toEqual([expect.objectContaining({ rollId, eventId: asked
          , skill: { name: 'Second Chance' }
          , usedAt: expect.any(Date) as Date })])
    })

  it('reads nothing for no events', async function readsNothing () {
    expect(await createSecondChancesReading(database)([])).toEqual([])
  })
})

// Its own schema, with one row: a row trigger only fires on a row, and a
// DELETE that worked must not empty the shared table.
describe('the Second Chances in Postgres', function describeHistory () {
  it('keeps them append-only (ADR-0002, ADR-0016)'
    , async function protectsHistory () {
      const schema = await createIsolatedSchema()
      try {
        await schema.database.query(`
          WITH roll AS (
            INSERT INTO aura_rolls
              (battle_id, farmer_id, idempotency_key, description, status)
            VALUES (gen_random_uuid(), gen_random_uuid(), gen_random_uuid()
              , 'Rendí el final', 'PENDING')
            RETURNING id, farmer_id)
          INSERT INTO second_chances (roll_id, event_id, farmer_id, skill)
          SELECT id, gen_random_uuid(), farmer_id, '{}' FROM roll`)
        await expect(schema.database.query(
          'UPDATE second_chances SET event_id = gen_random_uuid()'))
          .rejects.toThrow('append-only')
        await expect(schema.database.query('DELETE FROM second_chances'))
          .rejects.toThrow('append-only')
        await expect(schema.database.query('TRUNCATE second_chances'))
          .rejects.toThrow('append-only')
      } finally {
        await schema.drop()
      }
    })
})
