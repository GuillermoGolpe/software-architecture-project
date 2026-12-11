// The metrics of R7 (ADR-0009). Modules and processes only see this
// interface; prom-client stays in the adapter of this folder.

// The labels of a metric, like { type: 'registered' }. Each label is a
// series of its own in Prometheus.
export type Labels = Record<string, string>

export interface MetricDefinition {
  // Prefixed with auramax_ by the adapter.
  name: string
  help: string
  labelNames: readonly string[]
}

// What happens: counted in memory of the process where it happens.
export interface Counter {
  inc: (labels: Labels) => void
}

export interface Histogram {
  observe: (labels: Labels, seconds: number) => void
}

export interface HistogramDefinition extends MetricDefinition {
  // Upper bounds of the buckets, in seconds.
  buckets: readonly number[]
}

export interface StateReading {
  labels: Labels
  value: number
}

// What is a state: read when Prometheus asks, from Postgres or the queue.
export interface StateDefinition extends MetricDefinition {
  read: () => Promise<StateReading[]>
}

export interface Exposition {
  contentType: string
  body: string
}

export interface Metrics {
  counter: (definition: MetricDefinition) => Counter
  histogram: (definition: HistogramDefinition) => Histogram
  state: (definition: StateDefinition) => void
  // The text that /metrics answers.
  expose: () => Promise<Exposition>
}

export const METRIC_PREFIX = 'auramax_'
