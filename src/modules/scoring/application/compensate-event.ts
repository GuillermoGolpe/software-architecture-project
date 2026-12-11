import type { DetectAuraMoments } from '../domain/aura-moment'
import {
  changeOfCompensation
  , compensationOf
} from '../domain/score-change'
import { applyChange, lockBattle } from './battle-change'
import type {
  EventStore
  , GiveBackSkill
  , RulesOfBattle
  , ScoringTransaction
} from './ports'

export interface Compensation {
  eventId: string
  // null in Second Chance, which no dispute starts.
  disputeId: string | null
}

export type CompensationOutcome =
  | 'compensated'
  | 'already-compensated'
  | 'event-not-found'

// Runs in the transaction of the caller, so the dispute that annuls the
// event and its compensation are saved together or not at all (F18, feature
// stage-8-compensations). The caller logs it after the commit, as
// generate-event does, so a rolled back transaction is not logged.
export type CompensateEvent = (
  compensation: Compensation
  , transaction: ScoringTransaction
) => Promise<CompensationOutcome>

// Corrects an event without changing it: a new score change takes its result
// back (F18, R5, ADR-0014), and its Skill goes back to the Farmer, since
// its effect is gone (ADR-0015). The event is read before the locks, since
// it never changes.
export function createCompensateEvent (
  store: EventStore
  , rulesOf: RulesOfBattle
  , detectAuraMoments: DetectAuraMoments
  , giveBackSkill: GiveBackSkill
): CompensateEvent {
  return async function compensateEvent (
    { eventId, disputeId }
    , transaction
  ) {
    const event = await store.findEvent(eventId, transaction)
    if (event === null) {
      return 'event-not-found'
    }
    const locked = await lockBattle(store, rulesOf, event.battleId
      , event.farmerId, transaction)
    const { lastSequence, scoreBefore } = locked
    const entry = await store.insertCompensation(compensationOf(event
      , disputeId, scoreBefore, lastSequence + 1), transaction)
    // An event already compensated takes no sequence, so the order has no
    // gaps (R4).
    if (entry === null) {
      return 'already-compensated'
    }
    await giveBackSkill(event.rollId, transaction)
    await applyChange(store, detectAuraMoments, changeOfCompensation(entry)
      , locked, transaction)
    return 'compensated'
  }
}
