import type { ScoringRule } from '../../rules/index'
import type { BattleScore } from '../domain/aura-event'
import {
  currentStreak
  , type DetectAuraMoments
  , STREAK_LENGTH
} from '../domain/aura-moment'
import type { ScoreChange } from '../domain/score-change'
import type { EventStore, RulesOfBattle, ScoringTransaction } from './ports'

// What an event or a compensation needs before it is saved, and what its
// Aura Moments are checked against (F11).
export interface LockedBattle {
  lastSequence: number
  // The score of the Farmer in the battle.
  scoreBefore: number
  // Only the Farmers with an earlier change, highest first.
  standingsBefore: BattleScore[]
  // The rules of the battle, read once for the event and its moments.
  rules: ScoringRule[]
  // The valid positive events of the Farmer in a row, oldest first.
  streakBefore: string[]
  // The highest score reached in the battle, 0 if none.
  highestScore: number
}

// The battle first, then the score of the Farmer: every change of a battle
// starts here, so two transactions never wait for each other in a circle and
// the changes are saved one at a time and in order (ADR-0014, point 3). The
// table is read before the score of the Farmer, which creates its row in 0:
// read after, a first change would find the Farmer already in it. The row of
// the battle is locked by then, so no other change moves it meanwhile.
export async function lockBattle (
  store: EventStore
  , rulesOf: RulesOfBattle
  , battleId: string
  , farmerId: string
  , transaction: ScoringTransaction
): Promise<LockedBattle> {
  const lastSequence = await store.lockBattleSequence(battleId, transaction)
  const standingsBefore = await store.standings(battleId, transaction)
  const scoreBefore = await store.lockBattleScore(battleId, farmerId
    , transaction)
  const rules = await rulesOf(battleId, transaction)
  const streakBefore = currentStreak(await store.streakEvents(battleId
    , farmerId, STREAK_LENGTH, transaction))
  const highestScore = await store.highestScore(battleId, transaction)
  return { lastSequence, scoreBefore, standingsBefore, rules, streakBefore
    , highestScore }
}

// Only for a change that was saved: takes its sequence, moves the score of
// the battle (the global by its trigger) and keeps its Aura Moments (F10,
// F11, ADR-0013).
export async function applyChange (
  store: EventStore
  , detectAuraMoments: DetectAuraMoments
  , change: ScoreChange
  , locked: LockedBattle
  , transaction: ScoringTransaction
): Promise<void> {
  await store.setBattleSequence(change.battleId, change.sequence, transaction)
  await store.setBattleScore(change.battleId, change.farmerId
    , change.scoreAfter, transaction)
  const { standingsBefore, rules, streakBefore, highestScore } = locked
  await store.insertAuraMoments(detectAuraMoments({ standingsBefore, change
    , rules, streakBefore, highestScore }), transaction)
}
