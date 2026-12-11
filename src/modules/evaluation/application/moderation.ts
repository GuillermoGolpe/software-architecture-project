import type { Logger } from '../../../platform/logger'
import type { Classification } from '../domain/moderation'
import type {
  CategoryCatalog
  , EvaluationMeasures
  , EvaluationStore
  , LastAiAnswer
  , ModerationOutcome
  , NewModerationDecision
  , ReleaseSkill
  , ReviewRolls
  , Roll
} from './ports'

// The letter does not ask to page the list (feature stage-4-moderation, D1).
export const MAX_LISTED_ROLLS = 100

export type ModerationFailure =
  | 'ROLL_NOT_FOUND'
  | 'MODERATOR_IN_BATTLE'
  | 'UNKNOWN_CATEGORY'
  | 'ROLL_NOT_IN_REVIEW'

export class ModerationError extends Error {
  readonly reason: ModerationFailure

  constructor (reason: ModerationFailure) {
    super(`Moderation failed: ${reason}`)
    this.name = 'ModerationError'
    this.reason = reason
  }
}

// A roll in review with what the AI said about it (D1).
export type RollForReview = Roll & Omit<LastAiAnswer, 'rollId'>

export type ModerationDecision = { id: string, rollId: string } & (
  | { decision: 'CLASSIFIED' } & Classification
  | { decision: 'REJECTED', reason: string }
)

export interface Moderation {
  listRolls: (moderatorId: string) => Promise<RollForReview[]>
  moderate: (request: NewModerationDecision) => Promise<ModerationDecision>
}

export interface ModerationOptions {
  rolls: ReviewRolls
  store: EvaluationStore
  releaseSkill: ReleaseSkill
  categories: CategoryCatalog
  logger: Logger
  measures: EvaluationMeasures
}

// The Moderator classifies or rejects a roll in review (F17, ADR-0006).
export function createModeration (options: ModerationOptions): Moderation {
  const { rolls, store, releaseSkill, categories, logger, measures }
    = options

  // A moderator never moderates a battle they take part in (D3).
  async function findModerable (
    rollId: string
    , moderatorId: string
  ): Promise<Roll> {
    const roll = await rolls.findById(rollId)
    if (roll === null) {
      throw new ModerationError('ROLL_NOT_FOUND')
    }
    if (await rolls.takesPart(roll.battleId, moderatorId)) {
      throw new ModerationError('MODERATOR_IN_BATTLE')
    }
    return roll
  }

  // The same catalog the AI gets (ADR-0006).
  async function checkCategory (outcome: ModerationOutcome): Promise<void> {
    if (outcome.decision !== 'CLASSIFIED') {
      return
    }
    const { category } = outcome.classification
    const catalog = await categories.list()
    if (!catalog.some(({ name }) => name === category)) {
      throw new ModerationError('UNKNOWN_CATEGORY')
    }
  }

  return {
    listRolls: async function listRolls (moderatorId) {
      const inReview = await rolls.listInReview(moderatorId, MAX_LISTED_ROLLS)
      const answers = await store.findLastAiAnswers(
        inReview.map(({ id }) => id))
      return inReview.map(function withAnswer (roll, index) {
        const { lastEvaluation, invalidReasons } = answers[index]
        return { ...roll, lastEvaluation, invalidReasons }
      })
    }
    // Changes the roll, keeps the decision, records it and publishes it if
    // classified or releases its Skill if rejected, all in one transaction.
    // A second moderator changes nothing and gets an error (ADR-0006, R4).
    , moderate: async function moderate (request) {
      const { outcome } = request
      const roll = await findModerable(request.rollId, request.moderatorId)
      await checkCategory(outcome)
      const id = await store.runInTransaction(async function save (
        transaction
      ) {
        const changed = await rolls.leaveReview(roll.id
          , outcome.decision === 'CLASSIFIED' ? 'EVALUATED' : 'REJECTED'
          , transaction)
        if (!changed) {
          throw new ModerationError('ROLL_NOT_IN_REVIEW')
        }
        const decisionId = await store.saveModerationDecision(request
          , transaction)
        if (outcome.decision === 'CLASSIFIED') {
          await store.publishRollEvaluated({
            rollId: roll.id
            , battleId: roll.battleId
            , farmerId: roll.farmerId
            , ...outcome.classification
            , evaluatedBy: 'moderator'
            , moderatorId: request.moderatorId
            , decisionId
          }, transaction)
        } else {
          await releaseSkill(roll.id, transaction)
        }
        return decisionId
      })
      logger.info({ rollId: roll.id, decision: outcome.decision }
        , 'Roll moderated')
      measures.moderated(outcome.decision, roll)
      return outcome.decision === 'CLASSIFIED'
        ? { id, rollId: roll.id, decision: 'CLASSIFIED'
          , ...outcome.classification }
        : { id, rollId: roll.id, decision: 'REJECTED', reason: outcome.reason }
    }
  }
}
