import type { Combination } from '../../rules/index'
import type { AuraEvent } from './aura-event'

// Every correction that moves a score is a compensation: the annulment of a
// dispute and, in Second Chance, taking back the invalidated event (F18, F16,
// ADR-0014).
export const SCORE_CHANGE_KINDS = ['event', 'compensation'] as const

export type ScoreChangeKind = typeof SCORE_CHANGE_KINDS[number]

// What moved the score of a Farmer in a battle, as the queries and the Aura
// Moments see it (F11, F12, F19).
export interface ScoreChange {
  kind: ScoreChangeKind
  // The event, or the compensation.
  id: string
  // The event itself, or the one it compensates.
  eventId: string
  battleId: string
  farmerId: string
  // Its place among the changes of the battle: one order for all of them.
  sequence: number
  amount: number
  scoreBefore: number
  scoreAfter: number
  createdAt: Date
}

// The compensating entry of F18: it never changes the event it compensates.
export interface CompensatingEntry {
  id: string
  eventId: string
  // null in Second Chance, which no dispute starts.
  disputeId: string | null
  battleId: string
  farmerId: string
  amount: number
  scoreBefore: number
  scoreAfter: number
  sequence: number
  createdAt: Date
}

export type NewCompensatingEntry = Omit<CompensatingEntry, 'id' | 'createdAt'>

// Takes back the whole result of the event, Skill included, from the score
// the Farmer has now: other changes may have come after the event (F18).
export function compensationOf (
  event: AuraEvent
  , disputeId: string | null
  , scoreBefore: number
  , sequence: number
): NewCompensatingEntry {
  // 0 - x, not -x: an event in 0 is compensated with 0, not -0.
  const amount = 0 - event.result
  return {
    eventId: event.id
    , disputeId
    , battleId: event.battleId
    , farmerId: event.farmerId
    , amount
    , scoreBefore
    , scoreAfter: scoreBefore + amount
    , sequence
  }
}

// A change of a battle as its query shows it (F12): with the classification
// of its event and the name of its Skill, null if none. A compensation
// shows those of the event it compensates.
export interface BattleChange extends ScoreChange, Combination {
  skillName: string | null
}

// A change of a Farmer with the event that explains it (F19).
export interface FarmerChange {
  change: ScoreChange
  event: AuraEvent
}

export function changeOfEvent (event: AuraEvent): ScoreChange {
  return {
    kind: 'event'
    , id: event.id
    , eventId: event.id
    , battleId: event.battleId
    , farmerId: event.farmerId
    , sequence: event.sequence
    , amount: event.result
    , scoreBefore: event.scoreBefore
    , scoreAfter: event.scoreAfter
    , createdAt: event.createdAt
  }
}

export function changeOfCompensation (entry: CompensatingEntry): ScoreChange {
  return {
    kind: 'compensation'
    , id: entry.id
    , eventId: entry.eventId
    , battleId: entry.battleId
    , farmerId: entry.farmerId
    , sequence: entry.sequence
    , amount: entry.amount
    , scoreBefore: entry.scoreBefore
    , scoreAfter: entry.scoreAfter
    , createdAt: entry.createdAt
  }
}
