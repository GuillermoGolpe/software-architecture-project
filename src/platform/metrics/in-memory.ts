import {
  type HistogramDefinition
  , type Labels
  , type MetricDefinition
  , METRIC_PREFIX
  , type Metrics
  , type StateDefinition
  , type StateReading
} from './metrics'

// The adapter of the tests: it keeps every value so a test checks a metric
// without Prometheus (R8, ADR-0009).
export interface InMemoryMetrics extends Metrics {
  count: (name: string, labels: Labels) => number
  observations: (name: string, labels: Labels) => number[]
  readState: (name: string) => Promise<StateReading[]>
}

// The labels as Prometheus writes them, which also identifies each series.
function key (labels: Labels): string {
  const pairs = Object.entries(labels).sort()
    .map(([name, value]) => `${name}="${value}"`)
  return pairs.length === 0 ? '' : `{${pairs.join(',')}}`
}

function counterLines ([name, values]: [string, Map<string, number>])
  : string[] {
  return [...values].map(function line ([labels, value]) {
    return `${METRIC_PREFIX}${name}${labels} ${value}`
  })
}

function checkLabels (definition: MetricDefinition, labels: Labels): void {
  const names = Object.keys(labels).sort()
  const expected = [...definition.labelNames].sort()
  if (names.join() !== expected.join()) {
    throw new Error(`${definition.name} takes the labels ${expected.join()}, `
      + `not ${names.join()}`)
  }
}

export function createInMemoryMetrics (): InMemoryMetrics {
  const counters = new Map<string, Map<string, number>>()
  const histograms = new Map<string, Map<string, number[]>>()
  const states = new Map<string, StateDefinition>()

  function define (definition: MetricDefinition): void {
    if (counters.has(definition.name) || histograms.has(definition.name)
      || states.has(definition.name)) {
      throw new Error(`The metric ${definition.name} is defined twice`)
    }
  }

  return {
    counter: function counter (definition) {
      define(definition)
      const values = new Map<string, number>()
      counters.set(definition.name, values)
      return {
        inc: function inc (labels) {
          checkLabels(definition, labels)
          values.set(key(labels), (values.get(key(labels)) ?? 0) + 1)
        }
      }
    }
    , histogram: function histogram (definition: HistogramDefinition) {
      define(definition)
      const values = new Map<string, number[]>()
      histograms.set(definition.name, values)
      return {
        observe: function observe (labels, seconds) {
          checkLabels(definition, labels)
          values.set(key(labels), [...values.get(key(labels)) ?? [], seconds])
        }
      }
    }
    , state: function state (definition) {
      define(definition)
      states.set(definition.name, definition)
    }
    // Only the counters: tests read histograms and states with observations
    // and readState.
    , expose: function expose () {
      const lines = [...counters].flatMap(counterLines)
      return Promise.resolve({
        contentType: 'text/plain'
        , body: lines.join('\n')
      })
    }
    , count: function count (name, labels) {
      return counters.get(name)?.get(key(labels)) ?? 0
    }
    , observations: function observations (name, labels) {
      return histograms.get(name)?.get(key(labels)) ?? []
    }
    , readState: async function readState (name) {
      const definition = states.get(name)
      if (definition === undefined) {
        throw new Error(`The state ${name} is not defined`)
      }
      return await definition.read()
    }
  }
}
