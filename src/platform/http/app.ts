import express, { type Express, type Router } from 'express'
import type { Logger } from '../logger'
import type { Metrics } from '../metrics/metrics'
import { handleError, notFound } from './error-handler'
import { type CheckReady, createHealthRouter } from './health'
import { createRequestLogger } from './request-logger'

export interface AppOptions {
  logger: Logger
  // Module routes come from the entry point: platform/ never imports a
  // module (ADR-0001).
  routers: Router[]
  // The time of each answer goes to the metrics, when given (ADR-0009).
  metrics: Metrics | null
  // What /health checks besides the process answering, or null for nothing.
  checkReady: CheckReady | null
}

// Builds the app without listening, so tests use it through supertest.
export function createApp (
  { logger, routers, metrics, checkReady }: AppOptions
): Express {
  const app = express()
  app.disable('x-powered-by')
  app.use(createRequestLogger(logger, metrics))
  app.use(express.json())
  app.use(createHealthRouter(checkReady))
  for (const router of routers) {
    app.use(router)
  }
  app.use(notFound)
  app.use(handleError)
  return app
}
