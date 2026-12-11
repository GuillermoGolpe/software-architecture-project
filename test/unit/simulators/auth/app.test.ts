import { Writable } from 'node:stream'
import request from 'supertest'
import { openAccountStore } from '../../../../src/simulators/auth/accounts'
import { generateKeyPair } from '../../../../src/simulators/shared/key-pair'
import { createAuthSimulatorApp } from '../../../../src/simulators/auth/app'
import type { RequestBehavior } from '../../../../src/simulators/shared/control'
import { createLogger } from '../../../../src/platform/logger'
import {
  createAccountsFile
  , createTestTokenIssuer
  , removeAccountsFiles
} from './fixtures'

function expectErrorCode (response: request.Response, code: string): void {
  expect(response.body).toMatchObject({ error: { code } })
}

const CREDENTIALS = { email: 'ana@example.com', password: 'secret' }
const DELAY_MS = 100

async function setUp (
  behavior: RequestBehavior = { mode: 'success', delayMs: 0 }
): Promise<ReturnType<typeof createAuthSimulatorApp>> {
  const discard = new Writable({
    write: function ignore (chunk, encoding, callback) {
      callback()
    }
  })
  return createAuthSimulatorApp({
    logger: createLogger('silent', discard)
    , accounts: await openAccountStore(await createAccountsFile())
    , issueToken: await createTestTokenIssuer(generateKeyPair().privateKeyPem)
    , control: { behavior }
  })
}

describe('auth simulator', function describeAuthSimulator () {
  afterAll(removeAccountsFiles)

  describe('in success mode', function describeSuccess () {
    it('registers an account and then completes a repeated registration'
      , async function registers () {
        const app = await setUp()
        const created = await request(app).post('/accounts').send(CREDENTIALS)
        const repeated = await request(app).post('/accounts').send(CREDENTIALS)
        expect(created.status).toBe(201)
        expect(repeated.status).toBe(200)
        expect(repeated.body).toEqual(created.body)
      })

    it('rejects a taken email with another password'
      , async function rejectsTakenEmail () {
        const app = await setUp()
        await request(app).post('/accounts').send(CREDENTIALS)
        const response = await request(app).post('/accounts')
          .send({ ...CREDENTIALS, password: 'other' })
        expect(response.status).toBe(409)
        expectErrorCode(response, 'EMAIL_ALREADY_REGISTERED')
      })

    it('logs in with the right password', async function logsIn () {
      const app = await setUp()
      await request(app).post('/accounts').send(CREDENTIALS)
      const response = await request(app).post('/sessions').send(CREDENTIALS)
      expect(response.status).toBe(200)
      expect(response.body).toEqual({ token: expect.any(String) as string })
    })

    it('rejects a wrong password', async function rejectsWrongPassword () {
      const app = await setUp()
      await request(app).post('/accounts').send(CREDENTIALS)
      const response = await request(app).post('/sessions')
        .send({ ...CREDENTIALS, password: 'wrong' })
      expect(response.status).toBe(401)
      expectErrorCode(response, 'INVALID_CREDENTIALS')
    })

    it('rejects credentials without an email', async function rejectsFormat () {
      const app = await setUp()
      const response = await request(app).post('/accounts')
        .send({ password: 'secret' })
      expect(response.status).toBe(400)
      expectErrorCode(response, 'INVALID_CREDENTIALS_FORMAT')
    })
  })

  it('rejects every request in reject mode', async function rejectMode () {
    const app = await setUp({ mode: 'reject', delayMs: 0 })
    const response = await request(app).post('/accounts').send(CREDENTIALS)
    expect(response.status).toBe(401)
    expectErrorCode(response, 'AUTH_REJECTED')
  })

  it('answers after the delay in delay mode', async function delayMode () {
    const app = await setUp({ mode: 'delay', delayMs: DELAY_MS })
    const startedAt = performance.now()
    const response = await request(app).post('/accounts').send(CREDENTIALS)
    expect(response.status).toBe(201)
    // Node may fire a timer about a millisecond early.
    expect(performance.now() - startedAt)
      .toBeGreaterThanOrEqual(DELAY_MS - 5)
  })

  it('closes the connection without answering in down mode'
    , async function downMode () {
      const app = await setUp({ mode: 'down', delayMs: 0 })
      await expect(request(app).post('/accounts').send(CREDENTIALS))
        .rejects.toThrow('socket hang up')
    })

  it('processes the request but loses the first response in duplicate mode'
    , async function duplicateMode () {
      const behavior: RequestBehavior = { mode: 'duplicate', delayMs: 0 }
      const app = await setUp(behavior)

      await expect(request(app).post('/accounts').send(CREDENTIALS))
        .rejects.toThrow('socket hang up')
      const retried = await request(app).post('/accounts').send(CREDENTIALS)

      // The first attempt created the account, so the retry finds it.
      expect(retried.status).toBe(200)
      behavior.mode = 'success'
      const login = await request(app).post('/sessions').send(CREDENTIALS)
      expect(login.status).toBe(200)
    })

  describe('control', function describeControl () {
    it('changes the mode and reports it', async function changesMode () {
      const app = await setUp()
      const changed = await request(app).put('/control/mode')
        .send({ mode: 'reject', delayMs: 0 })
      const current = await request(app).get('/control/mode')
      const login = await request(app).post('/sessions').send(CREDENTIALS)
      expect(changed.status).toBe(200)
      expect(current.body).toEqual({ mode: 'reject', delayMs: 0 })
      expect(login.status).toBe(401)
    })

    it('rejects an invalid mode', async function rejectsInvalidMode () {
      const app = await setUp()
      const response = await request(app).put('/control/mode')
        .send({ mode: 'broken', delayMs: 0 })
      expect(response.status).toBe(400)
      expectErrorCode(response, 'INVALID_BEHAVIOR')
    })

    it('is not affected by the mode', async function controlAlwaysAnswers () {
      const app = await setUp({ mode: 'down', delayMs: 0 })
      const response = await request(app).get('/control/mode')
      expect(response.status).toBe(200)
    })
  })
})
