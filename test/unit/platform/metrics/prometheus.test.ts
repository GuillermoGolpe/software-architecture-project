import { createLogger } from '../../../../src/platform/logger'
import {
  createPrometheusMetrics
} from '../../../../src/platform/metrics/prometheus'
import { captureLogs, type LogCapture } from '../log-capture'

function create (processMetrics: boolean, logs: LogCapture = captureLogs())
  : ReturnType<typeof createPrometheusMetrics> {
  return createPrometheusMetrics({
    processMetrics
    , logger: createLogger('warn', logs.destination)
  })
}

describe('Prometheus metrics', function describePrometheus () {
  it('exposes counters and histograms with the auramax_ prefix'
    , async function exposesFacts () {
      const metrics = create(false)
      metrics.counter({
        name: 'rolls_total', help: 'Rolls', labelNames: ['type']
      })
        .inc({ type: 'registered' })
      metrics.histogram({
        name: 'evaluation_seconds', help: 'Evaluation', labelNames: ['type']
        , buckets: [1, 5]
      }).observe({ type: 'ai-call' }, 2)

      const { body, contentType } = await metrics.expose()

      expect(contentType).toContain('text/plain')
      expect(body).toContain('auramax_rolls_total{type="registered"} 1')
      expect(body).toContain(
        'auramax_evaluation_seconds_bucket{le="5",type="ai-call"} 1')
    })

  it('reads the states on every exposition', async function readsStates () {
    const metrics = create(false)
    const readings = [[{ labels: { waiting: 'ai' }, value: 3 }], []]
    metrics.state({
      name: 'rolls_pending', help: 'Pending', labelNames: ['waiting']
      , read: function read () {
        return Promise.resolve(readings.shift() ?? [])
      }
    })

    expect((await metrics.expose()).body)
      .toContain('auramax_rolls_pending{waiting="ai"} 3')
    // A value that is gone is not left behind from the last reading.
    expect((await metrics.expose()).body)
      .not.toContain('auramax_rolls_pending{waiting="ai"}')
  })

  it('adds the metrics of the process when asked', async function process () {
    const metrics = create(true)

    expect((await metrics.expose()).body)
      .toContain('auramax_process_cpu_seconds_total')
  })

  it('leaves out a state that cannot be read, and logs it'
    , async function skipsFailedState () {
      const logs = captureLogs()
      const metrics = create(false, logs)
      metrics.counter({
        name: 'rolls_total', help: 'Rolls', labelNames: ['type']
      }).inc({ type: 'registered' })
      metrics.state({
        name: 'rolls_pending', help: 'Pending', labelNames: []
        , read: function read () {
          return Promise.reject(new Error('Postgres is down'))
        }
      })

      const { body } = await metrics.expose()

      expect(body).toContain('auramax_rolls_total{type="registered"} 1')
      expect(logs.lines).toContainEqual(expect.objectContaining({
        level: 'warn', metric: 'rolls_pending'
      }))
    })
})
