import { Router } from 'express'
import request from 'supertest'
import {
  type Authenticate
  , createAccessControl
} from '../../../../src/platform/http/access-control'
import { createApp } from '../../../../src/platform/http/app'
import { createLogger } from '../../../../src/platform/logger'
import { captureLogs } from '../log-capture'

// "admin" and "user" are the tokens of a user with and without the role.
const authenticate: Authenticate = async function authenticate (token) {
  await Promise.resolve()
  if (token !== 'admin' && token !== 'user') {
    return { status: 'invalid' }
  }
  return {
    status: 'authenticated'
    , user: {
      id: token
      , roles: token === 'admin' ? ['ADMIN'] : []
      , tokenId: 'token-1'
      , tokenExpiresAt: new Date()
    }
  }
}

function setUp (): ReturnType<typeof createApp> {
  const access = createAccessControl(authenticate)
  const router = Router()
  router.get('/open', access.authenticated, function open (request, response) {
    response.json({ id: response.locals.user?.id })
  })
  router.get('/admin', access.requireRole('ADMIN', 'MODERATOR')
    , function admin (request, response) {
      response.json({ id: response.locals.user?.id })
    })
  return createApp({
    metrics: null
    , checkReady: null
    , logger: createLogger('silent', captureLogs().destination)
    , routers: [router]
  })
}

describe('createAccessControl', function describeAccessControl () {
  it('passes the user of a valid token on', async function passesUser () {
    const response = await request(setUp()).get('/open')
      .auth('user', { type: 'bearer' })
    expect(response.body).toEqual({ id: 'user' })
  })

  it('rejects a header that is not a bearer token'
    , async function rejectsHeader () {
      const response = await request(setUp()).get('/open')
        .set('Authorization', 'Basic abc')
      expect(response.status).toBe(401)
      expect(response.body).toMatchObject({ error: { code: 'MISSING_TOKEN' } })
    })

  it('lets a user with one of the roles in', async function allowsRole () {
    const response = await request(setUp()).get('/admin')
      .auth('admin', { type: 'bearer' })
    expect(response.body).toEqual({ id: 'admin' })
  })

  it('rejects a user without the roles', async function rejectsRole () {
    const response = await request(setUp()).get('/admin')
      .auth('user', { type: 'bearer' })
    expect(response.status).toBe(403)
    expect(response.body).toMatchObject({ error: { code: 'FORBIDDEN' } })
  })

  it('authenticates before checking roles', async function authenticates () {
    const response = await request(setUp()).get('/admin')
      .auth('nobody', { type: 'bearer' })
    expect(response.status).toBe(401)
    expect(response.body).toMatchObject({ error: { code: 'INVALID_TOKEN' } })
  })
})
