import { randomUUID } from 'node:crypto'
import {
  createCompensateEvent
} from '../../../../../src/modules/scoring/application/compensate-event'
import {
  createGenerateEvent
} from '../../../../../src/modules/scoring/application/generate-event'
import type {
  AuraMomentContext
} from '../../../../../src/modules/scoring/domain/aura-moment'
import { createLogger } from '../../../../../src/platform/logger'
import {
  createInMemoryArmedSkills
  , createInMemoryEventStore
  , type InMemoryEventStore
  , recordMeasures
} from '../in-memory-adapters'

const BATTLE_ID = randomUUID()
const FARMER_ID = randomUUID()
const SCORE = `${BATTLE_ID}/${FARMER_ID}`

interface SetUp {
  store: InMemoryEventStore
  contexts: AuraMomentContext[]
  // The rolls whose Skill was given back.
  givenBack: string[]
  compensate: ReturnType<typeof createCompensateEvent>
  // Generates an event, of 1000 if epic and of 0 if not, and returns its id.
  generate: (magnitude?: string) => Promise<string>
}

function setUp (): SetUp {
  const store = createInMemoryEventStore()
  const contexts: AuraMomentContext[] = []
  const givenBack: string[] = []
  const rules = [{ id: randomUUID(), category: 'Deportiva'
    , impact: 'positive' as const, magnitude: 'epic' as const, value: 1000
    , inForce: true }]
  async function rulesOf (): Promise<typeof rules> {
    return await Promise.resolve(rules)
  }
  const generateEvent = createGenerateEvent({
    store
    , rulesOf
    , applySkill: createInMemoryArmedSkills().applySkill
    , measures: recordMeasures()
    , logger: createLogger('silent')
    , detectAuraMoments: () => []
  })
  return {
    store
    , contexts
    , givenBack
    , compensate: createCompensateEvent(store, rulesOf
      , function recordContext (context) {
        contexts.push(context)
        return []
      }
      , async function giveBackSkill (rollId) {
        givenBack.push(rollId)
        await Promise.resolve()
      })
    , generate: async function generate (magnitude = 'epic') {
      const rollId = randomUUID()
      await generateEvent({ noticeId: randomUUID(), payload: { rollId
        , battleId: BATTLE_ID, farmerId: FARMER_ID, category: 'Deportiva'
        , impact: 'positive', magnitude, evaluatedBy: 'ai'
        , evaluationId: randomUUID() } })
      const event = await store.findEventOfRoll(rollId)
      if (event === null) {
        throw new Error('The event was not generated')
      }
      return event.id
    }
  }
}

describe('compensating an Aura Event (F18)', function describeCompensate () {
  it('takes its result back from the score the Farmer has now, as the next '
    + 'change of the battle', async function compensates () {
    const { store, compensate, generate, contexts, givenBack } = setUp()
    const eventId = await generate()
    await generate()
    const disputeId = randomUUID()

    expect(await compensate({ eventId, disputeId }, {})).toBe('compensated')

    expect(store.compensations).toMatchObject([{ eventId, disputeId
      , amount: -1000, scoreBefore: 2000, scoreAfter: 1000, sequence: 3 }])
    expect(store.scores.get(SCORE)).toBe(1000)
    expect(store.farmerScores.get(FARMER_ID)).toBe(1000)
    expect(store.sequences.get(BATTLE_ID)).toBe(3)
    // Its Aura Moments are checked like those of an event: with the rules
    // of the battle and its highest score (F11).
    expect(contexts).toMatchObject([{
      change: { kind: 'compensation', eventId, amount: -1000 }
      , highestScore: 2000
      , rules: [{ value: 1000 }]
    }])
    expect(givenBack).toEqual(store.events.filter(({ id }) => id === eventId)
      .map(({ rollId }) => rollId))
  })

  it('does not change the event it compensates', async function keepsEvent () {
    const { store, compensate, generate } = setUp()
    const eventId = await generate()
    const before = structuredClone(store.events)

    await compensate({ eventId, disputeId: null }, {})

    expect(store.events).toEqual(before)
  })

  it('compensates an event once, and takes no sequence the second time (R4)'
    , async function compensatesOnce () {
      const { store, compensate, generate, givenBack } = setUp()
      const eventId = await generate()

      await compensate({ eventId, disputeId: randomUUID() }, {})
      expect(await compensate({ eventId, disputeId: null }, {}))
        .toBe('already-compensated')

      expect(store.compensations).toHaveLength(1)
      expect(givenBack).toHaveLength(1)
      expect(store.scores.get(SCORE)).toBe(0)
      expect(store.sequences.get(BATTLE_ID)).toBe(2)
    })

  it('compensates an event in 0 with 0, and still takes its sequence'
    , async function compensatesZero () {
      const { store, compensate, generate } = setUp()
      const eventId = await generate('minor')

      await compensate({ eventId, disputeId: null }, {})

      expect(store.compensations).toMatchObject([{ eventId, sequence: 2 }])
      expect(store.compensations[0].amount).toEqual(0)
      expect(store.scores.get(SCORE)).toBe(0)
    })

  it('reports an event that does not exist', async function missing () {
    const { compensate } = setUp()

    expect(await compensate({ eventId: randomUUID(), disputeId: null }, {}))
      .toBe('event-not-found')
  })
})
