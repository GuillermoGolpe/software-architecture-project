import type {
  AuraRoll
  , RollContent
  , RollOutcome
  , ReviewOutcome
} from '../domain/aura-roll'

// The transaction in progress, opaque here so the application never sees the
// ORM (ADR-0002). Adapters that share it act in the same transaction
// (ADR-0001, rule 6).
export type RollTransaction = object

// Whether a farmer can roll in a battle right now (F5, F6).
export type BattleAccess =
  | 'open'
  | 'battle-not-found'
  | 'battle-not-active'
  | 'not-a-participant'

// Answered by the battles module, which declares the same shape in its
// application/ports.ts and is passed without an adapter. It gets the
// transaction, so battles can lock the battle while the roll is saved.
export interface BattleParticipation {
  check: (
    battleId: string
    , farmerId: string
    , transaction: RollTransaction
  ) => Promise<BattleAccess>
  // The battles a user takes part in, whatever their state, so a moderator
  // never moderates them (feature stage-4-moderation, D3).
  battlesOf: (userId: string) => Promise<string[]>
}

// A Skill the farmer arms in the roll (F16, ADR-0011).
export interface ArmedSkill {
  rollId: string
  farmerId: string
  skillId: string
}

// Answered by the skills module, which declares the same shape in its
// application/reservations.ts and is passed without an adapter. It gets the
// transaction, so the unit is reserved with the roll or not at all.
export interface RollSkills {
  // false when the Skill cannot be armed: it does not exist, is disabled or
  // out of its period, or the farmer has no unit of it.
  reserve: (
    skill: ArmedSkill
    , transaction: RollTransaction
  ) => Promise<boolean>
  // The Skill armed in the roll, or null.
  skillOfRoll: (
    rollId: string
    , transaction: RollTransaction
  ) => Promise<string | null>
  // Spends a unit of a Second Chance and returns the Skill as it was; null
  // when it is not a Second Chance, cannot be used now, or the farmer has
  // no unit of it (ADR-0016).
  spendSecondChance: (
    use: { farmerId: string, skillId: string }
    , transaction: RollTransaction
  ) => Promise<object | null>
}

// The valid Aura Event of a roll, which Second Chance reprocesses.
export interface RollEvent {
  id: string
}

// Answered by the scoring module, which owns the events and their
// compensations (ADR-0014). In the transaction of the Second Chance.
export interface RollEvents {
  // The event of the roll that is not invalidated, or null.
  findOfRoll: (rollId: string) => Promise<RollEvent | null>
  // false when it was already invalidated.
  invalidate: (
    eventId: string
    , transaction: RollTransaction
  ) => Promise<boolean>
  // Also gives back the Skill armed in the roll (ADR-0015).
  compensate: (
    compensation: { eventId: string, disputeId: null }
    , transaction: RollTransaction
  ) => Promise<'compensated' | 'already-compensated' | 'event-not-found'>
}

// Answered by the disputes module: event-annulled when a resolution already
// annulled the event; otherwise its pending disputes are voided (ADR-0016,
// point 6).
export type CloseEventDisputes = (
  eventId: string
  , transaction: RollTransaction
) => Promise<'voided' | 'event-annulled'>

export interface NewSecondChance {
  rollId: string
  eventId: string
  farmerId: string
  // The Skill as it was when used (F13, ADR-0011).
  skill: object
}

export interface NewAuraRoll extends RollContent {
  battleId: string
  farmerId: string
  idempotencyKey: string
}

export interface AuraRollRepository {
  runInTransaction: <T>(
    work: (transaction: RollTransaction) => Promise<T>
  ) => Promise<T>
  findByIdempotencyKey: (
    farmerId: string
    , idempotencyKey: string
    , transaction: RollTransaction
  ) => Promise<AuraRoll | null>
  // Saves the roll as pending, publishes its notice and records the
  // operation (ADR-0005). Null when another request with the same key saved
  // it first.
  insert: (
    roll: NewAuraRoll
    , requestId: string | null
    , transaction: RollTransaction
  ) => Promise<AuraRoll | null>
  findById: (id: string) => Promise<AuraRoll | null>
  // Takes the roll out of pending only if it is still pending, and tells
  // whether it did: a repeated notice changes nothing (ADR-0005, R4).
  leavePending: (
    id: string
    , outcome: RollOutcome
    , transaction: RollTransaction
  ) => Promise<boolean>
  // Oldest first, leaving out the given battles (F17).
  listInReview: (
    excludedBattleIds: string[]
    , limit: number
  ) => Promise<AuraRoll[]>
  // The same guarantee for the moderators: only the first one changes the
  // roll (ADR-0006, R4).
  leaveReview: (
    id: string
    , outcome: ReviewOutcome
    , transaction: RollTransaction
  ) => Promise<boolean>
  // Whether the roll already used its Second Chance (ADR-0016, point 3).
  // Inside the transaction of the caller when it gets one.
  hasSecondChance: (
    rollId: string
    , transaction?: RollTransaction
  ) => Promise<boolean>
  // Puts an evaluated roll back in pending, only if it is still evaluated,
  // and tells whether it did (ADR-0005, ADR-0016).
  returnToPending: (
    id: string
    , transaction: RollTransaction
  ) => Promise<boolean>
  // Saves the Second Chance, publishes the notice of the roll again and
  // records the operation. false when the roll already had one (R4).
  insertSecondChance: (
    secondChance: NewSecondChance
    , requestId: string | null
    , transaction: RollTransaction
  ) => Promise<boolean>
}

// The rolls of the history of F19, by id, all in one query (ADR-0014).
export type FindRolls = (ids: string[]) => Promise<AuraRoll[]>

// A Second Chance already used: the event it invalidated, and when.
export interface UsedSecondChance extends NewSecondChance {
  id: string
  usedAt: Date
}

// The Second Chances of the history of F19, by the event each one
// invalidated, all in one query (ADR-0014).
export type FindSecondChances = (
  eventIds: string[]
) => Promise<UsedSecondChance[]>
