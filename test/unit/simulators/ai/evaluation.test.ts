import { evaluate } from '../../../../src/simulators/ai/evaluation'

const CATEGORIES = [
  { name: 'combat', description: 'Fights and duels' }
  , { name: 'style', description: 'Looks and attitude' }
  , { name: 'wisdom', description: 'Smart moves' }
]
const SCORES = { minor: 10, medium: 25, high: 50, epic: 100 }

function rollTexts (): string[] {
  return Array.from({ length: 50 }, function text (unused, index) {
    return `Roll number ${index}`
  })
}

describe('evaluate', function describeEvaluate () {
  it('picks only categories that were offered', function offeredOnly () {
    for (const text of rollTexts()) {
      const { category } = evaluate({ text, categories: CATEGORIES }, 0.9)
      expect(CATEGORIES.map(({ name }) => name)).toContain(category)
    }
  })

  it('gives different rolls different answers', function variesByText () {
    const categories = new Set(rollTexts().map(function categoryOf (text) {
      return evaluate({ text, categories: CATEGORIES }, 0.9).category
    }))
    expect(categories.size).toBe(CATEGORIES.length)
  })

  it('derives the suggested score from the magnitude and the impact'
    , function derivesScore () {
      for (const text of rollTexts()) {
        const evaluation = evaluate({ text, categories: CATEGORIES }, 0.9)
        const sign = evaluation.impact === 'positive' ? 1 : -1
        expect(evaluation.suggestedScore)
          .toBe(sign * SCORES[evaluation.magnitude])
      }
    })
})
