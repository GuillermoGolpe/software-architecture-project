import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize } from 'sequelize'
import { createRollsReading } from '../../../../src/modules/aura-rolls/index'
import { createTestDatabase } from '../../test-database'

// The rolls that the history of F19 explains (ADR-0014).
describe('the rolls by id', function describeRollsReading () {
  let database: Sequelize

  beforeAll(function connect () {
    database = createTestDatabase()
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  async function insertRoll (description: string): Promise<string> {
    const [{ id }] = await database.query<{ id: string }>(`
      INSERT INTO aura_rolls
        (battle_id, farmer_id, idempotency_key, description, status)
      VALUES ($1, $2, $3, $4, 'EVALUATED') RETURNING id`
    , { bind: [randomUUID(), randomUUID(), randomUUID(), description]
      , type: QueryTypes.SELECT })
    return id
  }

  it('reads only the rolls asked for, with their text and state'
    , async function readsAsked () {
      const first = await insertRoll('Marcó el punto ganador')
      const second = await insertRoll('Ayudó a un rival lesionado')
      await insertRoll('Una tirada que no se pide')

      const rolls = await createRollsReading(database)([first, second])

      expect(rolls).toHaveLength(2)
      expect(rolls).toContainEqual(expect.objectContaining({ id: first
        , description: 'Marcó el punto ganador', status: 'EVALUATED'
        , registeredAt: expect.any(Date) as Date }))
      expect(rolls.map(({ id }) => id)).toContain(second)
    })

  it('reads nothing for no ids', async function readsNothing () {
    expect(await createRollsReading(database)([])).toEqual([])
  })
})
