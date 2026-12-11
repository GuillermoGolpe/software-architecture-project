import type { FindRolls, FindSecondChances } from '../../aura-rolls/index'
import type { FindDisputesOfEvents } from '../../disputes/index'
import type { FindEvaluations } from '../../evaluation/index'
import type { FindRules } from '../../rules/index'
import type { ScoringReads } from '../../scoring/index'
import type {
  Notice
  , RegistrationRequest
} from '../domain/registration-request'

export interface CnaSubmission {
  id: string
  fullName: string
  specialties: string[]
}

// The answer of the CNA to a submission. When it fails or does not answer,
// the adapter throws ExternalServiceUnavailableError instead (ADR-0003).
export type CnaAnswer =
  | { status: 'accepted' }
  | { status: 'rejected' }

export interface CnaService {
  // The CNA treats our id as the key, so a retry finds the same request.
  submit: (submission: CnaSubmission) => Promise<CnaAnswer>
}

// What a notice says once its signature and claims are checked locally
// (ADR-0007).
export type NoticeVerification =
  | { status: 'valid', notice: Notice }
  | { status: 'invalid' }
  | { status: 'malformed' }

export type VerifyNotice = (token: string) => Promise<NoticeVerification>

export type RequestCreation = 'created' | 'already-exists'

export type NoticeApplication =
  | { status: 'applied', userId: string }
  | { status: 'stale' | 'not-found' | 'national-farmer-number-taken'
    | 'another-request-blocks' }

export interface RegistrationRepository {
  // The latest request of the user, or null.
  findLatest: (userId: string) => Promise<RegistrationRequest | null>
  // Saves the pending request and records the operation. A unique index
  // keeps one blocking request per user, also for two at once.
  create: (
    request: RegistrationRequest
    , requestId: string | null
  ) => Promise<RequestCreation>
  // Applies the notice only if its version is newer, with the Farmer role
  // and the operation in the same transaction (ADR-0007).
  applyNotice: (notice: Notice) => Promise<NoticeApplication>
}

// What the global ranking and the history read of the scores, passed by
// src/index.ts so farmers keeps no copy (F12, F19, ADR-0014).
export type FarmerScoring = Pick<ScoringReads
  , 'globalRanking' | 'changesOfFarmer'>

// What the history reads of the modules that own each part of an event,
// all by id, passed by src/index.ts (F19, ADR-0014, point 6).
export interface HistoryReads {
  findRolls: FindRolls
  findEvaluations: FindEvaluations
  findRules: FindRules
  findDisputes: FindDisputesOfEvents
  findSecondChances: FindSecondChances
}
