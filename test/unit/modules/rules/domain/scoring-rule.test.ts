import {
  hasRepeatedCombination
  , parseNewCategory
  , parseNewScoringRule
} from '../../../../../src/modules/rules/domain/scoring-rule'

const SPORTS_EPIC = {
  category: 'Deportiva'
  , impact: 'positive'
  , magnitude: 'epic'
  , value: 1000
}

describe('a new scoring rule', function describeNewRule () {
  it('takes the example of the letter', function parsesExample () {
    expect(parseNewScoringRule(SPORTS_EPIC)).toEqual(SPORTS_EPIC)
  })

  it('accepts 0 for both impacts', function acceptsZero () {
    expect(parseNewScoringRule({ ...SPORTS_EPIC, value: 0 })).not.toBeNull()
    expect(parseNewScoringRule(
      { ...SPORTS_EPIC, impact: 'negative', value: 0 })).not.toBeNull()
  })

  it('accepts the cap for both impacts', function acceptsCap () {
    expect(parseNewScoringRule({ ...SPORTS_EPIC, value: 1_000_000 }))
      .not.toBeNull()
    expect(parseNewScoringRule(
      { ...SPORTS_EPIC, impact: 'negative', value: -1_000_000 }))
      .not.toBeNull()
  })

  it.each([
    ['a negative value for a positive impact', { value: -1 }]
    , ['a positive value for a negative impact'
      , { impact: 'negative', value: 1 }]
    , ['a value that is not an integer', { value: 1.5 }]
    , ['a value as text', { value: '1000' }]
    , ['a value over the cap', { value: 1_000_001 }]
    , ['a loss over the cap', { impact: 'negative', value: -1_000_001 }]
    , ['a value too big for the database', { value: 3_000_000_000 }]
    , ['an unknown impact', { impact: 'neutral' }]
    , ['an unknown magnitude', { magnitude: 'huge' }]
    , ['an empty category', { category: '  ' }]
  ])('rejects %s', function rejects (name, change) {
    expect(parseNewScoringRule({ ...SPORTS_EPIC, ...change })).toBeNull()
  })
})

describe('a new category', function describeNewCategory () {
  it('trims the name and the description', function trims () {
    expect(parseNewCategory({ name: ' Musical ', description: ' canto ' }))
      .toEqual({ name: 'Musical', description: 'canto' })
  })

  it('needs both', function needsBoth () {
    expect(parseNewCategory({ name: 'Musical' })).toBeNull()
    expect(parseNewCategory({ description: 'canto' })).toBeNull()
  })
})

describe('repeated combinations', function describeRepeated () {
  const sportsEpic = {
    category: 'Deportiva'
    , impact: 'positive'
    , magnitude: 'epic'
  } as const

  it('finds two rules with the same combination', function finds () {
    expect(hasRepeatedCombination([sportsEpic, sportsEpic])).toBe(true)
  })

  it('lets the same category with another magnitude', function lets () {
    expect(hasRepeatedCombination(
      [sportsEpic, { ...sportsEpic, magnitude: 'minor' }])).toBe(false)
  })
})
