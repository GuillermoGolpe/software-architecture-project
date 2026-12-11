// The peak of R2 inside the normal load: 200 rolls per minute, a short jump
// to 50 times that (10.000 per minute) and back to 200. During the peak,
// users also follow the battle, so its queries share the database with the
// registration of the rolls (F12, R1).
import { check } from 'k6'
import http from 'k6/http'
import {
  authorization
  , BASE_URL
  , BATTLE_ID
  , checkNoneLost
  , registerRoll
  , startRun
  , SUMMARY_TREND_STATS
  , TEARDOWN_TIMEOUT
  , THRESHOLDS
} from './rolls.js'

// The parts of the battle a user follows (F12).
const BATTLE_PARTS = ['ranking', 'changes', 'aura-moments']

export const options = {
  scenarios: {
    spike: {
      executor: 'ramping-arrival-rate'
      , startRate: 0
      , timeUnit: '1m'
      , preAllocatedVUs: 100
      , maxVUs: 500
      , stages: [
        { target: 200, duration: '1m' }
        , { target: 200, duration: '1m' }
        , { target: 10000, duration: '10s' }
        , { target: 10000, duration: '1m' }
        , { target: 200, duration: '10s' }
        , { target: 200, duration: '2m' }
      ]
    }
    // Ten queries a second while the peak lasts.
    , queries: {
      executor: 'constant-arrival-rate'
      , exec: 'followBattle'
      , rate: 10
      , timeUnit: '1s'
      , startTime: '2m'
      , duration: '1m20s'
      , preAllocatedVUs: 20
      , maxVUs: 50
    }
  }
  , thresholds: Object.assign({
    // The queries keep answering during the peak. The letter sets no time
    // for them: Grafana shows it.
    'checks{check:battle query answered}': ['rate==1']
  }, THRESHOLDS)
  , summaryTrendStats: SUMMARY_TREND_STATS
  , teardownTimeout: TEARDOWN_TIMEOUT
}

export const setup = startRun
export const teardown = checkNoneLost

export default function spike (run) {
  registerRoll(run.testId)
}

export function followBattle () {
  const part = BATTLE_PARTS[Math.floor(Math.random() * BATTLE_PARTS.length)]
  const response = http.get(`${BASE_URL}/battles/${BATTLE_ID}/${part}`
    , {
      headers: { Authorization: authorization() }
      , tags: { name: 'battle-query' }
    })
  check(response, { 'battle query answered': (r) => r.status === 200 })
}
