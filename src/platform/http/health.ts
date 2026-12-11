import { Router } from 'express'
import { withTimeout } from '../timeout'
import { HttpError } from './http-error'

// What the process needs to answer: the API checks Postgres, its single
// point of failure (ADR-0002). The external services are not checked, so a
// down AI service does not mark the process unhealthy (R3).
export type CheckReady = () => Promise<void>

// So a Postgres that does not answer does not leave the check hanging.
const READY_TIMEOUT_MS = 2000

export function createHealthRouter (checkReady: CheckReady | null): Router {
  const router = Router()
  router.get('/health', async function getHealth (request, response) {
    if (checkReady !== null) {
      try {
        await withTimeout(checkReady(), READY_TIMEOUT_MS, 'The check')
      } catch (error) {
        throw new HttpError(503, 'NOT_READY', 'The service cannot answer now'
          , { cause: error })
      }
    }
    response.json({ status: 'ok' })
  })
  return router
}
