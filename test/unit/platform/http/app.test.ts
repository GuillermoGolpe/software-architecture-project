import { Router } from 'express'
import request from 'supertest'
import { createApp } from '../../../../src/platform/http/app'
import { HttpError } from '../../../../src/platform/http/http-error'
import { createLogger } from '../../../../src/platform/logger'
import {
  createInMemoryMetrics
} from '../../../../src/platform/metrics/in-memory'
import { captureLogs, type LogLine } from '../log-capture'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

function createFailingRouter (): Router {
  const router = Router()
  router.get('/sync-failure', function failSync () {
    throw new Error('boom')
  })
  router.get('/async-failure', async function failAsync () {
    await Promise.resolve()
    throw new Error('boom')
  })
  router.get('/http-error', function failWithHttpError () {
    throw new HttpError(409, 'BATTLE_NOT_ACTIVE', 'The battle is not active')
  })
  return router
}

function setUp (): { app: ReturnType<typeof createApp>, lines: LogLine[] } {
  const { destination, lines } = captureLogs()
  const logger = createLogger('info', destination)
  const app = createApp({
    metrics: null
    , checkReady: null
    , logger, routers: [createFailingRouter()] })
  return { app, lines }
}

describe('createApp', function describeCreateApp () {
  it('answers the health check', async function answersHealth () {
    const { app } = setUp()
    const response = await request(app).get('/health')
    expect(response.status).toBe(200)
    expect(response.body).toEqual({ status: 'ok' })
  })

  it('answers 503 NOT_READY when its check fails, and logs why'
    , async function answersNotReady () {
      const { destination, lines } = captureLogs()
      const app = createApp({ metrics: null, routers: []
        , logger: createLogger('info', destination)
        , checkReady: async function failCheck () {
          await Promise.reject(new Error('database down'))
        } })

      const response = await request(app).get('/health')

      expect(response.status).toBe(503)
      expect(response.body).toMatchObject({ error: { code: 'NOT_READY' } })
      expect(JSON.stringify(response.body)).not.toContain('database down')
      expect(JSON.stringify(lines)).toContain('database down')
    })

  it('answers ok when its check passes', async function answersReady () {
    const checks: string[] = []
    const app = createApp({ metrics: null, routers: []
      , logger: createLogger('silent')
      , checkReady: async function passCheck () {
        checks.push('checked')
        await Promise.resolve()
      } })

    expect((await request(app).get('/health')).body).toEqual({ status: 'ok' })
    expect(checks).toEqual(['checked'])
  })

  it('logs each request with its id', async function logsRequest () {
    const { app, lines } = setUp()
    const response = await request(app).get('/health')
    const requestId = response.headers['x-request-id']
    expect(requestId).toMatch(UUID)
    expect(lines).toEqual([expect.objectContaining({
      level: 'info'
      , requestId
      , method: 'GET'
      , path: '/health'
      , statusCode: 200
      , durationMs: expect.any(Number) as number
    })])
  })

  it('rejects an unknown route', async function rejectsUnknownRoute () {
    const { app, lines } = setUp()
    const response = await request(app).get('/missing')
    expect(response.status).toBe(404)
    expect(response.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Route GET /missing not found' }
    })
    expect(lines[0]).toMatchObject({ level: 'warn', statusCode: 404 })
  })

  it('rejects a body that is not JSON', async function rejectsInvalidJson () {
    const { app } = setUp()
    const response = await request(app)
      .post('/health')
      .set('Content-Type', 'application/json')
      .send('{')
    expect(response.status).toBe(400)
    expect(response.body).toMatchObject({ error: { code: 'INVALID_JSON' } })
  })

  it('answers an HttpError with its status and code'
    , async function answersHttpError () {
      const { app } = setUp()
      const response = await request(app).get('/http-error')
      expect(response.status).toBe(409)
      expect(response.body).toEqual({
        error: {
          code: 'BATTLE_NOT_ACTIVE'
          , message: 'The battle is not active'
        }
      })
    })

  it.each(['/sync-failure', '/async-failure'])(
    'hides the details of an unexpected error in %s'
    , async function hidesUnexpectedError (path) {
      const { app, lines } = setUp()
      const response = await request(app).get(path)
      expect(response.status).toBe(500)
      expect(response.body).toEqual({
        error: { code: 'INTERNAL_ERROR', message: 'Unexpected error' }
      })
      expect(lines[0]).toMatchObject({
        level: 'error'
        , statusCode: 500
        , error: { message: 'boom' }
      })
    }
  )
})

describe('the time of each answer', function describeDuration () {
  it('is kept by the pattern of the route, not by its ids (ADR-0009)'
    , async function keepsByRoute () {
      const metrics = createInMemoryMetrics()
      const router = Router()
      router.get('/battles/:battleId', function answer (req, res) {
        res.json({})
      })
      const app = createApp({ logger: createLogger('silent'), routers: [router]
        , metrics, checkReady: null })
      await request(app).get('/battles/1')
      await request(app).get('/battles/2')
      await request(app).get('/missing')

      expect(metrics.observations('http_request_seconds'
        , { method: 'GET', route: '/battles/:battleId', status: '200' }))
        .toHaveLength(2)
      expect(metrics.observations('http_request_seconds'
        , { method: 'GET', route: 'unmatched', status: '404' }))
        .toHaveLength(1)
    })
})
