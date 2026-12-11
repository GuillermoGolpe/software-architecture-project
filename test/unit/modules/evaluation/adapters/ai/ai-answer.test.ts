import {
  toAiAnswer
} from '../../../../../../src/modules/evaluation/adapters/ai/ai-answer'

function identity (body: unknown): unknown {
  return body
}

describe('toAiAnswer', function describeToAiAnswer () {
  it('reads a success as an answer', async function readsAnswer () {
    const response = Response.json({ category: 'Gaming' })
    expect(await toAiAnswer(response, identity))
      .toEqual({ status: 'answered', answer: { category: 'Gaming' } })
  })

  it('reads a success that is not JSON as an empty answer, not a failure'
    , async function readsNonJson () {
      const response = new Response('not json', { status: 200 })
      expect(await toAiAnswer(response, identity))
        .toEqual({ status: 'answered', answer: null })
    })

  it('throws on a 5xx, to be retried', async function throwsOnServerError () {
    const response = new Response('', { status: 503 })
    await expect(toAiAnswer(response, identity))
      .rejects.toThrow('The ai service answered 503')
  })
})
