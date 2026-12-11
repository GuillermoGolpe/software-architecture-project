import { rankingOf } from '../../../../../src/modules/scoring/domain/ranking'

describe('rankingOf', function describeRanking () {
  it('numbers the Farmers from the highest score', function numbers () {
    expect(rankingOf([
      { farmerId: 'a', score: 20 }
      , { farmerId: 'b', score: 5 }
    ])).toEqual([
      { farmerId: 'a', score: 20, position: 1 }
      , { farmerId: 'b', score: 5, position: 2 }
    ])
  })

  it('puts the tied Farmers in the same place and skips the next'
    , function ties () {
      expect(rankingOf([
        { farmerId: 'a', score: 10 }
        , { farmerId: 'b', score: 10 }
        , { farmerId: 'c', score: 3 }
      ]).map(({ position }) => position)).toEqual([1, 1, 3])
    })

  it('shares a place below the top and among more than two'
    , function lowerTies () {
      expect(rankingOf([
        { farmerId: 'a', score: 20 }
        , { farmerId: 'b', score: 5 }
        , { farmerId: 'c', score: 5 }
        , { farmerId: 'd', score: 5 }
        , { farmerId: 'e', score: -1 }
      ]).map(({ position }) => position)).toEqual([1, 2, 2, 2, 5])
    })

  it('is empty without scores', function empty () {
    expect(rankingOf([])).toEqual([])
  })
})
