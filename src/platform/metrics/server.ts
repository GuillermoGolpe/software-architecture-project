import { createServer, type Server } from 'node:http'
import { integer, readVariable } from '../config'
import type { Logger } from '../logger'
import type { Metrics } from './metrics'
import { createPrometheusMetrics } from './prometheus'

const HTTP_OK = 200
const HTTP_NOT_FOUND = 404
const HTTP_SERVER_ERROR = 500

// Each instance of a process in PM2 takes the base port plus its number, so
// Prometheus can ask each one (ADR-0009). Outside PM2 there is no number.
export function metricsPort (
  basePort: number
  , env: NodeJS.ProcessEnv
): number {
  if (env.NODE_APP_INSTANCE === undefined) {
    return basePort
  }
  return basePort + readVariable(env, 'NODE_APP_INSTANCE', integer(0))
}

export interface MetricsServerOptions {
  metrics: Metrics
  port: number
  // Only this machine: Prometheus runs with the network of the host.
  host: string
  logger: Logger
}

// /metrics on its own port, apart from the API, so the processes without an
// HTTP server expose theirs the same way. It is plain node:http and not
// Express on purpose: it answers Prometheus in its own text format, not the
// REST API, so it has no routes, no JSON errors and no request log.
export function startMetricsServer (options: MetricsServerOptions): Server {
  const { metrics, port, host, logger } = options
  const server = createServer(function answer (request, response) {
    if (request.method !== 'GET' || request.url !== '/metrics') {
      response.writeHead(HTTP_NOT_FOUND).end()
      return
    }
    metrics.expose().then(function send (exposition) {
      response.writeHead(HTTP_OK, { 'content-type': exposition.contentType })
      response.end(exposition.body)
    }).catch(function fail (error: unknown) {
      // Reading the metrics failed as a whole; the process keeps working.
      logger.error({ error }, 'Metrics could not be read')
      response.writeHead(HTTP_SERVER_ERROR).end()
    })
  })
  server.on('error', function onError (error) {
    logger.error({ error, port }, 'Metrics failed to listen')
  })
  server.listen(port, host, function onListen () {
    logger.info({ port }, 'Metrics listening')
  })
  return server
}

// The metrics of a process apart from the API (ADR-0009), with the metrics
// of Node, on the port of its instance and only for this machine.
export function startProcessMetrics (
  basePort: number
  , logger: Logger
): { metrics: Metrics, metricsServer: Server } {
  const metrics = createPrometheusMetrics({ processMetrics: true, logger })
  const metricsServer = startMetricsServer({
    metrics
    , port: metricsPort(basePort, process.env)
    , host: '127.0.0.1'
    , logger
  })
  return { metrics, metricsServer }
}
