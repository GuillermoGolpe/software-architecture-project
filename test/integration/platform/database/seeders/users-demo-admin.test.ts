import { QueryTypes } from 'sequelize'
import {
  DEMO_ADMIN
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

interface DemoAdminRow {
  authSubject: string
  roles: string[]
}

const SUCCESS = { behavior: { mode: 'success', delayMs: 0 } } as const

async function readDemoAdmins (
  schema: IsolatedSchema
): Promise<DemoAdminRow[]> {
  return await schema.database.query<DemoAdminRow>(`
    SELECT u.auth_subject AS "authSubject", array_agg(r.role) AS roles
    FROM users u LEFT JOIN user_roles r ON r.user_id = u.id
    WHERE u.email = $1 GROUP BY u.id`
  , { bind: [DEMO_ADMIN.email], type: QueryTypes.SELECT })
}

describe('demo Admin seeder', function describeDemoAdmin () {
  let schema: IsolatedSchema

  beforeEach(async function createSchema () {
    schema = await createIsolatedSchema()
  })

  afterEach(async function dropSchema () {
    await schema.drop()
  })

  afterAll(stopSimulators)

  it('creates the Admin once, however many times it runs'
    , async function runsTwice () {
      const simulator = await startSimulator({ ...SUCCESS })
      await seedDemoUser(schema.database, simulator.url, DEMO_ADMIN)
      const [first] = await readDemoAdmins(schema)
      await seedDemoUser(schema.database, simulator.url, DEMO_ADMIN)

      expect(await readDemoAdmins(schema)).toEqual([
        { authSubject: first.authSubject, roles: ['ADMIN'] }
      ])
    })

  it('takes the new sub of a simulator that lost its accounts and gives the '
    + 'Admin role back', async function recovers () {
    await seedDemoUser(schema.database
      , (await startSimulator({ ...SUCCESS })).url, DEMO_ADMIN)
    await schema.database.query('DELETE FROM user_roles')
    const [before] = await readDemoAdmins(schema)

    await seedDemoUser(schema.database
      , (await startSimulator({ ...SUCCESS })).url, DEMO_ADMIN)

    const [after] = await readDemoAdmins(schema)
    expect(after.authSubject).not.toBe(before.authSubject)
    expect(after.roles).toEqual(['ADMIN'])
  })

  it('asks to start the simulator when it does not answer'
    , async function failsWithHint () {
      await expect(seedDemoUser(schema.database, 'http://localhost:1'
        , DEMO_ADMIN))
        .rejects.toThrow('npm run auth-simulator')
      expect(await readDemoAdmins(schema)).toEqual([])
    })

  it('fails when the simulator rejects the account'
    , async function failsOnReject () {
      const simulator = await startSimulator({
        behavior: { mode: 'reject', delayMs: 0 }
      })
      await expect(seedDemoUser(schema.database, simulator.url, DEMO_ADMIN))
        .rejects.toThrow('success mode')
      expect(await readDemoAdmins(schema)).toEqual([])
    })
})
