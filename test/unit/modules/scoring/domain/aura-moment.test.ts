import type { ScoringRule } from '../../../../../src/modules/rules/index'
import type {
  BattleScore
} from '../../../../../src/modules/scoring/domain/aura-event'
import {
  type AuraMomentKind
  , type AuraMomentContext
  , currentStreak
  , detectAuraMoments
  , type NewAuraMoment
  , type StreakEvent
} from '../../../../../src/modules/scoring/domain/aura-moment'
import type {
  ScoreChange
} from '../../../../../src/modules/scoring/domain/score-change'

function changeOf (
  farmerId: string
  , scoreBefore: number
  , amount: number
  , kind: ScoreChange['kind'] = 'event'
): ScoreChange {
  return {
    kind
    , id: `change-of-${farmerId}`
    , eventId: `event-of-${farmerId}`
    , battleId: 'battle'
    , farmerId
    , sequence: 7
    , amount
    , scoreBefore
    , scoreAfter: scoreBefore + amount
    , createdAt: new Date()
  }
}

function ruleOf (value: number): ScoringRule {
  return {
    id: `rule-${value}`
    , category: 'Deportiva'
    , impact: value < 0 ? 'negative' : 'positive'
    , magnitude: 'high'
    , value
    , inForce: true
  }
}

function contextOf (
  change: ScoreChange
  , standingsBefore: BattleScore[] = []
  , extra: Partial<AuraMomentContext> = {}
): AuraMomentContext {
  return {
    standingsBefore
    , change
    , rules: []
    // High enough that no test sets a record unless it says so.
    , highestScore: 1000
    , streakBefore: []
    , ...extra
  }
}

function kindsOf (context: AuraMomentContext): AuraMomentKind[] {
  return detectAuraMoments(context).map(({ kind }) => kind)
}

function momentOfKind (
  context: AuraMomentContext
  , kind: AuraMomentKind
): NewAuraMoment | undefined {
  return detectAuraMoments(context).find(
    (moment) => moment.kind === kind)
}

describe('detectAuraMoments', function describeDetection () {
  describe('leader change', function describeLeaderChange () {
    it('makes the first Farmer of the battle the leader, even below 0'
      , function firstChange () {
        const context = contextOf(changeOf('a', 0, -5))
        expect(momentOfKind(context, 'leader_change')).toMatchObject({
          farmerId: 'a'
          , battleId: 'battle'
          , changeKind: 'event'
          , changeId: 'change-of-a'
          , sequence: 7
          , detail: { previousLeaders: [] }
        })
      })

    it('goes to whoever passes the leader', function passes () {
      const context = contextOf(changeOf('b', 5, 10)
        , [{ farmerId: 'a', score: 10 }, { farmerId: 'b', score: 5 }])
      expect(momentOfKind(context, 'leader_change')).toMatchObject({
        farmerId: 'b'
        , detail: { previousLeaders: ['a'] }
      })
    })

    it('goes to the new leader when the old one loses Aura'
      , function leaderLoses () {
        const context = contextOf(changeOf('a', 10, -8)
          , [{ farmerId: 'a', score: 10 }, { farmerId: 'b', score: 5 }])
        expect(momentOfKind(context, 'leader_change')).toMatchObject({
          farmerId: 'b'
          , changeId: 'change-of-a'
          , detail: { previousLeaders: ['a'] }
        })
      })

    it('goes to whoever breaks a shared lead', function breaksTie () {
      const context = contextOf(changeOf('a', 10, 1)
        , [{ farmerId: 'a', score: 10 }, { farmerId: 'b', score: 10 }])
      expect(momentOfKind(context, 'leader_change')).toMatchObject({
        farmerId: 'a'
        , detail: { previousLeaders: ['a', 'b'] }
      })
    })

    it('goes to the other leader when a shared leader loses Aura'
      , function sharedLeaderLoses () {
        const context = contextOf(changeOf('a', 10, -3)
          , [{ farmerId: 'a', score: 10 }, { farmerId: 'b', score: 10 }])
        expect(momentOfKind(context, 'leader_change')).toMatchObject({
          farmerId: 'b'
          , changeId: 'change-of-a'
          , detail: { previousLeaders: ['a', 'b'] }
        })
      })

    it('makes the first Farmer the leader with a change of 0'
      , function firstChangeOfZero () {
        expect(kindsOf(contextOf(changeOf('a', 0, 0))))
          .toEqual(['leader_change'])
      })

    it('is not one when the leader stays the only leader'
      , function staysLeader () {
        const context = contextOf(changeOf('a', 10, 5)
          , [{ farmerId: 'a', score: 10 }, { farmerId: 'b', score: 5 }])
        expect(kindsOf(context)).not.toContain('leader_change')
      })

    it('comes from a compensation too', function fromCompensation () {
      const context = contextOf(changeOf('a', 10, -8, 'compensation')
        , [{ farmerId: 'a', score: 10 }, { farmerId: 'b', score: 5 }])
      expect(momentOfKind(context, 'leader_change')).toMatchObject({
        farmerId: 'b'
        , changeKind: 'compensation'
      })
    })
  })

  describe('tie', function describeTie () {
    it('is of whoever reaches the leader', function reaches () {
      const context = contextOf(changeOf('b', 5, 5)
        , [{ farmerId: 'a', score: 10 }, { farmerId: 'b', score: 5 }])
      expect(momentOfKind(context, 'tie')).toMatchObject({
        farmerId: 'b'
        , detail: { tiedWith: ['a'], score: 10 }
      })
      expect(kindsOf(context)).not.toContain('leader_change')
    })

    it('is of the leader who falls to the second', function falls () {
      const context = contextOf(changeOf('a', 10, -5)
        , [{ farmerId: 'a', score: 10 }, { farmerId: 'b', score: 5 }])
      expect(momentOfKind(context, 'tie')).toMatchObject({
        farmerId: 'a'
        , detail: { tiedWith: ['b'], score: 5 }
      })
    })

    it('names everyone who shares the lead', function many () {
      const context = contextOf(changeOf('c', 0, 10), [
        { farmerId: 'a', score: 10 }
        , { farmerId: 'b', score: 10 }
      ])
      expect(momentOfKind(context, 'tie')).toMatchObject({
        detail: { tiedWith: ['a', 'b'] }
      })
    })

    it('is of each Farmer left tied when the leader falls'
      , function leaderFallsBelow () {
        const context = contextOf(changeOf('a', 10, -8), [
          { farmerId: 'a', score: 10 }
          , { farmerId: 'b', score: 5 }
          , { farmerId: 'c', score: 5 }
        ])
        expect(detectAuraMoments(context)).toMatchObject([
          {
            kind: 'tie'
            , farmerId: 'b'
            , changeId: 'change-of-a'
            , detail: { tiedWith: ['c'], score: 5 }
          }
          , {
            kind: 'tie'
            , farmerId: 'c'
            , changeId: 'change-of-a'
            , detail: { tiedWith: ['b'], score: 5 }
          }
        ])
      })

    it('is not one when a leader leaves a tie of three'
      , function leavesTie () {
        const context = contextOf(changeOf('a', 10, -3), [
          { farmerId: 'a', score: 10 }
          , { farmerId: 'b', score: 10 }
          , { farmerId: 'c', score: 10 }
        ])
        expect(kindsOf(context)).toEqual([])
      })

    it('is of whoever joins a shared lead', function joins () {
      const context = contextOf(changeOf('c', 4, 6), [
        { farmerId: 'a', score: 10 }
        , { farmerId: 'b', score: 10 }
        , { farmerId: 'c', score: 4 }
      ])
      expect(momentOfKind(context, 'tie')).toMatchObject({
        farmerId: 'c'
        , detail: { tiedWith: ['a', 'b'], score: 10 }
      })
    })

    it('happens below 0 too', function negative () {
      const context = contextOf(changeOf('b', 0, -5)
        , [{ farmerId: 'a', score: -5 }])
      expect(momentOfKind(context, 'tie')).toMatchObject({
        farmerId: 'b'
        , detail: { tiedWith: ['a'], score: -5 }
      })
    })

    it('comes from a compensation too', function fromCompensation () {
      const context = contextOf(changeOf('b', 5, 5, 'compensation')
        , [{ farmerId: 'a', score: 10 }, { farmerId: 'b', score: 5 }])
      expect(momentOfKind(context, 'tie')).toMatchObject({
        changeKind: 'compensation'
      })
    })

    it('needs a change that moves the score', function zero () {
      const context = contextOf(changeOf('b', 0, 0)
        , [{ farmerId: 'a', score: 0 }])
      expect(kindsOf(context)).toEqual([])
    })

    it('is not one for a change outside the lead', function outside () {
      const context = contextOf(changeOf('c', 2, 1), [
        { farmerId: 'a', score: 10 }
        , { farmerId: 'b', score: 10 }
        , { farmerId: 'c', score: 2 }
      ])
      expect(kindsOf(context)).toEqual([])
    })
  })

  describe('comeback', function describeComeback () {
    it('is going from negative to positive', function comesBack () {
      const context = contextOf(changeOf('a', -5, 8))
      expect(momentOfKind(context, 'comeback')).toMatchObject({
        detail: { scoreBefore: -5, scoreAfter: 3 }
      })
    })

    it('comes from a compensation too', function fromCompensation () {
      const context = contextOf(changeOf('a', -5, 8, 'compensation'))
      expect(kindsOf(context)).toContain('comeback')
    })

    it.each([
      ['reaching 0', -5, 5]
      , ['staying negative', -5, 2]
      , ['starting from 0', 0, 5]
    ])('is not %s', function notComeback (name, scoreBefore, amount) {
      expect(kindsOf(contextOf(changeOf('a', scoreBefore, amount))))
        .not.toContain('comeback')
    })
  })

  describe('extraordinary loss', function describeLoss () {
    const rules = [ruleOf(-20), ruleOf(-5), ruleOf(30)]

    it.each([
      ['as much as the most negative rule', -20]
      , ['more than the most negative rule', -25]
    ])('is losing %s', function loses (name, amount) {
      const context = contextOf(changeOf('a', 0, amount), [], { rules })
      expect(momentOfKind(context, 'extraordinary_loss')).toMatchObject({
        detail: { amount }
      })
    })

    it('is not a smaller loss', function smaller () {
      const context = contextOf(changeOf('a', 0, -19), [], { rules })
      expect(kindsOf(context)).not.toContain('extraordinary_loss')
    })

    it('never happens in a battle without negative rules'
      , function noNegativeRules () {
        const context = contextOf(changeOf('a', 10, -50), []
          , { rules: [ruleOf(5)] })
        expect(kindsOf(context)).not.toContain('extraordinary_loss')
      })

    it('comes from a compensation too', function fromCompensation () {
      const context = contextOf(changeOf('a', 30, -30, 'compensation'), []
        , { rules })
      expect(kindsOf(context)).toContain('extraordinary_loss')
    })
  })

  describe('record', function describeRecord () {
    it.each([
      ['equals', 40]
      , ['passes', 45]
    ])('is a score that %s the highest of the battle'
      , function sets (name, amount) {
        const context = contextOf(changeOf('a', 0, amount), []
          , { highestScore: 40 })
        expect(momentOfKind(context, 'record')).toMatchObject({
          detail: { previousRecord: 40, record: amount }
        })
      })

    it('comes from a compensation too', function fromCompensation () {
      const context = contextOf(changeOf('a', 30, 20, 'compensation'), []
        , { highestScore: 40 })
      expect(kindsOf(context)).toContain('record')
    })

    it('is the first positive score of the battle', function first () {
      const context = contextOf(changeOf('a', 0, 5), [], { highestScore: 0 })
      expect(kindsOf(context)).toContain('record')
    })

    it.each([
      ['below the record', 10, 20, 40]
      , ['of 0 at the record', 40, 0, 40]
      , ['that stays at 0', 0, 0, 0]
    ])('is not a change %s'
      , function notRecord (name, scoreBefore, amount, highestScore) {
        const context = contextOf(changeOf('a', scoreBefore, amount), []
          , { highestScore })
        expect(kindsOf(context)).not.toContain('record')
      })
  })

  describe('positive streak', function describeStreak () {
    it('is 3 valid positive events in a row'
      , function streak () {
        const context = contextOf(changeOf('a', 10, 5), []
          , { streakBefore: ['first', 'second'] })
        expect(momentOfKind(context, 'positive_streak')).toMatchObject({
          detail: { eventIds: ['first', 'second', 'event-of-a'] }
        })
      })

    it('is one moment per streak: it does not fire again while it goes on'
      , function once () {
        const context = contextOf(changeOf('a', 10, 5), []
          , { streakBefore: ['first', 'second', 'third'] })
        expect(kindsOf(context)).not.toContain('positive_streak')
      })

    it('needs the earlier events', function short () {
      const context = contextOf(changeOf('a', 10, 5), []
        , { streakBefore: ['first'] })
      expect(kindsOf(context)).not.toContain('positive_streak')
    })

    it.each([
      ['an event of 0', 0, 'event']
      , ['a negative event', -5, 'event']
      , ['a positive compensation', 5, 'compensation']
    ] as const)('is not %s', function notStreak (name, amount, kind) {
      const context = contextOf(changeOf('a', 10, amount, kind), []
        , { streakBefore: ['first', 'second'] })
      expect(kindsOf(context)).not.toContain('positive_streak')
    })
  })

  it('keeps every Aura Moment of one change', function every () {
    const context = contextOf(changeOf('b', -5, 20)
      , [{ farmerId: 'a', score: 10 }, { farmerId: 'b', score: -5 }]
      , { highestScore: 10, streakBefore: ['first', 'second'] })
    expect(kindsOf(context)).toEqual([
      'leader_change'
      , 'comeback'
      , 'record'
      , 'positive_streak'
    ])
  })
})

describe('currentStreak', function describeCurrentStreak () {
  function event (id: string, result: number): StreakEvent {
    return { id, result }
  }

  it('takes the positive events in a row, the oldest first'
    , function takesRow () {
      expect(currentStreak([event('c', 300), event('b', 200)
        , event('a', 100)])).toEqual(['a', 'b', 'c'])
    })

  it('ends at the first valid event that does not add'
    , function endsAtLoss () {
      expect(currentStreak([event('c', 300), event('b', 0)
        , event('a', 100)])).toEqual(['c'])
      expect(currentStreak([event('b', -200), event('a', 100)])).toEqual([])
    })

  it('is empty without events', function empty () {
    expect(currentStreak([])).toEqual([])
  })
})
