// The normal load of R1: a ramp up to 200 rolls per minute and then that
// load for a long time (soak), to see that nothing degrades.
import {
  checkNoneLost
  , registerRoll
  , startRun
  , SUMMARY_TREND_STATS
  , TEARDOWN_TIMEOUT
  , THRESHOLDS
} from './rolls.js'

export const options = {
  scenarios: {
    normal: {
      executor: 'ramping-arrival-rate'
      , startRate: 0
      , timeUnit: '1m'
      , preAllocatedVUs: 10
      , maxVUs: 50
      , stages: [
        { target: 200, duration: '2m' }
        , { target: 200, duration: '30m' }
      ]
    }
  }
  , thresholds: THRESHOLDS
  , summaryTrendStats: SUMMARY_TREND_STATS
  , teardownTimeout: TEARDOWN_TIMEOUT
}

export const setup = startRun
export const teardown = checkNoneLost

export default function normal (run) {
  registerRoll(run.testId)
}
