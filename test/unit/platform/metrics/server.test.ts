import type { AddressInfo } from 'node:net'
import { createLogger } from '../../../../src/platform/logger'
import {
  createInMemoryMetrics
} from '../../../../src/platform/metrics/in-memory'
import {
  metricsPort
  , startMetricsServer
} from '../../../../src/platform/metrics/server'
import { captureLogs } from '../log-capture'

describe('metricsPort', function describeMetricsPort () {
  it('adds the PM2 instance to the base port', function addsInstance () {
    expect(metricsPort(9100, { NODE_APP_INSTANCE: '2' })).toBe(9102)
  })

  it('uses the base port outside PM2', function usesBase () {
    expect(metricsPort(9100, {})).toBe(9100)
  })

  it('fails with an instance that is not a number', function failsInvalid () {
    expect(function readPort () {
      metricsPort(9100, { NODE_APP_INSTANCE: 'one' })
    }).toThrow('Invalid NODE_APP_INSTANCE: one')
  })
})

describe('startMetricsServer', function describeServer () {
  interface Running { url: string, close: () => void }

  async function start (fail = false): Promise<Running> {
    const metrics = createInMemoryMetrics()
    metrics.counter({
      name: 'rolls_total', help: 'Rolls', labelNames: ['type']
    })
      .inc({ type: 'registered' })
    if (fail) {
      metrics.expose = function expose () {
        return Promise.reject(new Error('Postgres is down'))
      }
    }
    const server = startMetricsServer({
      metrics
      , port: 0
      , host: '127.0.0.1'
      , logger: createLogger('silent', captureLogs().destination)
    })
    await new Promise(function listening (resolve) {
      server.once('listening', resolve)
    })
    const { port } = server.address() as AddressInfo
    return { url: `http://127.0.0.1:${port}`, close: () => server.close() }
  }

  it('answers /metrics', async function answers () {
    const server = await start()
    const response = await fetch(`${server.url}/metrics`)
    server.close()

    expect(response.status).toBe(200)
    expect(await response.text())
      .toContain('auramax_rolls_total{type="registered"} 1')
  })

  it('answers 404 elsewhere', async function notFound () {
    const server = await start()
    const response = await fetch(`${server.url}/other`)
    server.close()

    expect(response.status).toBe(404)
  })

  it('answers 500 when the metrics cannot be read', async function fails () {
    const server = await start(true)
    const response = await fetch(`${server.url}/metrics`)
    server.close()

    expect(response.status).toBe(500)
  })
})
