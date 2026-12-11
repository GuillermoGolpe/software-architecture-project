import {
  collectDefaultMetrics
  , Counter as PromCounter
  , Gauge
  , Histogram as PromHistogram
  , Registry
} from 'prom-client'
import type { Logger } from '../logger'
import {
  type Counter
  , type Histogram
  , type HistogramDefinition
  , type MetricDefinition
  , METRIC_PREFIX
  , type Metrics
  , type StateDefinition
} from './metrics'

export interface PrometheusMetricsOptions {
  // CPU, memory and event loop of the process, which prom-client measures
  // by itself (features/stage-9-metrics.md).
  processMetrics: boolean
  logger: Logger
}

// The adapter of the running processes. Each process has its own registry,
// which /metrics exposes and Prometheus collects (ADR-0009).
export function createPrometheusMetrics (
  options: PrometheusMetricsOptions
): Metrics {
  const registry = new Registry()
  if (options.processMetrics) {
    collectDefaultMetrics({ register: registry, prefix: METRIC_PREFIX })
  }

  function settings (definition: MetricDefinition): {
    name: string
    help: string
    labelNames: string[]
    registers: Registry[]
  } {
    return {
      name: `${METRIC_PREFIX}${definition.name}`
      , help: definition.help
      , labelNames: [...definition.labelNames]
      , registers: [registry]
    }
  }

  return {
    counter: function counter (definition): Counter {
      const metric = new PromCounter(settings(definition))
      return {
        inc: function inc (labels) {
          metric.inc(labels)
        }
      }
    }
    , histogram: function histogram (
      definition: HistogramDefinition
    ): Histogram {
      const metric = new PromHistogram({
        ...settings(definition)
        , buckets: [...definition.buckets]
      })
      return {
        observe: function observe (labels, seconds) {
          metric.observe(labels, seconds)
        }
      }
    }
    , state: function state (definition: StateDefinition) {
      const metric: Gauge = new Gauge({
        ...settings(definition)
        // A state that cannot be read (for example, Postgres down) is left
        // empty in this scrape, and the rest of the metrics still go out.
        , collect: async function collect () {
          metric.reset()
          try {
            for (const reading of await definition.read()) {
              metric.set(reading.labels, reading.value)
            }
          } catch (error) {
            options.logger.warn({ error, metric: definition.name }
              , 'A state metric could not be read')
          }
        }
      })
    }
    , expose: async function expose () {
      return {
        contentType: registry.contentType
        , body: await registry.metrics()
      }
    }
  }
}
