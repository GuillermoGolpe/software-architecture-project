import { randomUUID } from 'node:crypto'
import type { RequestHandler } from 'express'
import type { Logger } from '../logger'
import type { Histogram, Metrics } from '../metrics/metrics'

const SERVER_ERROR = 500
const CLIENT_ERROR = 400

// The time of each answer by route, to watch the 500 ms of R1 under load
// (features/stage-9-metrics.md). The route is the pattern, like
// /battles/:battleId/rolls, so ids do not make a series each.
function createRequestDuration (metrics: Metrics): Histogram {
  return metrics.histogram({
    name: 'http_request_seconds'
    , help: 'Time to answer each request of the API'
    , labelNames: ['method', 'route', 'status']
    , buckets: [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5]
  })
}

// One log line per request, written when the response finishes, with an id
// that the client also gets back to report problems (AGENTS.md, R7).
export function createRequestLogger (
  logger: Logger
  , metrics: Metrics | null = null
): RequestHandler {
  const duration = metrics === null ? null : createRequestDuration(metrics)
  return function logRequest (request, response, next) {
    const requestId = randomUUID()
    // Read now: a router mounted under a prefix rewrites it while routing.
    const path = request.path
    const startedAt = performance.now()
    response.setHeader('X-Request-Id', requestId)
    response.locals.requestId = requestId
    response.on('finish', function logResponse () {
      const fields = {
        requestId
        , method: request.method
        , path
        , statusCode: response.statusCode
        , durationMs: Math.round(performance.now() - startedAt)
        , error: response.locals.error
      }
      duration?.observe({
        method: request.method
        , route: routeOf(request)
        , status: String(response.statusCode)
      }, (performance.now() - startedAt) / 1000)
      if (response.statusCode >= SERVER_ERROR) {
        logger.error(fields, 'Request failed')
      } else if (response.statusCode >= CLIENT_ERROR) {
        logger.warn(fields, 'Request rejected')
      } else {
        logger.info(fields, 'Request completed')
      }
    })
    next()
  }
}

// The pattern of the route that answered, or unmatched for a 404.
function routeOf (request: Parameters<RequestHandler>[0]): string {
  const route: unknown = request.route
  if (typeof route !== 'object' || route === null || !('path' in route)
    || typeof route.path !== 'string') {
    return 'unmatched'
  }
  return `${request.baseUrl}${route.path}`
}
