import {
  DATE
  , INTEGER
  , parseId
  , text
  , URL_TEXT
} from '../../../src/platform/schemas'

describe('the shared schemas', function describeSchemas () {
  it.each([
    ['  Deportiva ', 'Deportiva']
    , ['   ', undefined]
    , ['x'.repeat(11), undefined]
    , [10, undefined]
  ])('reads the text %j as %j', function readsText (value, expected) {
    expect(text(10).safeParse(value).data).toBe(expected)
  })

  it('reads an id of any version in lower case, and nothing else'
    , function readsIds () {
      expect(parseId('AAAAAAAA-1111-1111-1111-111111111111'))
        .toBe('aaaaaaaa-1111-1111-1111-111111111111')
      expect(parseId('not-an-id')).toBeNull()
      expect(parseId(undefined)).toBeNull()
    })

  it('reads a date as text, and rejects one Date cannot read'
    , function readsDates () {
      expect(DATE.safeParse('2026-11-20T10:00:00Z').data)
        .toEqual(new Date('2026-11-20T10:00:00Z'))
      expect(DATE.safeParse('tomorrow').success).toBe(false)
      expect(DATE.safeParse(1).success).toBe(false)
    })

  it('reads a whole number that fits a Postgres INTEGER'
    , function readsIntegers () {
      expect(INTEGER.safeParse(2_147_483_647).success).toBe(true)
      expect(INTEGER.safeParse(-2_147_483_648).success).toBe(true)
      expect(INTEGER.safeParse(2_147_483_648).success).toBe(false)
      expect(INTEGER.safeParse(-2_147_483_649).success).toBe(false)
      expect(INTEGER.safeParse(1.5).success).toBe(false)
    })

  it('reads a URL the server can call', function readsUrls () {
    expect(URL_TEXT.safeParse('http://localhost:3000/cna').success).toBe(true)
    expect(URL_TEXT.safeParse('not a url').success).toBe(false)
  })
})
