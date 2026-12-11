import type { Metrics } from '../../../../platform/metrics/metrics'
import type { EvaluationMeasures } from '../../application/ports'
import type { Decision } from '../../domain/ai-evaluation'

// The type of each resolved roll in rolls_resolved_total, which the
// dashboard shows next to rolls_registered_total (R7, ADR-0009).
const AI_TYPES: Record<Decision, string> = {
  EVALUATED: 'evaluated'
  , IN_REVIEW: 'in_review'
  , REJECTED: 'rejected_by_ai'
}

const MODERATION_TYPES = {
  CLASSIFIED: 'classified'
  , REJECTED: 'rejected_by_moderator'
} as const

// One per process: the worker counts the AI, the API the Moderators.
export function createEvaluationMeasures (
  metrics: Metrics
): EvaluationMeasures {
  const resolved = metrics.counter({
    name: 'rolls_resolved_total'
    , help: 'Rolls taken out of pending by the AI or out of review by a '
      + 'Moderator, by type'
    , labelNames: ['type']
  })
  const duration = metrics.histogram({
    name: 'evaluation_seconds'
    , help: 'Time of the evaluation, by type: the call to the AI, from the '
      + 'registration (or the Second Chance) to the result of the AI, and '
      + 'the wait in review'
    , labelNames: ['type']
    , buckets: [0.1, 0.5, 1, 2.5, 5, 10, 30, 60, 300, 1800, 7200]
  })

  function secondsSince (moment: Date): number {
    return (Date.now() - moment.getTime()) / 1000
  }

  return {
    aiAnswered: function aiAnswered (seconds) {
      duration.observe({ type: 'ai_call' }, seconds)
    }
    , resolved: function countResolved (decision, waitedSeconds) {
      resolved.inc({ type: AI_TYPES[decision] })
      // Measured from the notice and not from the registration, so a roll
      // that Second Chance sends again does not count the time in between
      // (ADR-0016).
      if (waitedSeconds !== null) {
        duration.observe({ type: 'registration_to_ai_result' }, waitedSeconds)
      }
    }
    , moderated: function countModerated (decision, roll) {
      resolved.inc({ type: MODERATION_TYPES[decision] })
      // A roll sent to review before the column existed has no date.
      if (roll.inReviewSince !== null) {
        duration.observe({ type: 'review_to_moderation' }
          , secondsSince(roll.inReviewSince))
      }
    }
  }
}
