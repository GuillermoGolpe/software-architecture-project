import type { Metrics } from '../../../../platform/metrics/metrics'
import type { ScoringMeasures } from '../../application/ports'

// The notices of evaluated rolls the scoring worker processed, how long each
// one took and how long it waited before (R7, ADR-0009).
export function createScoringMeasures (metrics: Metrics): ScoringMeasures {
  const processed = metrics.counter({
    name: 'aura_events_total'
    , help: 'Evaluated rolls processed, by outcome (created or repeated) and '
      + 'by whether a rule of the battle matched (matched or none)'
    , labelNames: ['outcome', 'rule']
  })
  const duration = metrics.histogram({
    name: 'aura_event_seconds'
    , help: 'Time to process an evaluated roll into its Aura Event and score'
    , labelNames: []
    , buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5]
  })

  // From seconds to hours: a peak or a stopped worker makes the notices wait
  // (features/stage-6-ranking-lag.md).
  const lag = metrics.histogram({
    name: 'ranking_lag_seconds'
    , help: 'Time from the notice of an evaluated roll to its Aura Event, '
      + 'which the rankings show at once'
    , labelNames: []
    , buckets: [0.1, 0.5, 1, 2.5, 5, 10, 30, 60, 300, 1800, 7200]
  })

  return {
    processed: function countProcessed (outcome, ruleMatched) {
      processed.inc({ outcome
        , rule: outcome === 'created' && ruleMatched ? 'matched' : 'none' })
    }
    , duration: function observeDuration (seconds) {
      duration.observe({}, seconds)
    }
    , lag: function observeLag (seconds) {
      lag.observe({}, seconds)
    }
  }
}
