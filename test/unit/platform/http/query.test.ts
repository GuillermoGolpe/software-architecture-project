import {
  readLimit
  , requireChangesCursor
  , requireChangesLimit
} from '../../../../src/platform/http/query'

describe('readLimit', function describeReadLimit () {
  it('uses the default when the limit is not sent', function defaults () {
    expect(readLimit(undefined, 10, 50)).toBe(10)
  })

  it.each([
    ['1', 1]
    , ['25', 25]
    , ['50', 50]
  ])('reads %s', function reads (value, expected) {
    expect(readLimit(value, 10, 50)).toBe(expected)
  })

  it.each([
    ['0', '0']
    , ['above the max', '51']
    , ['a negative', '-3']
    , ['a decimal', '2.5']
    , ['text', 'ten']
    , ['empty', '']
    , ['repeated', ['5', '6']]
  ])('rejects %s', function rejects (name, value) {
    expect(readLimit(value, 10, 50)).toBeNull()
  })
})

describe('requireChangesLimit', function describeRequireChangesLimit () {
  it('returns the limit it reads, 10 when none is sent'
    , function returnsLimit () {
      expect(requireChangesLimit('3')).toBe(3)
      expect(requireChangesLimit(undefined)).toBe(10)
    })

  it('answers 400 INVALID_LIMIT past 50', function rejects () {
    expect(() => requireChangesLimit('51')).toThrow(expect.objectContaining({
      status: 400, code: 'INVALID_LIMIT' }) as Error)
  })
})

describe('requireChangesCursor', function describeRequireChangesCursor () {
  it('reads no cursor as the first page, and an id in lower case'
    , function readsCursor () {
      expect(requireChangesCursor(undefined)).toBeNull()
      expect(requireChangesCursor('AAAAAAAA-1111-1111-1111-111111111111'))
        .toBe('aaaaaaaa-1111-1111-1111-111111111111')
    })

  it.each([['text', 'nope'], ['repeated', ['a', 'b']], ['empty', '']])(
    'answers 400 INVALID_CURSOR to %s', function rejects (name, value) {
      expect(() => requireChangesCursor(value)).toThrow(expect.objectContaining(
        { status: 400, code: 'INVALID_CURSOR' }) as Error)
    })
})
