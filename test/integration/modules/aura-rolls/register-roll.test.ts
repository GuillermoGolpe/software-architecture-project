import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize } from 'sequelize'
import {
  createInMemoryBattles
} from '../../../unit/modules/aura-rolls/in-memory-adapters'
import {
  createPostgresAuraRollRepository
} from
  '../../../../src/modules/aura-rolls/adapters/persistence/postgres-aura-rolls'
import type {
  NewAuraRoll
} from '../../../../src/modules/aura-rolls/application/ports'
import {
  createRegisterRoll
  , type RegisterRoll
  , type RollRegistration
} from '../../../../src/modules/aura-rolls/application/register-roll'
import { createRollSkills } from '../../../../src/modules/skills/index'
import {
  createFarmer
  , createSkill
  , giveUnits
  , inventoryOf
} from '../skills/skill-fixtures'
import { createTestDatabase } from '../../test-database'

// R1: the registration of a roll, without its processing.
const MAX_REGISTRATION_MS = 500
const ROLLS_PER_MINUTE = 200
const CONCURRENT_ROLLS = 20

interface Written {
  rolls: number
  notices: number
  operations: number
}

interface TestRegistration {
  registerRoll: RegisterRoll
  newRoll: (fields?: Partial<NewAuraRoll>) => NewAuraRoll
  farmerId: string
}

// Each test uses its own farmer and battle, so tests never share rows and
// the database is not cleaned between them (ADR-0002). The farmer is a real
// user, because the Skills of the inventory point to it.
async function setUp (database: Sequelize): Promise<TestRegistration> {
  const farmerId = await createFarmer(database)
  const battleId = randomUUID()
  const battles = createInMemoryBattles([
    { id: battleId, status: 'IN_PROGRESS', participantIds: [farmerId] }
  ])
  return {
    registerRoll: createRegisterRoll(
      createPostgresAuraRollRepository(database), battles
      , createRollSkills(database))
    , newRoll: function newRoll (fields = {}) {
      return {
        battleId
        , farmerId
        , idempotencyKey: randomUUID()
        , description: 'Ran a marathon dressed as a banana'
        , evidence: null
        , ...fields
      }
    }
    , farmerId
  }
}

function request (
  roll: NewAuraRoll
  , skillId: string | null = null
): RollRegistration {
  return { roll, skillId, requestId: null }
}

// A Skill the farmer has the given units of.
async function giveSkill (
  database: Sequelize
  , farmerId: string
  , units: number
): Promise<string> {
  const skillId = await createSkill(database)
  await giveUnits(database, farmerId, skillId, units)
  return skillId
}

// What the registrations of a farmer wrote, in its three tables.
async function countWritten (
  database: Sequelize
  , farmerId: string
): Promise<Written> {
  const [written] = await database.query<Written>(`
    SELECT
      (SELECT count(*)::int FROM aura_rolls WHERE farmer_id = $1) AS rolls
      , (SELECT count(*)::int FROM outbox o JOIN aura_rolls r
          ON r.id = (o.payload->>'rollId')::uuid
        WHERE o.type = 'roll-registered' AND r.farmer_id = $1) AS notices
      , (SELECT count(*)::int FROM operations
        WHERE action = 'ROLL_REGISTERED' AND actor_id = $1::text)
        AS operations
  `, { bind: [farmerId], type: QueryTypes.SELECT })
  return written
}

describe('registering a roll in Postgres', function describeRegisterRoll () {
  const database = createTestDatabase()

  afterAll(async function closeDatabase () {
    await database.close()
  })

  it('saves the roll, its notice and its operation together'
    , async function savesTogether () {
      const { registerRoll, newRoll, farmerId } = await setUp(database)
      const { roll } = await registerRoll({
        roll: newRoll()
        , skillId: null
        , requestId: 'r-1'
      })

      expect(roll.status).toBe('PENDING')
      expect(await countWritten(database, farmerId))
        .toEqual({ rolls: 1, notices: 1, operations: 1 })
      const [notice] = await database.query<{ payload: unknown }>(
        'SELECT payload FROM outbox WHERE payload->>\'rollId\' = $1'
        , { bind: [roll.id], type: QueryTypes.SELECT })
      expect(notice.payload).toEqual({ rollId: roll.id })
    })

  it('writes nothing for a battle that is not active'
    , async function savesNothing () {
      const { registerRoll, newRoll, farmerId } = await setUp(database)
      await expect(registerRoll(request(newRoll({ battleId: randomUUID() }))))
        .rejects.toMatchObject({ reason: 'BATTLE_NOT_FOUND' })
      expect(await countWritten(database, farmerId))
        .toEqual({ rolls: 0, notices: 0, operations: 0 })
    })

  it('keeps one roll, one notice and one operation when the same request '
    + 'arrives twice at once', async function concurrentRepeat () {
    const { registerRoll, newRoll, farmerId } = await setUp(database)
    const roll = newRoll()
    const results = await Promise.all([
      registerRoll(request(roll))
      , registerRoll(request(roll))
    ])

    expect(results.map(({ status }) => status).sort())
      .toEqual(['created', 'repeated'])
    expect(results[0].roll.id).toBe(results[1].roll.id)
    expect(await countWritten(database, farmerId))
      .toEqual({ rolls: 1, notices: 1, operations: 1 })
  })

  it('reserves a unit of the Skill armed in the roll (F16)'
    , async function armsSkill () {
      const { registerRoll, newRoll, farmerId } = await setUp(database)
      const skillId = await giveSkill(database, farmerId, 2)

      await registerRoll(request(newRoll(), skillId))

      expect(await inventoryOf(database, farmerId, skillId))
        .toEqual({ available: 1, reserved: 1 })
    })

  it('writes nothing when the Skill has no unit left'
    , async function rollsBack () {
      const { registerRoll, newRoll, farmerId } = await setUp(database)
      const skillId = await giveSkill(database, farmerId, 0)

      await expect(registerRoll(request(newRoll(), skillId)))
        .rejects.toMatchObject({ reason: 'SKILL_NOT_AVAILABLE' })

      expect(await countWritten(database, farmerId))
        .toEqual({ rolls: 0, notices: 0, operations: 0 })
    })

  it('reserves one unit when the same request with a Skill arrives twice '
    + 'at once', async function concurrentRepeatWithSkill () {
    const { registerRoll, newRoll, farmerId } = await setUp(database)
    const skillId = await giveSkill(database, farmerId, 2)
    const roll = newRoll()

    await Promise.all([
      registerRoll(request(roll, skillId))
      , registerRoll(request(roll, skillId))
    ])

    expect(await inventoryOf(database, farmerId, skillId))
      .toEqual({ available: 1, reserved: 1 })
  })

  it(`registers ${ROLLS_PER_MINUTE} rolls with a Skill in under `
    + `${MAX_REGISTRATION_MS} ms each`, async function meetsR1 () {
    const { registerRoll, newRoll, farmerId } = await setUp(database)
    const skillId = await giveSkill(database, farmerId, ROLLS_PER_MINUTE)
    const durations: number[] = []
    for (let sent = 0; sent < ROLLS_PER_MINUTE; sent += CONCURRENT_ROLLS) {
      const batch = Array.from({ length: CONCURRENT_ROLLS }
        , async function timeOne () {
          const startedAt = performance.now()
          await registerRoll(request(newRoll(), skillId))
          durations.push(performance.now() - startedAt)
        })
      await Promise.all(batch)
    }

    expect(durations).toHaveLength(ROLLS_PER_MINUTE)
    expect(Math.max(...durations)).toBeLessThan(MAX_REGISTRATION_MS)
    expect((await countWritten(database, farmerId)).rolls)
      .toBe(ROLLS_PER_MINUTE)
    expect(await inventoryOf(database, farmerId, skillId))
      .toEqual({ available: 0, reserved: ROLLS_PER_MINUTE })
  })
})
