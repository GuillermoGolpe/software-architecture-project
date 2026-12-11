import { randomUUID } from 'node:crypto'
import type {
  CloseEventDisputes
  , RollEvents
} from '../../../../../src/modules/aura-rolls/application/ports'
import {
  createUseSecondChance
  , SecondChanceError
  , type SecondChanceRequest
  , type UseSecondChance
} from '../../../../../src/modules/aura-rolls/application/second-chance'
import type {
  AuraRoll
} from '../../../../../src/modules/aura-rolls/domain/aura-roll'
import { createLogger } from '../../../../../src/platform/logger'
import {
  createInMemoryAuraRollRepository
  , createInMemoryBattles
  , createInMemoryRollSkills
  , type InMemoryAuraRollRepository
  , type InMemoryRollSkills
  , type KnownBattle
} from '../in-memory-adapters'

const FARMER_ID = randomUUID()
const SECOND_CHANCE_ID = randomUUID()
const DOUBLE_AURA_ID = randomUUID()
const BATTLES: KnownBattle[] = [
  { id: randomUUID(), status: 'IN_PROGRESS', participantIds: [FARMER_ID] }
  , { id: randomUUID(), status: 'FINISHED', participantIds: [FARMER_ID] }
]
const [ACTIVE, FINISHED] = BATTLES.map(({ id }) => id)

// The events of scoring and the disputes, as aura-rolls sees them.
interface FakeScoring extends RollEvents {
  eventOf: Map<string, string>
  invalidated: string[]
  compensated: string[]
}

function createFakeScoring (): FakeScoring {
  const eventOf = new Map<string, string>()
  const invalidated: string[] = []
  const compensated: string[] = []
  return {
    eventOf
    , invalidated
    , compensated
    , findOfRoll: async function findOfRoll (rollId) {
      const id = eventOf.get(rollId)
      return await Promise.resolve(id === undefined
        || invalidated.includes(id)
        ? null
        : { id })
    }
    , invalidate: async function invalidate (eventId) {
      await Promise.resolve()
      if (invalidated.includes(eventId)) {
        return false
      }
      invalidated.push(eventId)
      return true
    }
    , compensate: async function compensate ({ eventId }) {
      await Promise.resolve()
      if (compensated.includes(eventId)) {
        return 'already-compensated'
      }
      compensated.push(eventId)
      return 'compensated'
    }
  }
}

interface SetUp {
  rolls: InMemoryAuraRollRepository
  skills: InMemoryRollSkills
  scoring: FakeScoring
  closed: string[]
  annulled: Set<string>
  useSecondChance: UseSecondChance
}

function setUp (units = 1): SetUp {
  const rolls = createInMemoryAuraRollRepository()
  const skills = createInMemoryRollSkills({ [SECOND_CHANCE_ID]: units
    , [DOUBLE_AURA_ID]: 1 }, [SECOND_CHANCE_ID])
  const scoring = createFakeScoring()
  const closed: string[] = []
  const annulled = new Set<string>()
  const closeDisputes: CloseEventDisputes = async function closeDisputes (
    eventId
  ) {
    await Promise.resolve()
    if (annulled.has(eventId)) {
      return 'event-annulled'
    }
    closed.push(eventId)
    return 'voided'
  }
  return {
    rolls
    , skills
    , scoring
    , closed
    , annulled
    , useSecondChance: createUseSecondChance({
      rolls
      , battles: createInMemoryBattles(BATTLES)
      , skills
      , events: scoring
      , closeDisputes
      , logger: createLogger('silent')
    })
  }
}

// An evaluated roll of the farmer with its event.
async function evaluatedRoll (
  { rolls, scoring }: SetUp
  , battleId = ACTIVE
): Promise<{ roll: AuraRoll, eventId: string }> {
  const roll = await rolls.insert({ battleId, farmerId: FARMER_ID
    , idempotencyKey: randomUUID(), description: 'Corrí 10 km'
    , evidence: null }, null, {})
  if (roll === null || !await rolls.leavePending(roll.id, 'EVALUATED', {})) {
    throw new Error('The roll was not evaluated')
  }
  const eventId = randomUUID()
  scoring.eventOf.set(roll.id, eventId)
  return { roll, eventId }
}

function request (
  rollId: string
  , fields: Partial<SecondChanceRequest> = {}
): SecondChanceRequest {
  return { rollId, farmerId: FARMER_ID, skillId: SECOND_CHANCE_ID
    , requestId: 'request-1', ...fields }
}

async function expectFailure (
  promise: Promise<unknown>
  , reason: SecondChanceError['reason']
): Promise<void> {
  await expect(promise).rejects.toThrow(SecondChanceError)
  await expect(promise).rejects.toMatchObject({ reason })
}

describe('useSecondChance', function useSecondChanceTests () {
  it('puts the roll back in pending, invalidates and compensates its event'
    , async function reprocesses () {
      const context = setUp()
      const { roll, eventId } = await evaluatedRoll(context)

      const result = await context.useSecondChance(request(roll.id))

      expect(result).toMatchObject({ roll: { id: roll.id, status: 'PENDING' }
        , invalidatedEventId: eventId })
      expect(context.rolls.rolls[0].roll.status).toBe('PENDING')
      expect(context.scoring.invalidated).toEqual([eventId])
      expect(context.scoring.compensated).toEqual([eventId])
      expect(context.closed).toEqual([eventId])
      expect(context.skills.units.get(SECOND_CHANCE_ID)).toBe(0)
      // The notice of a new roll again, for the evaluation worker.
      expect(context.rolls.notices).toEqual([roll.id, roll.id])
      expect(context.rolls.secondChances).toEqual([{ rollId: roll.id, eventId
        , farmerId: FARMER_ID, skill: expect.objectContaining({
          skillId: SECOND_CHANCE_ID }) as unknown }])
      expect(context.rolls.operations.at(-1))
        .toEqual({ rollId: roll.id, requestId: 'request-1' })
    })

  it('allows one Second Chance per roll', async function oncePerRoll () {
    const context = setUp(2)
    const { roll } = await evaluatedRoll(context)
    await context.useSecondChance(request(roll.id))
    // The roll got its new event.
    await context.rolls.leavePending(roll.id, 'EVALUATED', {})
    context.scoring.eventOf.set(roll.id, randomUUID())

    await expectFailure(context.useSecondChance(request(roll.id))
      , 'SECOND_CHANCE_ALREADY_USED')
    expect(context.skills.units.get(SECOND_CHANCE_ID)).toBe(1)
  })

  it('answers a repeated request while the roll is reprocessed'
    , async function repeated () {
      const context = setUp(2)
      const { roll } = await evaluatedRoll(context)
      await context.useSecondChance(request(roll.id))

      await expectFailure(context.useSecondChance(request(roll.id))
        , 'SECOND_CHANCE_ALREADY_USED')
      expect(context.skills.units.get(SECOND_CHANCE_ID)).toBe(1)
    })

  it('reports the roll of another farmer as missing'
    , async function anotherFarmer () {
      const context = setUp()
      const { roll } = await evaluatedRoll(context)

      await expectFailure(context.useSecondChance(request(roll.id
        , { farmerId: randomUUID() })), 'ROLL_NOT_FOUND')
      await expectFailure(context.useSecondChance(request(randomUUID()))
        , 'ROLL_NOT_FOUND')
    })

  it('needs a valid event', async function needsEvent () {
    const context = setUp()
    const roll = await context.rolls.insert({ battleId: ACTIVE
      , farmerId: FARMER_ID, idempotencyKey: randomUUID()
      , description: 'Corrí 10 km', evidence: null }, null, {})
    if (roll === null) {
      throw new Error('The roll was not saved')
    }

    await expectFailure(context.useSecondChance(request(roll.id))
      , 'ROLL_WITHOUT_EVENT')
  })

  it('needs the battle in progress', async function needsActiveBattle () {
    const context = setUp()
    const { roll } = await evaluatedRoll(context, FINISHED)

    await expectFailure(context.useSecondChance(request(roll.id))
      , 'BATTLE_NOT_ACTIVE')
    expect(context.scoring.invalidated).toEqual([])
  })

  // In memory nothing rolls back, so each case starts again.
  it.each([
    ['without units', 0, SECOND_CHANCE_ID]
    , ['with a Skill that is not a Second Chance', 1, DOUBLE_AURA_ID]
  ])('needs a unit of a Second Chance: %s', async function needsUnit (
    name
    , units
    , skillId
  ) {
    const context = setUp(units)
    const { roll } = await evaluatedRoll(context)

    await expectFailure(context.useSecondChance(request(roll.id
      , { skillId })), 'SKILL_NOT_AVAILABLE')
  })

  it('refuses an event a Moderator already annulled'
    , async function refusesAnnulled () {
      const context = setUp()
      const { roll, eventId } = await evaluatedRoll(context)
      context.annulled.add(eventId)

      await expectFailure(context.useSecondChance(request(roll.id))
        , 'EVENT_ALREADY_ANNULLED')
    })

  it('refuses an event already compensated'
    , async function refusesCompensated () {
      const context = setUp()
      const { roll, eventId } = await evaluatedRoll(context)
      context.scoring.compensated.push(eventId)

      await expectFailure(context.useSecondChance(request(roll.id))
        , 'EVENT_ALREADY_ANNULLED')
    })

  it('fails loudly if the event it invalidated is not there to compensate'
    , async function failsLoudly () {
      const context = setUp()
      const { roll } = await evaluatedRoll(context)
      context.scoring.compensate = async function missing () {
        return await Promise.resolve('event-not-found' as const)
      }

      const promise = context.useSecondChance(request(roll.id))
      await expect(promise).rejects.toThrow('does not exist')
      await expect(promise).rejects.not.toBeInstanceOf(SecondChanceError)
    })
})
