import { randomUUID } from 'node:crypto'
import {
  endsAt
  , readNewBattle
  , toBattleAccess
} from '../../../../../src/modules/battles/domain/battle'

const FIELDS = {
  modality: ' uno contra uno '
  , startsAt: '2026-12-01T20:00:00.000Z'
  , durationMinutes: 90
  , participantIds: [randomUUID(), randomUUID()]
  , ruleIds: [randomUUID()]
}

describe('readNewBattle', function describeReadNewBattle () {
  it('reads a valid battle', function readsValid () {
    expect(readNewBattle(FIELDS)).toEqual({
      ...FIELDS
      , modality: 'uno contra uno'
      , startsAt: new Date(FIELDS.startsAt)
    })
  })

  const [first] = FIELDS.participantIds
  it.each([
    ['no modality', { ...FIELDS, modality: ' ' }]
    , ['an invalid date', { ...FIELDS, startsAt: 'tomorrow' }]
    , ['a zero duration', { ...FIELDS, durationMinutes: 0 }]
    , ['a fractional duration', { ...FIELDS, durationMinutes: 1.5 }]
    , ['a duration over an INTEGER'
      , { ...FIELDS, durationMinutes: 3_000_000_000 }]
    , ['one participant', { ...FIELDS, participantIds: [first] }]
    , ['a repeated participant', { ...FIELDS, participantIds: [first, first] }]
    , ['a participant that is not a UUID'
      , { ...FIELDS, participantIds: [first, 'ana'] }]
    , ['no rules', { ...FIELDS, ruleIds: [] }]
    , ['a repeated rule', { ...FIELDS, ruleIds: ['a', 'a'] }]
  ])('rejects a battle with %s', function rejects (name, fields) {
    expect(readNewBattle(fields)).toBeNull()
  })
})

describe('endsAt', function describeEndsAt () {
  it('adds the duration to the start', function addsDuration () {
    expect(endsAt({ startsAt: new Date('2026-12-01T20:00:00Z')
      , durationMinutes: 90 })).toEqual(new Date('2026-12-01T21:30:00Z'))
  })
})

describe('toBattleAccess', function describeToBattleAccess () {
  it.each([
    [null, 'battle-not-found']
    , [{ active: false, participates: true }, 'battle-not-active']
    , [{ active: false, participates: false }, 'battle-not-active']
    , [{ active: true, participates: false }, 'not-a-participant']
    , [{ active: true, participates: true }, 'open']
  ] as const)('reads %p as %s', function readsAccess (activity, access) {
    expect(toBattleAccess(activity)).toBe(access)
  })
})
