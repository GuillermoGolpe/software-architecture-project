import {
  createBattleParticipation
} from
  '../../../../../src/modules/battles/adapters/persistence/postgres-battles'
import {
  createLockEnabledFarmers
} from
  '../../../../../src/modules/farmers/adapters/persistence/postgres-licences'
import {
  DEMO_ACTIVE_BATTLE_ID
  , DEMO_FARMER_ID
  , DEMO_FINISHED_BATTLE_ID
} from '../../../../../src/platform/database/demo-ids'
import {
  DEMO_ADMIN
  , DEMO_FARMER
  , seedDemoUser
} from '../../../../../src/platform/database/demo-users'
import {
  up
} from
  '../../../../../src/platform/database/seeders/20261117100000-battles-demo'
import {
  startSimulator
  , stopSimulators
} from '../../../../unit/simulators/auth/running-simulator'
import {
  createIsolatedSchema
  , type IsolatedSchema
} from '../../../isolated-schema'

const SUCCESS = { behavior: { mode: 'success', delayMs: 0 } } as const

describe('demo battles seeder', function describeDemoBattles () {
  let schema: IsolatedSchema
  const authServiceUrl = process.env.AUTH_SERVICE_URL

  beforeEach(async function createSchema () {
    schema = await createIsolatedSchema()
  })

  afterEach(async function dropSchema () {
    process.env.AUTH_SERVICE_URL = authServiceUrl
    await schema.drop()
  })

  afterAll(stopSimulators)

  it('leaves the demo farmer enabled in an active and a finished battle, once'
    , async function runsTwice () {
      const simulator = await startSimulator({ ...SUCCESS })
      process.env.AUTH_SERVICE_URL = simulator.url
      await seedDemoUser(schema.database, simulator.url, DEMO_ADMIN)
      await seedDemoUser(schema.database, simulator.url, DEMO_FARMER)
      const queryInterface = schema.database.getQueryInterface()
      await up(queryInterface)
      await up(queryInterface)

      const { check, battlesOf } = createBattleParticipation(schema.database)
      const lockEnabledFarmers = createLockEnabledFarmers(schema.database)
      await schema.database.transaction(async function read (transaction) {
        expect(await check(DEMO_ACTIVE_BATTLE_ID, DEMO_FARMER_ID, transaction))
          .toBe('open')
        expect(await check(DEMO_FINISHED_BATTLE_ID, DEMO_FARMER_ID
          , transaction)).toBe('battle-not-active')
        expect(await lockEnabledFarmers(transaction, [DEMO_FARMER_ID]))
          .toEqual([DEMO_FARMER_ID])
      })
      expect((await battlesOf(DEMO_FARMER_ID)).sort())
        .toEqual([DEMO_ACTIVE_BATTLE_ID, DEMO_FINISHED_BATTLE_ID])
    })
})
