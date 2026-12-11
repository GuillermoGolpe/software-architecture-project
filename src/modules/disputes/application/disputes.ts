import type { Logger } from '../../../platform/logger'
import type {
  Decision
  , Dispute
  , DisputeContent
  , Resolution
} from '../domain/dispute'
import type {
  BattlesOf
  , CompensateEvent
  , DisputedEvent
  , DisputeStore
  , DisputeTransaction
  , LockEvent
} from './ports'

// The letter does not ask to page the list, as with the rolls in review.
export const MAX_LISTED_DISPUTES = 100

export type DisputeFailure =
  | 'EVENT_NOT_FOUND'
  | 'EVENT_INVALIDATED'
  | 'NOT_A_PARTICIPANT'
  | 'EVENT_ALREADY_DISPUTED'
  | 'EVENT_ALREADY_ANNULLED'
  | 'DISPUTE_NOT_FOUND'
  | 'MODERATOR_IN_BATTLE'
  | 'DISPUTE_ALREADY_RESOLVED'

export class DisputeError extends Error {
  readonly reason: DisputeFailure

  constructor (reason: DisputeFailure) {
    super(`Dispute failed: ${reason}`)
    this.name = 'DisputeError'
    this.reason = reason
  }
}

export interface DisputeRequest extends DisputeContent {
  farmerId: string
  requestId: string | null
}

export interface ResolutionRequest {
  disputeId: string
  moderatorId: string
  decision: Decision
  requestId: string | null
}

export interface Disputes {
  dispute: (request: DisputeRequest) => Promise<Dispute>
  listPending: (moderatorId: string) => Promise<Dispute[]>
  resolve: (request: ResolutionRequest) => Promise<Resolution>
}

export interface DisputesOptions {
  store: DisputeStore
  lockEvent: LockEvent
  compensate: CompensateEvent
  battlesOf: BattlesOf
  logger: Logger
}

// A participant disputes an Aura Event and a Moderator confirms or annuls it
// (F18, ADR-0015).
export function createDisputes (options: DisputesOptions): Disputes {
  const { store, lockEvent, compensate, battlesOf, logger } = options

  // The event is locked before its disputes, so a Second Chance that
  // invalidates it at the same time goes first or after, and this sees it
  // (ADR-0016, point 7).
  async function lockValidEvent (
    eventId: string
    , transaction: DisputeTransaction
  ): Promise<DisputedEvent> {
    const event = await lockEvent(eventId, transaction)
    if (event === null) {
      throw new DisputeError('EVENT_NOT_FOUND')
    }
    if (event.invalidatedAt !== null) {
      throw new DisputeError('EVENT_INVALIDATED')
    }
    return event
  }

  // The event is compensated once, with its Skill, whichever dispute or
  // Second Chance came first (ADR-0015, points 2 and 6).
  async function annul (
    resolution: Resolution
    , eventId: string
    , transaction: DisputeTransaction
  ): Promise<void> {
    const outcome = await compensate({ eventId
      , disputeId: resolution.disputeId }, transaction)
    if (outcome === 'event-not-found') {
      throw new Error(`The disputed event ${eventId} does not exist`)
    }
  }

  return {
    // Any participant of the battle, whatever its state, once per event,
    // until the event is annulled (ADR-0015, points 3 and 4).
    dispute: async function dispute (request) {
      // Read before the transaction, so it never holds two connections.
      const battles = await battlesOf(request.farmerId)
      const created = await store.runInTransaction(async function save (
        transaction
      ) {
        const event = await lockValidEvent(request.eventId, transaction)
        if (!battles.includes(event.battleId)) {
          throw new DisputeError('NOT_A_PARTICIPANT')
        }
        const { annulled } = await store.lockEventDisputes(request.eventId
          , transaction)
        if (annulled) {
          throw new DisputeError('EVENT_ALREADY_ANNULLED')
        }
        const saved = await store.insertDispute({ ...request
          , battleId: event.battleId }, transaction)
        if (saved === null) {
          throw new DisputeError('EVENT_ALREADY_DISPUTED')
        }
        return saved
      })
      logger.info({ disputeId: created.id, eventId: created.eventId
        , battleId: created.battleId, farmerId: created.farmerId }
      , 'Aura Event disputed')
      return created
    }
    , listPending: async function listPending (moderatorId) {
      return await store.listPending(await battlesOf(moderatorId)
        , MAX_LISTED_DISPUTES)
    }
    // The resolution, the compensation, the Skill and the operations are
    // saved together or not at all. A second moderator changes nothing
    // (ADR-0015, points 5 and 6, R4).
    , resolve: async function resolve (request) {
      const disputed = await store.findDispute(request.disputeId)
      if (disputed === null) {
        throw new DisputeError('DISPUTE_NOT_FOUND')
      }
      if ((await battlesOf(request.moderatorId))
        .includes(disputed.battleId)) {
        throw new DisputeError('MODERATOR_IN_BATTLE')
      }
      const resolution = await store.runInTransaction(async function save (
        transaction
      ) {
        await store.lockEventDisputes(disputed.eventId, transaction)
        const saved = await store.insertResolution(request, transaction)
        if (saved === null) {
          throw new DisputeError('DISPUTE_ALREADY_RESOLVED')
        }
        if (saved.decision === 'ANNULLED') {
          await annul(saved, disputed.eventId, transaction)
          await store.annulPending(disputed.eventId, request, transaction)
        }
        return saved
      })
      logger.info({ disputeId: disputed.id, eventId: disputed.eventId
        , battleId: disputed.battleId, decision: resolution.decision }
      , 'Dispute resolved')
      return resolution
    }
  }
}

export type DisputesClosing = 'voided' | 'event-annulled'

// What a Second Chance does with the disputes of the event it invalidates,
// in its transaction (ADR-0016, points 5 and 6): event-annulled when a
// resolution already annulled the event, which then cannot be reprocessed;
// otherwise the pending ones are voided. The locks come first, so a
// resolution in progress ends before this reads.
export type CloseDisputes = (
  eventId: string
  , transaction: DisputeTransaction
) => Promise<DisputesClosing>

export function createCloseDisputes (store: DisputeStore): CloseDisputes {
  return async function closeDisputes (eventId, transaction) {
    const { annulled } = await store.lockEventDisputes(eventId, transaction)
    if (annulled) {
      return 'event-annulled'
    }
    await store.voidPending(eventId, transaction)
    return 'voided'
  }
}
