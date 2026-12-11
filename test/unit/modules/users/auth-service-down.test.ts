import request from 'supertest'
import {
  createHttpAuthService
} from '../../../../src/modules/users/adapters/auth/http-auth-service'
import {
  createTokenVerifier
} from '../../../../src/modules/users/adapters/auth/jwt-verifier'
import {
  createExternalServiceClient
} from '../../../../src/platform/external-service'
import { createLogger } from '../../../../src/platform/logger'
import type { RequestControl } from '../../../../src/simulators/shared/control'
import { captureLogs } from '../../platform/log-capture'
import { AUDIENCE, ISSUER } from '../../simulators/auth/fixtures'
import {
  startSimulator
  , stopSimulators
} from '../../simulators/auth/running-simulator'
import { createUsersApp } from './users-app'

const POLICY = {
  timeoutMs: 1000
  , retries: 1
  , retryDelayMs: 1
  , failureThreshold: 1
  , openMs: 60_000
}

const CREDENTIALS = { email: 'ana@example.com', password: 'secret' }

describe('with the authentication service down (R3, ADR-0003)'
  , function describeServiceDown () {
    afterAll(stopSimulators)

    it('keeps an open session working and fails new logins fast'
      , async function keepsSessions () {
        const control: RequestControl = {
          behavior: { mode: 'success', delayMs: 0 }
        }
        const simulator = await startSimulator(control)
        const app = createUsersApp(
          createHttpAuthService(simulator.url, createExternalServiceClient(
            'auth', POLICY, createLogger('silent', captureLogs().destination)))
          , await createTokenVerifier({
            publicKeyPem: simulator.publicKeyPem
            , issuer: ISSUER
            , audience: AUDIENCE
          }))
        await request(app).post('/users')
          .send({ ...CREDENTIALS, passwordConfirmation: CREDENTIALS.password })
        const login = await request(app).post('/sessions').send(CREDENTIALS)
        const token = (login.body as { token: string }).token

        control.behavior = { mode: 'down', delayMs: 0 }

        const me = await request(app).get('/users/me')
          .auth(token, { type: 'bearer' })
        expect(me.status).toBe(200)
        const firstLogin = await request(app).post('/sessions')
          .send(CREDENTIALS)
        expect(firstLogin.status).toBe(503)
        const startedAt = performance.now()
        const secondLogin = await request(app).post('/sessions')
          .send(CREDENTIALS)
        expect(secondLogin.status).toBe(503)
        // The open circuit answers without calling, so without the timeout.
        expect(performance.now() - startedAt).toBeLessThan(POLICY.timeoutMs)
      })
  })
