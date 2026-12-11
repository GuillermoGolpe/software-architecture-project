import type {
  AiEvaluation
  , Category
  , Decision
} from '../domain/ai-evaluation'
import type { Classification } from '../domain/moderation'
import type { RollText } from '../domain/rubric'

export interface AiRequest {
  roll: RollText
  categories: Category[]
  // Why the previous answer was invalid, so the AI can fix it (ADR-0006).
  previousError: string | null
}

// What the AI answered, still unchecked, or why it refused the request with
// an error that is not retried (ADR-0003). Both are definitive answers: when
// the AI is down or does not answer, evaluate throws.
export type AiAnswer =
  | { status: 'answered', answer: unknown }
  | { status: 'refused', reason: string }

// The AI provider: Ollama, the simulator, or one in memory for the tests
// (ADR-0006). Changing provider is writing another adapter (R3).
export interface AiEvaluator {
  evaluate: (request: AiRequest) => Promise<AiAnswer>
}

// The categories of the rules module (ADR-0001, ADR-0010).
export interface CategoryCatalog {
  list: () => Promise<Category[]>
}

// The transaction in progress, opaque so the application never sees the ORM
// (ADR-0002). The rolls of aura-rolls act in the same one (ADR-0001, rule 6).
export type EvaluationTransaction = object

// Releases the Skill armed in a rejected roll, which never gets an event,
// in the transaction of the rejection. From skills (F16, ADR-0011).
export type ReleaseSkill = (
  rollId: string
  , transaction: EvaluationTransaction
) => Promise<void>

// A roll as aura-rolls gives it, which owns it (ADR-0001).
export interface Roll extends RollText {
  id: string
  battleId: string
  farmerId: string
  status: string
  registeredAt: Date
  inReviewSince: Date | null
}

// Answered by aura-rolls: the evaluation never writes the roll itself.
export interface RollStates {
  findById: (id: string) => Promise<Roll | null>
  // Only if the roll is still pending, and tells whether it changed it. The
  // guarantee against a repeated notice (ADR-0005, R4).
  leavePending: (
    id: string
    , decision: Decision
    , transaction: EvaluationTransaction
  ) => Promise<boolean>
}

// What an evaluation keeps to explain it later (F19, ADR-0006).
export interface NewEvaluation {
  rollId: string
  decision: Decision
  evaluation: AiEvaluation
  confidenceThreshold: number
  rubricVersion: number
  categories: Category[]
}

export interface InvalidAnswers {
  count: number
  // Why the last one was invalid, told to the AI on the next try.
  lastReason: string | null
}

export interface NewInvalidAnswer {
  rollId: string
  reason: string
  rubricVersion: number
}

// Answered by aura-rolls, which owns the rolls and knows the battles of each
// moderator (feature stage-4-moderation, D3).
export interface ReviewRolls {
  findById: (id: string) => Promise<Roll | null>
  // Oldest first, without the rolls of the battles of the moderator.
  listInReview: (moderatorId: string, limit: number) => Promise<Roll[]>
  takesPart: (battleId: string, userId: string) => Promise<boolean>
  // Only if the roll is still in review: the first moderator wins (ADR-0006,
  // R4).
  leaveReview: (
    id: string
    , outcome: Exclude<Decision, 'IN_REVIEW'>
    , transaction: EvaluationTransaction
  ) => Promise<boolean>
}

// What the AI said last about a roll, so the moderator knows why it got it
// (D1): its last evaluation, or why its answers were invalid.
export interface LastAiAnswer {
  rollId: string
  lastEvaluation: Classification & { confidence: number } | null
  invalidReasons: string[]
}

export type ModerationOutcome =
  | { decision: 'CLASSIFIED', classification: Classification }
  | { decision: 'REJECTED', reason: string }

// A decision of a moderator, kept and recorded in operations (F19, R6).
export interface NewModerationDecision {
  rollId: string
  moderatorId: string
  requestId: string | null
  outcome: ModerationOutcome
}

// What scoring gets: the roll, the classification and who made it, with the
// id of the evaluation or of the decision (ADR-0005, R5).
export type RollEvaluated = Classification & {
  rollId: string
  battleId: string
  farmerId: string
} & (
  | { evaluatedBy: 'ai', evaluationId: string }
  | { evaluatedBy: 'moderator', moderatorId: string, decisionId: string }
)

// A change of the minimum by an Administrator, recorded in operations (R6).
export interface ThresholdChange {
  value: number
  adminId: string
  requestId: string | null
}

export interface EvaluationStore {
  runInTransaction: <T>(
    work: (transaction: EvaluationTransaction) => Promise<T>
  ) => Promise<T>
  // The minimum in force, set by the Administrator (F7, ADR-0006).
  findConfidenceThreshold: () => Promise<number>
  // Changes it and records who did, in one transaction (ADR-0004).
  changeConfidenceThreshold: (change: ThresholdChange) => Promise<void>
  findInvalidAnswers: (rollId: string) => Promise<InvalidAnswers>
  // In its own transaction: the count must survive the failure that follows.
  saveInvalidAnswer: (answer: NewInvalidAnswer) => Promise<void>
  // Returns the id of the evaluation.
  saveEvaluation: (
    evaluation: NewEvaluation
    , transaction: EvaluationTransaction
  ) => Promise<string>
  publishRollEvaluated: (
    notice: RollEvaluated
    , transaction: EvaluationTransaction
  ) => Promise<void>
  // The seconds since the notice was published, or null when it was already
  // closed: an old repeated notice, after a Second Chance sent the roll back
  // to pending (platform/queue/outbox.ts).
  closeNotice: (
    noticeId: string
    , transaction: EvaluationTransaction
  ) => Promise<number | null>
  // One per roll asked, in the same order.
  findLastAiAnswers: (rollIds: string[]) => Promise<LastAiAnswer[]>
  // Saves the decision and records it in operations. Returns its id.
  saveModerationDecision: (
    decision: NewModerationDecision
    , transaction: EvaluationTransaction
  ) => Promise<string>
}

// What the evaluation adds to the metrics of R7 (ADR-0009). resolved and
// moderated are called after their transaction committed and only when the
// roll changed, so a repeated notice is not counted twice (R4). aiAnswered
// measures every answer of the AI.
export interface EvaluationMeasures {
  // How long the AI took to answer, valid or not.
  aiAnswered: (seconds: number) => void
  // A roll the AI took out of pending, and how long its notice waited: from
  // the registration, or from the Second Chance that sent it again (F16).
  resolved: (decision: Decision, waitedSeconds: number | null) => void
  // A roll a Moderator took out of review.
  moderated: (decision: 'CLASSIFIED' | 'REJECTED', roll: Roll) => void
}

// An evaluation as the history of F19 explains it: the one of the AI, with
// its confidence and suggested score, or the classification of a Moderator.
// The rejections never reach an event, so they are not here (ADR-0006,
// ADR-0014).
export type RecordedEvaluation = Classification & {
  id: string
  rollId: string
  evaluatedAt: Date
} & (
  | { by: 'ai', confidence: number, suggestedScore: number }
  | { by: 'moderator', moderatorId: string }
)

// The evaluations of the history of F19, by id, in one query per table.
export type FindEvaluations = (ids: string[]) => Promise<RecordedEvaluation[]>
