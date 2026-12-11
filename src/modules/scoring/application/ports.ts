import type { Combination, ScoringRule } from '../../rules/index'
import type {
  AppliedSkill
  , AuraEvent
  , BattleScore
  , FarmerScore
  , NewAuraEvent
} from '../domain/aura-event'
import type {
  AuraMoment
  , NewAuraMoment
  , StreakEvent
} from '../domain/aura-moment'
import type {
  BattleChange
  , CompensatingEntry
  , FarmerChange
  , NewCompensatingEntry
} from '../domain/score-change'

// The transaction in progress, opaque here so the application never sees the
// ORM (ADR-0002).
export type ScoringTransaction = object

export interface EventStore {
  runInTransaction: <T>(
    work: (transaction: ScoringTransaction) => Promise<T>
  ) => Promise<T>
  // Creates the row of the battle if missing, locks it and returns the last
  // sequence of its score changes. Every change of a battle starts here, so
  // they are saved one at a time and in order (ADR-0014).
  lockBattleSequence: (
    battleId: string
    , transaction: ScoringTransaction
  ) => Promise<number>
  setBattleSequence: (
    battleId: string
    , sequence: number
    , transaction: ScoringTransaction
  ) => Promise<void>
  // Creates the score of the Farmer in the battle if missing, locks it and
  // returns it, so two events of the same Farmer and battle do not read the
  // same score before (ADR-0013).
  lockBattleScore: (
    battleId: string
    , farmerId: string
    , transaction: ScoringTransaction
  ) => Promise<number>
  // The scores of the battle, highest first, inside the transaction.
  standings: (
    battleId: string
    , transaction: ScoringTransaction
  ) => Promise<BattleScore[]>
  // The last valid events of the Farmer in the battle, the newest first and
  // at most limit, without the corrected ones: what its streak is read
  // from (F11).
  streakEvents: (
    battleId: string
    , farmerId: string
    , limit: number
    , transaction: ScoringTransaction
  ) => Promise<StreakEvent[]>
  // The highest score reached in the battle, 0 if none (F11).
  highestScore: (
    battleId: string
    , transaction: ScoringTransaction
  ) => Promise<number>
  // null when its origin already has an event: a repeated notice (R4).
  insertEvent: (
    event: NewAuraEvent
    , transaction: ScoringTransaction
  ) => Promise<AuraEvent | null>
  // The trigger of the table passes the change to the global score.
  setBattleScore: (
    battleId: string
    , farmerId: string
    , score: number
    , transaction: ScoringTransaction
  ) => Promise<void>
  insertAuraMoments: (
    moments: NewAuraMoment[]
    , transaction: ScoringTransaction
  ) => Promise<void>
  // The seconds since the notice was published, or null when it was
  // already closed: a repeated notice (R4, R7).
  closeNotice: (
    noticeId: string
    , transaction: ScoringTransaction
  ) => Promise<number | null>
  findEvent: (
    eventId: string
    , transaction: ScoringTransaction
  ) => Promise<AuraEvent | null>
  // Reads the event and keeps it from being invalidated until the
  // transaction ends, so a dispute and a Second Chance on the same event go
  // one at a time (ADR-0016, point 7).
  lockEvent: (
    eventId: string
    , transaction: ScoringTransaction
  ) => Promise<AuraEvent | null>
  // null when the event already has its compensation: one per event (R4).
  insertCompensation: (
    entry: NewCompensatingEntry
    , transaction: ScoringTransaction
  ) => Promise<CompensatingEntry | null>
  // Sets invalidated_at, the only change the history allows (ADR-0013);
  // false when it was already set or the event does not exist.
  invalidateEvent: (
    eventId: string
    , transaction: ScoringTransaction
  ) => Promise<boolean>
  findEventOfRoll: (rollId: string) => Promise<AuraEvent | null>
}

// What other modules read of the scores: the contract of ADR-0014, which
// battles (F12) and farmers (F19, global ranking) receive from src/index.ts.
export interface ScoringReads {
  // Highest first. A battle without changes has none.
  battleScores: (battleId: string) => Promise<BattleScore[]>
  // Highest first.
  globalRanking: () => Promise<FarmerScore[]>
  // The last changes of the battle, the newest first, the corrected events
  // too: each compensation says which event it corrects.
  latestChanges: (
    battleId: string
    , limit: number
  ) => Promise<BattleChange[]>
  // In the order of the changes that triggered them, without the streaks
  // with a corrected event: they were errors. They stay saved as history
  // (R5), but no read returns them (F11, F12).
  auraMomentsOf: (battleId: string) => Promise<AuraMoment[]>
  // The changes of the Farmer in every battle, the newest first, each with
  // its event (F19). With before, the ones older than that change of the
  // Farmer, so the whole history is read a page at a time; none when it is
  // not one of its changes.
  changesOfFarmer: (
    farmerId: string
    , limit: number
    , before: string | null
  ) => Promise<FarmerChange[]>
}

// The rules version of a battle, from rules (ADR-0010).
export type RulesOfBattle = (
  battleId: string
  , transaction: ScoringTransaction
) => Promise<ScoringRule[]>

// A classified roll with the base value its rules gave.
export interface SkillUse extends Combination {
  rollId: string
  baseValue: number
}

// The value of the event and the Skill that produced it, if one applied.
export interface SkillOutcome {
  result: number
  appliedSkill: AppliedSkill | null
}

// The Skill armed in the roll, from skills (F16, ADR-0011): consumed or
// released in the transaction of the event, after the score of the battle
// is locked and before the global (ADR-0014, point 3).
export type ApplySkill = (
  use: SkillUse
  , transaction: ScoringTransaction
) => Promise<SkillOutcome>

// Gives back the Skill consumed in the roll, from skills: in the transaction
// of the compensation, before the global, like ApplySkill (ADR-0014, point
// 3, ADR-0015).
export type GiveBackSkill = (
  rollId: string
  , transaction: ScoringTransaction
) => Promise<void>

// What the worker measures (R7, ADR-0009).
export interface ScoringMeasures {
  processed: (outcome: 'created' | 'repeated', ruleMatched: boolean) => void
  duration: (seconds: number) => void
  // From the notice of the evaluated roll to its event, which the rankings
  // show at once: the lag of the rankings (ADR-0014).
  lag: (seconds: number) => void
}
