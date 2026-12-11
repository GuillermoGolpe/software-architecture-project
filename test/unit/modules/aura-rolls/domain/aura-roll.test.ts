import {
  parseRollContent
} from '../../../../../src/modules/aura-rolls/domain/aura-roll'

const LONG_TEXT = 'a'.repeat(2001)

describe('parseRollContent', function describeParseRollContent () {
  it('trims the texts and leaves a missing evidence as null'
    , function parses () {
      expect(parseRollContent({ description: '  Won  ' }))
        .toEqual({ description: 'Won', evidence: null })
      expect(parseRollContent({ description: 'Won', evidence: ' ' }))
        .toEqual({ description: 'Won', evidence: null })
      expect(parseRollContent({ description: 'Won', evidence: 'a link' }))
        .toEqual({ description: 'Won', evidence: 'a link' })
    })

  it.each([
    ['no body', null]
    , ['no description', {}]
    , ['an empty description', { description: '  ' }]
    , ['a long description', { description: LONG_TEXT }]
    , ['a long evidence', { description: 'Won', evidence: LONG_TEXT }]
    , ['an evidence that is not text', { description: 'Won', evidence: 3 }]
  ])('rejects %s', function rejects (name, body) {
    expect(parseRollContent(body)).toBeNull()
  })
})
