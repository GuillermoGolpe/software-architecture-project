import type {
  Decision
  , Dispute
  , DisputeOfEvent
  , Resolution
} from '../domain/dispute'

// The transaction in progress, opaque here so the application never sees the
// ORM (ADR-0002).
export type DisputeTransaction = object

export interface NewDispute {
  eventId: string
  battleId: string
  farmerId: string
  reason: string
  requestId: string | null
}

export interface NewResolution {
  disputeId: string
  moderatorId: string
  decision: Decision
  requestId: string | null
}

export interface DisputeStore {
  runInTransaction: <T>(
    work: (transaction: DisputeTransaction) => Promise<T>
  ) => Promise<T>
  // Saves it with its operation; null when the Farmer already disputed the
  // event (ADR-0015, point 4).
  insertDispute: (
    dispute: NewDispute
    , transaction: DisputeTransaction
  ) => Promise<Dispute | null>
  findDispute: (disputeId: string) => Promise<Dispute | null>
  // The oldest first, without the battles given.
  listPending: (
    excludedBattleIds: string[]
    , limit: number
  ) => Promise<Dispute[]>
  // Locks the disputes of the event until the transaction ends, so the
  // actions on it go one at a time (ADR-0015, point 6), and tells whether a
  // resolution already annulled it.
  lockEventDisputes: (
    eventId: string
    , transaction: DisputeTransaction
  ) => Promise<{ annulled: boolean }>
  // Saves it with its operation; null when the dispute was already resolved
  // (R4).
  insertResolution: (
    resolution: NewResolution
    , transaction: DisputeTransaction
  ) => Promise<Resolution | null>
  // Annuls the disputes of the event still pending, each with its operation.
  annulPending: (
    eventId: string
    , resolution: Omit<NewResolution, 'disputeId' | 'decision'>
    , transaction: DisputeTransaction
  ) => Promise<void>
  // Closes the disputes of the event still pending as voided, without a
  // moderator: a Second Chance invalidated the event (ADR-0016, point 6).
  voidPending: (
    eventId: string
    , transaction: DisputeTransaction
  ) => Promise<void>
}

// What disputes needs of an Aura Event, from scoring (ADR-0015).
export interface DisputedEvent {
  battleId: string
  invalidatedAt: Date | null
}

// Reads the event and keeps a Second Chance from invalidating it until the
// transaction ends (ADR-0016, point 7).
export type LockEvent = (
  eventId: string
  , transaction: DisputeTransaction
) => Promise<DisputedEvent | null>

// The compensation of scoring, in the transaction of the resolution. It also
// gives the Skill back (ADR-0014, ADR-0015).
export type CompensateEvent = (
  compensation: { eventId: string, disputeId: string }
  , transaction: DisputeTransaction
) => Promise<'compensated' | 'already-compensated' | 'event-not-found'>

// The battles a user takes part in, from battles (ADR-0008).
export type BattlesOf = (userId: string) => Promise<string[]>

// The disputes of the history of F19, by event, all in one query (ADR-0014).
export type FindDisputesOfEvents = (
  eventIds: string[]
) => Promise<DisputeOfEvent[]>
