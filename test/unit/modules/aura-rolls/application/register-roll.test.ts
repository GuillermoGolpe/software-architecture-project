import { randomUUID } from 'node:crypto'
import type {
  NewAuraRoll
} from '../../../../../src/modules/aura-rolls/application/ports'
import {
  countRegistrations
  , createRegisterRoll
  , type RollRegistration
  , RollRegistrationError
} from '../../../../../src/modules/aura-rolls/application/register-roll'
import {
  createRegistrationCounter
} from
  '../../../../../src/modules/aura-rolls/adapters/metrics/registration-counter'
import {
  createInMemoryMetrics
} from '../../../../../src/platform/metrics/in-memory'
import {
  createInMemoryAuraRollRepository
  , createInMemoryBattles
  , createInMemoryRollSkills
  , type InMemoryAuraRollRepository
  , type InMemoryRollSkills
  , type KnownBattle
} from '../in-memory-adapters'

const FARMER_ID = randomUUID()
const SKILL_ID = randomUUID()
const BATTLES: KnownBattle[] = [
  { id: randomUUID(), status: 'IN_PROGRESS', participantIds: [FARMER_ID] }
  , { id: randomUUID(), status: 'FINISHED', participantIds: [FARMER_ID] }
  , { id: randomUUID(), status: 'IN_PROGRESS', participantIds: [] }
]
const [ACTIVE, FINISHED, WITHOUT_FARMER] = BATTLES.map(({ id }) => id)

function newRoll (fields: Partial<NewAuraRoll> = {}): NewAuraRoll {
  return {
    battleId: ACTIVE
    , farmerId: FARMER_ID
    , idempotencyKey: randomUUID()
    , description: 'Won the chess final in ten moves'
    , evidence: null
    , ...fields
  }
}

function request (
  roll: NewAuraRoll
  , skillId: string | null = null
): RollRegistration {
  return { roll, skillId, requestId: null }
}

function setUp (units = 1): {
  rolls: InMemoryAuraRollRepository
  skills: InMemoryRollSkills
  registerRoll: ReturnType<typeof createRegisterRoll>
} {
  const rolls = createInMemoryAuraRollRepository()
  const skills = createInMemoryRollSkills({ [SKILL_ID]: units })
  return {
    rolls
    , skills
    , registerRoll: createRegisterRoll(rolls, createInMemoryBattles(BATTLES)
      , skills)
  }
}

async function expectFailure (
  promise: Promise<unknown>
  , reason: string
): Promise<void> {
  await expect(promise).rejects.toThrow(RollRegistrationError)
  await expect(promise).rejects.toMatchObject({ reason })
}

describe('registerRoll', function describeRegisterRoll () {
  it('saves the roll as pending with its notice and its operation'
    , async function registers () {
      const { rolls, registerRoll } = setUp()
      const result = await registerRoll({
        roll: newRoll()
        , skillId: null
        , requestId: 'r-1'
      })
      expect(result.status).toBe('created')
      expect(result.roll).toMatchObject({ status: 'PENDING', battleId: ACTIVE })
      expect(rolls.notices).toEqual([result.roll.id])
      expect(rolls.operations).toEqual([
        { rollId: result.roll.id, requestId: 'r-1' }
      ])
    })

  it('answers a repeated request with the same roll and writes nothing else'
    , async function repeats () {
      const { rolls, registerRoll } = setUp()
      const roll = newRoll()
      const first = await registerRoll(request(roll))
      const second = await registerRoll(request(roll))
      expect(second).toEqual({ status: 'repeated', roll: first.roll })
      expect(rolls.notices).toHaveLength(1)
      expect(rolls.operations).toHaveLength(1)
    })

  it('accepts a repeat after the battle ended', async function repeatsLate () {
    const battles: KnownBattle[] = [
      { id: ACTIVE, status: 'IN_PROGRESS', participantIds: [FARMER_ID] }
    ]
    const rolls = createInMemoryAuraRollRepository()
    const registerRoll = createRegisterRoll(rolls
      , createInMemoryBattles(battles), createInMemoryRollSkills())
    const roll = newRoll()
    await registerRoll(request(roll))
    battles[0].status = 'FINISHED'
    const repeated = await registerRoll(request(roll))
    expect(repeated.status).toBe('repeated')
  })

  it('rejects the same key with another roll', async function rejectsReuse () {
    const { registerRoll } = setUp()
    const roll = newRoll()
    await registerRoll(request(roll))
    await expectFailure(registerRoll(request({
      ...roll
      , description: 'Something else'
    })), 'IDEMPOTENCY_KEY_REUSED')
  })

  it('answers with the roll of a concurrent request with the same key'
    , async function losesRace () {
      const { rolls, registerRoll } = setUp()
      const roll = newRoll()
      rolls.loseNextInsertTo(roll)
      const result = await registerRoll(request(roll))
      expect(result.status).toBe('repeated')
      expect(rolls.rolls).toHaveLength(1)
    })

  it.each([
    ['BATTLE_NOT_FOUND', randomUUID()]
    , ['BATTLE_NOT_ACTIVE', FINISHED]
    , ['NOT_A_PARTICIPANT', WITHOUT_FARMER]
  ])('fails with %s and saves nothing', async function rejectsBattle (
    reason
    , battleId
  ) {
    const { rolls, registerRoll } = setUp()
    await expectFailure(registerRoll(request(newRoll({ battleId })))
      , reason)
    expect(rolls.rolls).toEqual([])
    expect(rolls.notices).toEqual([])
  })
})

describe('registerRoll with a Skill (F16)', function describeArming () {
  it('arms the Skill in the roll it creates', async function arms () {
    const { skills, registerRoll } = setUp()
    const { roll } = await registerRoll(request(newRoll(), SKILL_ID))
    expect(skills.armed.get(roll.id)).toBe(SKILL_ID)
    expect(skills.units.get(SKILL_ID)).toBe(0)
  })

  it('fails with SKILL_NOT_AVAILABLE when no unit is left'
    , async function rejectsWithoutUnits () {
      const { registerRoll } = setUp(0)
      await expectFailure(registerRoll(request(newRoll(), SKILL_ID))
        , 'SKILL_NOT_AVAILABLE')
    })

  it('does not take a second unit for a repeated request (R4)'
    , async function repeatsWithSkill () {
      const { skills, registerRoll } = setUp(2)
      const roll = newRoll()
      await registerRoll(request(roll, SKILL_ID))
      const repeated = await registerRoll(request(roll, SKILL_ID))
      expect(repeated.status).toBe('repeated')
      expect(skills.units.get(SKILL_ID)).toBe(1)
    })

  it.each([
    ['another Skill', randomUUID()]
    , ['no Skill', null]
  ])('rejects the same key with %s', async function rejectsOtherSkill (
    name
    , skillId
  ) {
    const { registerRoll } = setUp()
    const roll = newRoll()
    await registerRoll(request(roll, SKILL_ID))
    await expectFailure(registerRoll(request(roll, skillId))
      , 'IDEMPOTENCY_KEY_REUSED')
  })
})

describe('countRegistrations', function describeCount () {
  it('counts a new roll, but not a repeated request (R4, ADR-0009)'
    , async function countsNew () {
      const metrics = createInMemoryMetrics()
      const registerRoll = countRegistrations(setUp().registerRoll
        , createRegistrationCounter(metrics))
      const roll = newRoll()
      await registerRoll(request(roll))
      await registerRoll(request(roll))

      expect(metrics.count('rolls_registered_total', {})).toBe(1)
    })
})
