import { QueryTypes } from 'sequelize'
import {
  DEMO_ACTIVE_BATTLE_ID
  , DEMO_RULE_IDS
} from '../../../../../src/platform/database/demo-ids'
import { seedDemoRules } from '../../../../../src/platform/database/demo-rules'
import {
  createIsolatedSchema
  , type IsolatedSchema
} from '../../../isolated-schema'

describe('demo categories and rules seeder', function describeDemoRules () {
  let schema: IsolatedSchema

  beforeEach(async function createSchema () {
    schema = await createIsolatedSchema()
  })

  afterEach(async function dropSchema () {
    await schema.drop()
  })

  async function count (sql: string): Promise<number> {
    const [{ total }] = await schema.database.query<{ total: number }>(sql
      , { type: QueryTypes.SELECT })
    return Number(total)
  }

  it('loads the 7 categories of the letter and the rules of the demo '
    + 'battle, once', async function runsTwice () {
    await seedDemoRules(schema.database)
    await seedDemoRules(schema.database)

    expect(await count('SELECT count(*) AS total FROM categories')).toBe(7)
    expect(await count('SELECT count(*) AS total FROM scoring_rules'))
      .toBe(Object.keys(DEMO_RULE_IDS).length)
    expect(await count(`SELECT count(*) AS total FROM scoring_rule_uses
      WHERE battle_id = '${DEMO_ACTIVE_BATTLE_ID}' AND released_at IS NULL`))
      .toBe(Object.keys(DEMO_RULE_IDS).length)
  })
})
