// The normal load of R1 in two minutes, for the video: a ramp up to 200
// rolls per minute and then that load.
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
    demo: {
      executor: 'ramping-arrival-rate'
      , startRate: 0
      , timeUnit: '1m'
      , preAllocatedVUs: 10
      , maxVUs: 50
      , stages: [
        { target: 200, duration: '30s' }
        , { target: 200, duration: '1m30s' }
      ]
    }
  }
  , thresholds: THRESHOLDS
  , summaryTrendStats: SUMMARY_TREND_STATS
  , teardownTimeout: TEARDOWN_TIMEOUT
}

export const setup = startRun
export const teardown = checkNoneLost

export default function demo (run) {
  registerRoll(run.testId)
}
