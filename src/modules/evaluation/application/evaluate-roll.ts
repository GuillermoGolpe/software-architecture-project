import type { Logger } from '../../../platform/logger'
import { parseId } from '../../../platform/schemas'
import { type Decision, decide } from '../domain/ai-evaluation'
import type { AskAi } from './ask-ai'
import type {
  EvaluationMeasures
  , EvaluationStore
  , NewEvaluation
  , ReleaseSkill
  , Roll
  , RollEvaluated
  , RollStates
} from './ports'

// The notice of a registered roll, with the id of the notice to close it.
// rollId is checked here, as it came in the notice.
export interface RollNotice {
  noticeId: string
  rollId: unknown
}

export type EvaluateRoll = (notice: RollNotice) => Promise<void>

export interface EvaluateRollOptions {
  askAi: AskAi
  rolls: RollStates
  store: EvaluationStore
  releaseSkill: ReleaseSkill
  // After this many invalid answers, the roll goes to a moderator.
  maxInvalidAnswers: number
  logger: Logger
  measures: EvaluationMeasures
}

// Whether the roll changed, and how long its notice waited (null when
// another one had already closed it).
interface Finished {
  changed: boolean
  waitedSeconds: number | null
}

// What the worker does with each registered roll (F7, ADR-0006). It throws
// when the AI is down or answers badly, and BullMQ tries again later.
export function createEvaluateRoll (
  options: EvaluateRollOptions
): EvaluateRoll {
  const { rolls, store, releaseSkill, logger, measures } = options

  // Takes the roll out of pending, saves the evaluation, publishes it or
  // releases its Skill, and closes the notice, all in one transaction. If
  // another notice of the same roll got there first, only the notice is
  // closed (ADR-0005, R4).
  async function finish (
    roll: Roll
    , noticeId: string
    , decision: Decision
    , evaluation: NewEvaluation | null
  ): Promise<Finished> {
    return await store.runInTransaction(async function save (transaction) {
      const changed = await rolls.leavePending(roll.id, decision, transaction)
      if (changed && evaluation !== null) {
        const evaluationId = await store.saveEvaluation(evaluation, transaction)
        if (decision === 'EVALUATED') {
          await store.publishRollEvaluated(
            rollEvaluated(roll, evaluationId, evaluation), transaction)
        }
        if (decision === 'REJECTED') {
          await releaseSkill(roll.id, transaction)
        }
      }
      const waitedSeconds = await store.closeNotice(noticeId, transaction)
      return { changed, waitedSeconds }
    })
  }

  // Logs the result and counts it in the metrics, only if the roll changed.
  function reportOutcome (
    roll: Roll
    , decision: Decision
    , { changed, waitedSeconds }: Finished
    , startedAt: number
    , message = 'Roll evaluated'
  ): void {
    const durationMs = Math.round(performance.now() - startedAt)
    const rollId = roll.id
    if (changed) {
      logger.info({ rollId, decision, durationMs }, message)
      measures.resolved(decision, waitedSeconds)
    } else {
      logger.debug({ rollId, durationMs }, 'Roll already processed')
    }
  }

  // A roll the model never answers well goes to a moderator: waiting does not
  // fix it (ADR-0006).
  async function sendToReview (
    roll: Roll
    , noticeId: string
    , startedAt: number
  ): Promise<void> {
    const finished = await finish(roll, noticeId, 'IN_REVIEW', null)
    reportOutcome(roll, 'IN_REVIEW', finished, startedAt
      , 'Roll sent to review after too many invalid answers')
  }

  async function closeNotice (noticeId: string): Promise<void> {
    await store.runInTransaction(async function close (transaction) {
      await store.closeNotice(noticeId, transaction)
    })
  }

  return async function evaluateRoll ({ noticeId, rollId: value }) {
    const rollId = parseId(value)
    // Only a bug or a hand edit makes such a notice, and retrying it never
    // fixes it, so it is closed like a notice of a roll already processed
    // (ADR-0005).
    if (rollId === null) {
      await closeNotice(noticeId)
      logger.error({ noticeId }, 'Roll notice without a valid rollId, closed')
      return
    }
    const startedAt = performance.now()
    const roll = await rolls.findById(rollId)
    if (roll === null || roll.status !== 'PENDING') {
      await closeNotice(noticeId)
      logger.debug({ rollId }, 'Roll already processed, notice ignored')
      return
    }
    const invalid = await store.findInvalidAnswers(rollId)
    // A previous attempt reached the limit but stopped before moving it.
    if (invalid.count >= options.maxInvalidAnswers) {
      await sendToReview(roll, noticeId, startedAt)
      return
    }
    const threshold = await store.findConfidenceThreshold()
    const askedAt = performance.now()
    const outcome = await options.askAi(roll, invalid.lastReason)
    measures.aiAnswered((performance.now() - askedAt) / 1000)
    if (outcome.status === 'invalid') {
      await store.saveInvalidAnswer({ rollId, reason: outcome.reason
        , rubricVersion: outcome.rubricVersion })
      const invalidAnswers = invalid.count + 1
      logger.warn({ service: 'ai', rollId, error: outcome.reason
        , invalidAnswers }, 'The AI gave an invalid answer')
      if (invalidAnswers >= options.maxInvalidAnswers) {
        await sendToReview(roll, noticeId, startedAt)
        return
      }
      throw new Error(`Invalid answer of the AI for roll ${rollId}`)
    }
    const decision = decide(outcome.evaluation, threshold)
    const finished = await finish(roll, noticeId, decision, {
      rollId
      , decision
      , evaluation: outcome.evaluation
      , confidenceThreshold: threshold
      , rubricVersion: outcome.rubricVersion
      , categories: outcome.categories
    })
    reportOutcome(roll, decision, finished, startedAt)
  }
}

function rollEvaluated (
  roll: Roll
  , evaluationId: string
  , { evaluation }: NewEvaluation
): RollEvaluated {
  return {
    rollId: roll.id
    , battleId: roll.battleId
    , farmerId: roll.farmerId
    , evaluationId
    , category: evaluation.category
    , impact: evaluation.impact
    , magnitude: evaluation.magnitude
    , evaluatedBy: 'ai'
  }
}
