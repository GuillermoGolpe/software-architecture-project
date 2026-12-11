import {
  createAskAi
} from '../../../../../src/modules/evaluation/application/ask-ai'
import type {
  AiAnswer
} from '../../../../../src/modules/evaluation/application/ports'
import {
  RUBRIC_VERSION
} from '../../../../../src/modules/evaluation/domain/rubric'
import {
  ExternalServiceUnavailableError
} from '../../../../../src/platform/external-service'
import {
  createInMemoryCategories
  , createInMemoryEvaluator
} from '../in-memory-adapters'

const CATEGORIES = [{ name: 'Deportiva', description: 'deportes' }]
const ROLL = { description: 'Corrí 10 km', evidence: null }
const EVALUATION = {
  category: 'Deportiva'
  , impact: 'positive'
  , magnitude: 'medium'
  , confidence: 0.9
  , suggestedScore: 25
  , isConcreteAction: true
}

function setUp (answers: Array<AiAnswer | Error>): {
  askAi: ReturnType<typeof createAskAi>
  evaluator: ReturnType<typeof createInMemoryEvaluator>
} {
  const evaluator = createInMemoryEvaluator(answers)
  return {
    askAi: createAskAi(evaluator, createInMemoryCategories(CATEGORIES))
    , evaluator
  }
}

describe('askAi', function describeAskAi () {
  it('returns a valid answer with the rubric and the categories it used'
    , async function returnsValid () {
      const { askAi } = setUp([{ status: 'answered', answer: EVALUATION }])
      expect(await askAi(ROLL, null)).toEqual({
        status: 'valid'
        , evaluation: EVALUATION
        , rubricVersion: RUBRIC_VERSION
        , categories: CATEGORIES
      })
    })

  it('sends the roll, the categories and why the last answer was invalid'
    , async function sendsRequest () {
      const { askAi, evaluator } = setUp(
        [{ status: 'answered', answer: EVALUATION }])
      await askAi(ROLL, 'impact must be one of positive, negative')
      expect(evaluator.requests).toEqual([{
        roll: ROLL
        , categories: CATEGORIES
        , previousError: 'impact must be one of positive, negative'
      }])
    })

  it('reports an answer out of the schema as invalid, with the reason'
    , async function reportsInvalid () {
      const { askAi } = setUp([{
        status: 'answered'
        , answer: { ...EVALUATION, category: 'Gaming' }
      }])
      expect(await askAi(ROLL, null)).toMatchObject({
        status: 'invalid'
        , reason: 'category must be one of the listed categories'
      })
    })

  it('reports a refusal of the AI as an invalid answer'
    , async function reportsRefusal () {
      const { askAi } = setUp([{ status: 'refused', reason: 'Refused: 422' }])
      expect(await askAi(ROLL, null))
        .toMatchObject({ status: 'invalid', reason: 'Refused: 422' })
    })

  it('throws when the AI is down, so the roll waits in the queue'
    , async function throwsWhenDown () {
      const { askAi } = setUp([new ExternalServiceUnavailableError('ai')])
      await expect(askAi(ROLL, null))
        .rejects.toBeInstanceOf(ExternalServiceUnavailableError)
    })
})
