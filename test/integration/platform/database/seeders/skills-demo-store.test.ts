import { QueryTypes } from 'sequelize'
import { DEMO_SKILL_IDS } from '../../../../../src/platform/database/demo-ids'
import {
  seedDemoSkills
} from '../../../../../src/platform/database/demo-skills'
import {
  createIsolatedSchema
  , type IsolatedSchema
} from '../../../isolated-schema'

describe('demo store seeder', function describeDemoStore () {
  let schema: IsolatedSchema

  beforeEach(async function createSchema () {
    schema = await createIsolatedSchema()
  })

  afterEach(async function dropSchema () {
    await schema.drop()
  })

  it('loads the four Skills of the letter, once', async function runsTwice () {
    await seedDemoSkills(schema.database)
    await seedDemoSkills(schema.database)

    const rows = await schema.database.query<{ id: string }>(
      'SELECT id FROM skills ORDER BY id', { type: QueryTypes.SELECT })
    expect(rows.map(({ id }) => id))
      .toEqual(Object.values(DEMO_SKILL_IDS).sort())
  })
})
