import type { ScoringRule } from '../../rules/index'
import type { BattleScore } from './aura-event'
import type { ScoreChange, ScoreChangeKind } from './score-change'

// The six Aura Moments of F11.
export const AURA_MOMENT_KINDS = [
  'leader_change'
  , 'tie'
  , 'comeback'
  , 'positive_streak'
  , 'extraordinary_loss'
  , 'record'
] as const

export type AuraMomentKind = typeof AURA_MOMENT_KINDS[number]

// Kept as history, in the transaction of the change that triggered it
// (ADR-0014).
export interface AuraMoment {
  id: string
  kind: AuraMomentKind
  battleId: string
  farmerId: string
  changeKind: ScoreChangeKind
  changeId: string
  // The sequence of the change that triggered it.
  sequence: number
  // What explains it, as each kind needs: who was the leader, by how much.
  detail: Record<string, unknown>
  createdAt: Date
}

export type NewAuraMoment = Omit<AuraMoment, 'id' | 'createdAt'>

// What a saved change is checked against: lockBattle loads it, for events
// and compensations alike (features/stage-6-aura-moments.md, Acuerdo).
export interface AuraMomentContext {
  // Only the Farmers with an earlier change in the battle, highest first:
  // whoever has not rolled does not count yet.
  standingsBefore: BattleScore[]
  change: ScoreChange
  rules: ScoringRule[]
  // The valid positive events of the Farmer in a row before this change,
  // oldest first. Compensations and corrected events are skipped.
  streakBefore: string[]
  // The highest score reached in the battle before this change, 0 if none.
  highestScore: number
}

export type DetectAuraMoments = (
  context: AuraMomentContext
) => NewAuraMoment[]

// One streak is one moment: it is triggered when the third valid positive
// event in a row arrives, and not again while the streak goes on. Keeping
// each streak to three events makes every change cost the same however long
// the streak is (R1, R2): the k6 peak showed that a moment for every event
// of a long streak grows with its square (features/stage-6-aura-moments.md).
export const STREAK_LENGTH = 3

// A valid event of the Farmer in the battle, as the streak reads it: the
// corrected ones never reach it (ADR-0014).
export interface StreakEvent {
  id: string
  result: number
}

// The positive events in a row before a change, from the last valid ones
// newest first: the first that does not add ends it. Oldest first, as the
// moment keeps it.
export function currentStreak (events: StreakEvent[]): string[] {
  const streak: string[] = []
  for (const event of events) {
    if (event.result <= 0) {
      break
    }
    streak.unshift(event.id)
  }
  return streak
}

function momentOf (
  kind: AuraMomentKind
  , farmerId: string
  , change: ScoreChange
  , detail: Record<string, unknown>
): NewAuraMoment {
  return {
    kind
    , battleId: change.battleId
    , farmerId
    , changeKind: change.kind
    , changeId: change.id
    , sequence: change.sequence
    , detail
  }
}

function standingsAfter (
  standingsBefore: BattleScore[]
  , change: ScoreChange
): BattleScore[] {
  const others = standingsBefore.filter(
    ({ farmerId }) => farmerId !== change.farmerId)
  return [...others, { farmerId: change.farmerId, score: change.scoreAfter }]
}

function topScoreOf (standings: BattleScore[]): number {
  return Math.max(...standings.map(({ score }) => score))
}

function leadersOf (standings: BattleScore[]): string[] {
  const top = topScoreOf(standings)
  return standings.filter(({ score }) => score === top)
    .map(({ farmerId }) => farmerId)
}

// A new tie in the lead: it was not shared, or someone joined it. When one
// of three tied leaders leaves, the other two were already tied.
function isNewTie (before: string[], after: string[]): boolean {
  return after.length > 1 && (before.length === 1
    || after.some((farmerId) => !before.includes(farmerId)))
}

// The tie is of the Farmer of the change when it reaches the lead; when the
// leader falls and leaves others tied, it is of each of them.
function tiesOf (
  after: string[]
  , score: number
  , change: ScoreChange
): NewAuraMoment[] {
  const tied = after.includes(change.farmerId) ? [change.farmerId] : after
  return tied.map((farmerId) => momentOf('tie', farmerId, change, {
    tiedWith: after.filter((other) => other !== farmerId)
    , score
  }))
}

// Someone becomes the only leader, or a new tie appears in the lead. The lead
// can move because the leader lost Aura, so the moment is of whoever ends up
// leading, not always of the Farmer of the change.
function detectLead (
  { standingsBefore, change }: AuraMomentContext
): NewAuraMoment[] {
  const before = leadersOf(standingsBefore)
  const standings = standingsAfter(standingsBefore, change)
  const after = leadersOf(standings)
  if (after.length === 1) {
    const wasOnlyLeader = before.length === 1 && before[0] === after[0]
    return wasOnlyLeader
      ? []
      : [momentOf('leader_change', after[0], change
        , { previousLeaders: before })]
  }
  return change.amount !== 0 && isNewTie(before, after)
    ? tiesOf(after, topScoreOf(standings), change)
    : []
}

function detectComeback (
  { change }: AuraMomentContext
): NewAuraMoment[] {
  return change.scoreBefore < 0 && change.scoreAfter > 0
    ? [momentOf('comeback', change.farmerId, change, {
      scoreBefore: change.scoreBefore
      , scoreAfter: change.scoreAfter
    })]
    : []
}

// As much as the most negative rule of the battle, or more. A battle with no
// negative rule never has one.
function detectExtraordinaryLoss (
  { change, rules }: AuraMomentContext
): NewAuraMoment[] {
  const lowest = Math.min(0, ...rules.map(({ value }) => value))
  return lowest < 0 && change.amount <= lowest
    ? [momentOf('extraordinary_loss', change.farmerId, change
      , { amount: change.amount })]
    : []
}

// Equal to or higher than the highest score of the battle. A change of 0
// does not move the score, so it does not equal the record.
function detectRecord (
  { change, highestScore }: AuraMomentContext
): NewAuraMoment[] {
  return change.amount !== 0 && change.scoreAfter > 0
    && change.scoreAfter >= highestScore
    ? [momentOf('record', change.farmerId, change, {
      previousRecord: highestScore
      , record: change.scoreAfter
    })]
    : []
}

// Only events count: a compensation neither extends nor breaks a streak.
function detectStreak (
  { change, streakBefore }: AuraMomentContext
): NewAuraMoment[] {
  if (change.kind !== 'event' || change.amount <= 0) {
    return []
  }
  // Only the event that makes it three: a longer streak was already shown.
  return streakBefore.length === STREAK_LENGTH - 1
    ? [momentOf('positive_streak', change.farmerId, change
      , { eventIds: [...streakBefore, change.eventId] })]
    : []
}

// Every Aura Moment of a saved change (F11): the five that read the table
// come from any change, event or compensation; the streak only from events.
// Called only for a change that was saved, never for a repeated notice (R4).
export const detectAuraMoments: DetectAuraMoments =
  function detectAuraMoments (context) {
    return [
      ...detectLead(context)
      , ...detectComeback(context)
      , ...detectExtraordinaryLoss(context)
      , ...detectRecord(context)
      , ...detectStreak(context)
    ]
  }
