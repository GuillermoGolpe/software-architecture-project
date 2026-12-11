import { z } from 'zod'
import { readField } from '../../../platform/schemas'
import {
  type Impact
  , IMPACTS
  , type Magnitude
  , MAGNITUDES
} from '../../rules/index'

// The impacts and magnitudes belong to rules, with the categories.
export type { Impact, Magnitude }

// A category of the rules module (ADR-0001), as the AI gets it.
export interface Category {
  name: string
  description: string
}

const CONFIDENCE_REASON = 'confidence must be a number from 0 to 1'
const CONFIDENCE = z.number(CONFIDENCE_REASON)
  .min(0, CONFIDENCE_REASON)
  .max(1, CONFIDENCE_REASON)

// The structured answer of the AI (F7, ADR-0006). The suggested score is kept
// but not used: the base value comes from the rules of the battle. Each
// message is the reason that goes back to the AI on the next try, so it says
// what to fix. The categories come with each request, and so does the schema.
function answerOf (categories: Category[]) {
  return z.object({
    category: z.enum(categories.map(({ name }) => name)
      , 'category must be one of the listed categories')
    , impact: z.enum(IMPACTS, `impact must be one of ${IMPACTS.join(', ')}`)
    , magnitude: z.enum(MAGNITUDES
      , `magnitude must be one of ${MAGNITUDES.join(', ')}`)
    , confidence: CONFIDENCE
    , suggestedScore: z.number('suggestedScore must be a number')
    , isConcreteAction: z.boolean('isConcreteAction must be true or false')
  }, 'The answer is not a JSON object')
}

export type AiEvaluation = z.infer<ReturnType<typeof answerOf>>

export type AnswerCheck =
  | { valid: true, evaluation: AiEvaluation }
  | { valid: false, reason: string }

// Ollama limits its output to this schema, and checkAnswer checks it again
// with the same one: a small model, the simulator or another provider may
// not follow it.
export function answerSchema (categories: Category[]): object {
  return z.toJSONSchema(answerOf(categories))
}

export function checkAnswer (
  answer: unknown
  , categories: Category[]
): AnswerCheck {
  const result = answerOf(categories).safeParse(answer)
  return result.success
    ? { valid: true, evaluation: result.data }
    : { valid: false, reason: result.error.issues[0].message }
}

// Where a roll goes after a valid answer (ADR-0006). The same decisions as the
// states of aura-rolls, which owns the roll.
export type Decision = 'EVALUATED' | 'IN_REVIEW' | 'REJECTED'

// A low confidence goes to a moderator before anything else: only a confident
// "not a concrete action" rejects the roll by itself.
export function decide (evaluation: AiEvaluation, threshold: number): Decision {
  if (evaluation.confidence < threshold) {
    return 'IN_REVIEW'
  }
  return evaluation.isConcreteAction ? 'EVALUATED' : 'REJECTED'
}

// The notice for scoring, published only by a classified roll: a rejected
// one gives no score (ADR-0005, ADR-0006).
export const ROLL_EVALUATED_NOTICE = 'roll-evaluated'

// The confidence minimum that the Administrator sets (F7), on the same scale
// as the confidence of the AI. Null when the body does not carry one.
export function parseConfidenceThreshold (body: unknown): number | null {
  return readField(body, 'confidenceThreshold', CONFIDENCE)
}
