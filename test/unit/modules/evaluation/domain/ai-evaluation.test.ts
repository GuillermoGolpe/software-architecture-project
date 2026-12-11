import {
  answerSchema
  , checkAnswer
} from '../../../../../src/modules/evaluation/domain/ai-evaluation'

const CATEGORIES = [
  { name: 'Deportiva', description: 'deportes' }
  , { name: 'Cringe', description: 'situaciones vergonzosas' }
]

const MAGNITUDE_REASON = 'magnitude must be one of minor, medium, high, epic'

const VALID_ANSWER = {
  category: 'Deportiva'
  , impact: 'positive'
  , magnitude: 'high'
  , confidence: 0.9
  , suggestedScore: 50
  , isConcreteAction: true
}

describe('checkAnswer', function describeCheckAnswer () {
  it('accepts an answer that follows the schema', function acceptsValid () {
    expect(checkAnswer(VALID_ANSWER, CATEGORIES))
      .toEqual({ valid: true, evaluation: VALID_ANSWER })
  })

  it('keeps only the fields of the schema', function dropsExtraFields () {
    expect(checkAnswer({ ...VALID_ANSWER, note: 'extra' }, CATEGORIES))
      .toEqual({ valid: true, evaluation: VALID_ANSWER })
  })

  it.each([null, 'text', ['a list'], 42])(
    'rejects %p, which is not a JSON object'
    , function rejectsNonObject (answer) {
      expect(checkAnswer(answer, CATEGORIES)).toEqual({
        valid: false
        , reason: 'The answer is not a JSON object'
      })
    }
  )

  it.each([
    ['category', 'Gaming', 'category must be one of the listed categories']
    , ['impact', 'neutral', 'impact must be one of positive, negative']
    , ['magnitude', 'huge', MAGNITUDE_REASON]
    , ['confidence', 1.5, 'confidence must be a number from 0 to 1']
    , ['confidence', '0.9', 'confidence must be a number from 0 to 1']
    , ['suggestedScore', null, 'suggestedScore must be a number']
    , ['isConcreteAction', 'yes', 'isConcreteAction must be true or false']
  ])('rejects %s %p and says why', function rejects (field, value, reason) {
    expect(checkAnswer({ ...VALID_ANSWER, [field]: value }, CATEGORIES))
      .toEqual({ valid: false, reason })
  })
})

describe('answerSchema', function describeAnswerSchema () {
  it('limits the category to the listed ones', function listsCategories () {
    expect(answerSchema(CATEGORIES)).toMatchObject({
      properties: { category: { enum: ['Deportiva', 'Cringe'] } }
      , required: expect.arrayContaining(
        ['category', 'isConcreteAction']) as string[]
    })
  })
})
