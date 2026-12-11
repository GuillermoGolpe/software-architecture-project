import {
  type AiEvaluation
  , type Category
  , checkAnswer
} from '../domain/ai-evaluation'
import { RUBRIC_VERSION, type RollText } from '../domain/rubric'
import type { AiEvaluator, CategoryCatalog } from './ports'

// What an evaluation keeps besides the answer, to explain it later (F19).
interface AskedWith {
  rubricVersion: number
  categories: Category[]
}

// A refusal counts as an invalid answer too (ADR-0006).
export type AiOutcome = AskedWith & (
  | { status: 'valid', evaluation: AiEvaluation }
  | { status: 'invalid', reason: string }
)

export type AskAi = (
  roll: RollText
  , previousError: string | null
) => Promise<AiOutcome>

// Asks the AI and checks its answer. When the AI is down it throws, and the
// worker leaves the roll to BullMQ (ADR-0006).
export function createAskAi (
  evaluator: AiEvaluator
  , catalog: CategoryCatalog
): AskAi {
  return async function askAi (roll, previousError) {
    const categories = await catalog.list()
    const asked = { rubricVersion: RUBRIC_VERSION, categories }
    const answer = await evaluator.evaluate({ roll, categories, previousError })
    if (answer.status === 'refused') {
      return { ...asked, status: 'invalid', reason: answer.reason }
    }
    const check = checkAnswer(answer.answer, categories)
    if (!check.valid) {
      return { ...asked, status: 'invalid', reason: check.reason }
    }
    return { ...asked, status: 'valid', evaluation: check.evaluation }
  }
}
