import { QueryTypes } from 'sequelize'
import {
  DEMO_FARMER
  , seedDemoUser
} from '../../../../../src/platform/database/demo-users'
import {
  startSimulator
  , stopSimulators
} from '../../../../unit/simulators/auth/running-simulator'
import {
  createIsolatedSchema
  , type IsolatedSchema
} from '../../../isolated-schema'

interface DemoFarmerRow {
  id: string
  roles: string[]
}

const SUCCESS = { behavior: { mode: 'success', delayMs: 0 } } as const

async function readDemoFarmers (
  schema: IsolatedSchema
): Promise<DemoFarmerRow[]> {
  return await schema.database.query<DemoFarmerRow>(`
    SELECT u.id, array_agg(r.role) AS roles
    FROM users u LEFT JOIN user_roles r ON r.user_id = u.id
    WHERE u.email = $1 GROUP BY u.id`
  , { bind: [DEMO_FARMER.email], type: QueryTypes.SELECT })
}

describe('demo farmer seeder', function describeDemoFarmer () {
  let schema: IsolatedSchema

  beforeEach(async function createSchema () {
    schema = await createIsolatedSchema()
  })

  afterEach(async function dropSchema () {
    await schema.drop()
  })

  afterAll(stopSimulators)

  it('creates the farmer with its fixed id and the Farmer role, once'
    , async function runsTwice () {
      const simulator = await startSimulator({ ...SUCCESS })
      await seedDemoUser(schema.database, simulator.url, DEMO_FARMER)
      await seedDemoUser(schema.database, simulator.url, DEMO_FARMER)

      expect(await readDemoFarmers(schema))
        .toEqual([{ id: DEMO_FARMER.id, roles: ['FARMER'] }])
    })

  it('fails with a hint when the email exists with another id'
    , async function failsOnOtherId () {
      await schema.database.query(
        'INSERT INTO users (email, auth_subject) VALUES ($1, $2)'
        , { bind: [DEMO_FARMER.email, 'old-sub'] })
      const simulator = await startSimulator({ ...SUCCESS })

      await expect(seedDemoUser(schema.database, simulator.url, DEMO_FARMER))
        .rejects.toThrow('recreate the database')
      const [farmer] = await readDemoFarmers(schema)
      expect(farmer.id).not.toBe(DEMO_FARMER.id)
    })
})
