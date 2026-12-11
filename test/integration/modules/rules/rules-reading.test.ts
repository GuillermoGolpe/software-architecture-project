import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize } from 'sequelize'
import { createRulesReading } from '../../../../src/modules/rules/index'
import { createTestDatabase } from '../../test-database'

// The rules that the history of F19 explains (ADR-0014).
describe('the rules by id', function describeRulesReading () {
  let database: Sequelize

  beforeAll(function connect () {
    database = createTestDatabase()
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  async function insertRule (value: number, inForce: boolean)
    : Promise<string> {
    const [{ id }] = await database.query<{ id: string }>(`
      INSERT INTO scoring_rules (category, impact, magnitude, value, in_force)
      VALUES ($1, 'positive', 'epic', $2, $3) RETURNING id`
    , { bind: [randomUUID(), value, inForce], type: QueryTypes.SELECT })
    return id
  }

  it('reads the rules asked for, also the ones switched off'
    , async function readsAsked () {
      const inForce = await insertRule(1000, true)
      const switchedOff = await insertRule(500, false)
      await insertRule(10, true)

      const rules = await createRulesReading(database)([inForce, switchedOff])

      expect(rules).toHaveLength(2)
      expect(rules).toContainEqual(expect.objectContaining({ id: switchedOff
        , impact: 'positive', magnitude: 'epic', value: 500, inForce: false }))
      expect(rules.map(({ id }) => id)).toContain(inForce)
    })
})
