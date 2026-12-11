import { randomUUID } from 'node:crypto'
import {
  createCloseDisputes
  , createDisputes
  , type Disputes
} from '../../../../../src/modules/disputes/application/disputes'
import { createLogger } from '../../../../../src/platform/logger'
import {
  createEvent
  , createInMemoryDisputeStore
  , type EventFixture
  , type InMemoryDisputeStore
} from '../in-memory-adapters'

const FARMER_ID = randomUUID()
const RIVAL_ID = randomUUID()
const MODERATOR_ID = randomUUID()

interface SetUp {
  disputes: Disputes
  store: InMemoryDisputeStore
  event: EventFixture
  compensated: Array<{ eventId: string, disputeId: string }>
}

function setUp (event = createEvent()): SetUp {
  const store = createInMemoryDisputeStore()
  const compensated: SetUp['compensated'] = []
  const battles = new Map<string, string[]>([[FARMER_ID, [event.battleId]]
    , [RIVAL_ID, [event.battleId]], [MODERATOR_ID, []]])
  const disputes = createDisputes({
    store
    , lockEvent: async function lockEvent (eventId) {
      return await Promise.resolve(eventId === event.id ? event : null)
    }
    , compensate: async function compensate (compensation) {
      if (compensated.some(({ eventId }) => eventId === compensation.eventId)) {
        return 'already-compensated'
      }
      compensated.push(compensation)
      return await Promise.resolve('compensated')
    }
    , battlesOf: async function battlesOf (userId) {
      return await Promise.resolve(battles.get(userId) ?? [])
    }
    , logger: createLogger('silent')
  })
  return { disputes, store, event, compensated }
}

async function disputeAs (
  { disputes, event }: SetUp
  , farmerId: string
): Promise<string> {
  const { id } = await disputes.dispute({ eventId: event.id, farmerId
    , reason: 'No pasó', requestId: null })
  return id
}

function resolution (
  disputeId: string
  , decision: 'CONFIRMED' | 'ANNULLED'
  , moderatorId = MODERATOR_ID
): Parameters<Disputes['resolve']>[0] {
  return { disputeId, moderatorId, decision, requestId: null }
}

describe('disputing an Aura Event (F18)', function describeDispute () {
  it('lets any participant of the battle dispute it once, with a reason'
    , async function disputes () {
      const context = setUp()

      await disputeAs(context, FARMER_ID)
      await disputeAs(context, RIVAL_ID)

      expect(context.store.disputes).toMatchObject([
        { eventId: context.event.id, farmerId: FARMER_ID, reason: 'No pasó'
          , battleId: context.event.battleId }
        , { farmerId: RIVAL_ID }])
      await expect(disputeAs(context, FARMER_ID)).rejects
        .toMatchObject({ reason: 'EVENT_ALREADY_DISPUTED' })
    })

  it('rejects someone who does not take part in the battle'
    , async function notParticipant () {
      await expect(disputeAs(setUp(), MODERATOR_ID)).rejects
        .toMatchObject({ reason: 'NOT_A_PARTICIPANT' })
    })

  it('rejects an event that does not exist or that a Second Chance '
    + 'replaced', async function invalidEvents () {
    const missing = setUp()
    await expect(missing.disputes.dispute({ eventId: randomUUID()
      , farmerId: FARMER_ID, reason: 'No pasó', requestId: null }))
      .rejects.toMatchObject({ reason: 'EVENT_NOT_FOUND' })

    await expect(disputeAs(setUp(createEvent({ invalidatedAt: new Date() }))
      , FARMER_ID)).rejects.toMatchObject({ reason: 'EVENT_INVALIDATED' })
  })
})

describe('resolving a dispute (F18)', function describeResolve () {
  it('lists the pending ones, without those of the battles of the '
    + 'moderator', async function lists () {
    const context = setUp()
    const confirmed = await disputeAs(context, FARMER_ID)
    const pending = await disputeAs(context, RIVAL_ID)
    await context.disputes.resolve(resolution(confirmed, 'CONFIRMED'))

    expect((await context.disputes.listPending(MODERATOR_ID))
      .map(({ id }) => id)).toEqual([pending])
    expect(await context.disputes.listPending(FARMER_ID)).toEqual([])
  })

  it('confirms without touching the score or the Skill'
    , async function confirms () {
      const context = setUp()
      const disputeId = await disputeAs(context, RIVAL_ID)

      expect(await context.disputes.resolve(resolution(disputeId, 'CONFIRMED')))
        .toMatchObject({ disputeId, moderatorId: MODERATOR_ID
          , decision: 'CONFIRMED' })
      expect(context.compensated).toEqual([])
    })

  it('annuls: compensates the event with the dispute and closes the other '
    + 'pending disputes', async function annuls () {
    const context = setUp()
    const disputeId = await disputeAs(context, RIVAL_ID)
    const other = await disputeAs(context, FARMER_ID)

    await context.disputes.resolve(resolution(disputeId, 'ANNULLED'))

    expect(context.compensated).toEqual([{ eventId: context.event.id
      , disputeId }])
    expect(context.store.resolutions).toMatchObject([
      { disputeId, decision: 'ANNULLED' }
      , { disputeId: other, decision: 'ANNULLED' }])
  })

  it('admits no more disputes once the event is annulled'
    , async function annulledEvent () {
      const context = setUp()
      const disputeId = await disputeAs(context, RIVAL_ID)
      await context.disputes.resolve(resolution(disputeId, 'ANNULLED'))

      await expect(disputeAs(context, FARMER_ID)).rejects
        .toMatchObject({ reason: 'EVENT_ALREADY_ANNULLED' })
    })

  it('resolves a dispute once (R4)', async function once () {
    const context = setUp()
    const disputeId = await disputeAs(context, RIVAL_ID)
    await context.disputes.resolve(resolution(disputeId, 'ANNULLED'))

    await expect(context.disputes.resolve(resolution(disputeId, 'CONFIRMED')))
      .rejects.toMatchObject({ reason: 'DISPUTE_ALREADY_RESOLVED' })
    expect(context.compensated).toHaveLength(1)
  })

  it('rejects a dispute that does not exist and a moderator of the battle'
    , async function rejects () {
      const context = setUp()
      const disputeId = await disputeAs(context, RIVAL_ID)

      await expect(context.disputes.resolve(resolution(randomUUID()
        , 'CONFIRMED'))).rejects.toMatchObject({ reason: 'DISPUTE_NOT_FOUND' })
      await expect(context.disputes.resolve(resolution(disputeId, 'CONFIRMED'
        , FARMER_ID))).rejects.toMatchObject({ reason: 'MODERATOR_IN_BATTLE' })
    })

  describe('closing for a Second Chance', function describeClosing () {
    it('voids the pending disputes, without a moderator, and keeps the '
      + 'resolved ones', async function voids () {
      const context = setUp()
      const confirmed = await disputeAs(context, RIVAL_ID)
      await context.disputes.resolve(resolution(confirmed, 'CONFIRMED'))
      const pending = await disputeAs(context, FARMER_ID)

      const closing = await createCloseDisputes(context.store)(
        context.event.id, {})

      expect(closing).toBe('voided')
      expect(context.store.voided).toEqual([pending])
      expect(await context.disputes.listPending(MODERATOR_ID)).toEqual([])
    })

    it('tells when a resolution already annulled the event'
      , async function annulled () {
        const context = setUp()
        const disputeId = await disputeAs(context, RIVAL_ID)
        await context.disputes.resolve(resolution(disputeId, 'ANNULLED'))

        expect(await createCloseDisputes(context.store)(context.event.id, {}))
          .toBe('event-annulled')
      })
  })
})
