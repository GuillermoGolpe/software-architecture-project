import type { BattleRules } from '../../rules/index'
import type { ScoringReads } from '../../scoring/index'
import type {
  Battle
  , BattleAccess
  , NewBattle
  , Transition
} from '../domain/battle'

// What battles asks of the rules module, in its own transactions: take the
// rules when a battle is created, and release them when it is finished or
// cancelled, so a rule in play is not switched off (ADR-0010).
export type RulesUse = Pick<BattleRules, 'take' | 'release'>

// What the query of a battle reads of its scores, its changes and its Aura
// Moments, passed by src/index.ts so battles keeps no copy (F12, ADR-0014).
export type BattleScoring = Pick<ScoringReads
  , 'battleScores' | 'latestChanges' | 'auraMomentsOf'>

export type BattleCreation =
  | { status: 'created', battle: Battle }
  | { status: 'farmers-not-enabled', farmerIds: string[] }
  | { status: 'rules-unavailable', ruleIds: string[] }
  | { status: 'repeated-rule-combination' }

export type TransitionResult =
  | { status: 'changed', battle: Battle }
  | { status: 'not-found' | 'invalid-transition' | 'outside-window' }

export interface Change {
  actorId: string
  requestId: string | null
}

// What the rolls ask of the battles (F6, F17), with the same shape as the
// port of aura-rolls, so it is passed without an adapter. check runs in the
// transaction that saves the roll, opaque outside the adapters (ADR-0002),
// and takes the battle with a shared lock (ADR-0008).
export interface BattleParticipation {
  check: (
    battleId: string
    , farmerId: string
    , transaction: object
  ) => Promise<BattleAccess>
  // The battles a user takes part in, whatever their state.
  battlesOf: (userId: string) => Promise<string[]>
}

export interface BattleRepository {
  // Locks the licences of the participants and takes the rules in the same
  // transaction, so a suspension or a rule switched off and the creation are
  // ordered by the database (ADR-0008, ADR-0010).
  create: (battle: NewBattle, change: Change) => Promise<BattleCreation>
  findById: (id: string) => Promise<Battle | null>
  // A conditional UPDATE: it changes the battle only from the expected
  // status, and a start only inside the window (ADR-0002, ADR-0008). A
  // finish or a cancel releases the rules in the same transaction.
  transition: (
    id: string
    , transition: Transition
    , change: Change
  ) => Promise<TransitionResult>
}
