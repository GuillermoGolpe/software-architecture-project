import request from 'supertest'
import type {
  AccountCreation
  , AuthService
  , VerifyToken
} from '../../../../../../src/modules/users/application/ports'
import {
  ExternalServiceUnavailableError
} from '../../../../../../src/platform/external-service'
import { createFixedAuthService } from '../../in-memory-adapters'
import { createUsersApp } from '../../users-app'

const SUB = 'sub-1'
const TOKEN = `${SUB}.token-1`
const REGISTRATION = {
  email: 'ana@example.com'
  , password: 'secret'
  , passwordConfirmation: 'secret'
}
const CREDENTIALS = { email: 'ana@example.com', password: 'secret' }

// Tokens look like "<sub>.<token id>"; "expired" and anything else stand
// for an expired and an invalid token. Real signatures are tested with the
// JWT verifier.
const verifyToken: VerifyToken = async function verifyToken (token) {
  await Promise.resolve()
  if (token === 'expired') {
    return { status: 'expired' }
  }
  const [subject, tokenId] = token.split('.')
  if (tokenId === undefined) {
    return { status: 'invalid' }
  }
  return { status: 'valid', subject, tokenId, expiresAt: new Date() }
}

// Gives each new account its own sub: sub-1, sub-2 and so on.
function createSequentialAuthService (): AuthService {
  let accounts = 0
  return {
    createAccount: async function createAccount () {
      await Promise.resolve()
      accounts++
      return { status: 'created', sub: `sub-${accounts}` }
    }
    , createSession: async function createSession () {
      await Promise.resolve()
      return { status: 'created', token: TOKEN }
    }
  }
}

function setUp (authService: AuthService = createFixedAuthService(
  { status: 'created', sub: SUB }
  , { status: 'created', token: TOKEN }
)): ReturnType<typeof createUsersApp> {
  return createUsersApp(authService, verifyToken)
}

function expectError (
  response: request.Response
  , status: number
  , code: string
): void {
  expect(response.status).toBe(status)
  expect(response.body).toMatchObject({ error: { code } })
}

describe('POST /users', function describeRegister () {
  it('registers the first user as Admin', async function registers () {
    const response = await request(setUp()).post('/users').send(REGISTRATION)
    expect(response.status).toBe(201)
    expect(response.body).toEqual({
      id: expect.any(String) as string
      , email: 'ana@example.com'
      , roles: ['ADMIN']
    })
  })

  it('rejects a body without an email', async function rejectsBody () {
    const response = await request(setUp()).post('/users')
      .send({ ...REGISTRATION, email: 'no-at-sign' })
    expectError(response, 400, 'INVALID_REGISTRATION')
  })

  it('rejects a confirmation that differs', async function rejectsMismatch () {
    const response = await request(setUp()).post('/users')
      .send({ ...REGISTRATION, passwordConfirmation: 'other' })
    expectError(response, 400, 'PASSWORD_MISMATCH')
  })

  it('rejects a repeated email', async function rejectsRepeatedEmail () {
    const app = setUp()
    await request(app).post('/users').send(REGISTRATION)
    const response = await request(app).post('/users').send(REGISTRATION)
    expectError(response, 409, 'EMAIL_ALREADY_REGISTERED')
  })

  it.each<[AccountCreation['status'], number, string]>([
    ['conflict', 409, 'EMAIL_ALREADY_REGISTERED']
    , ['rejected', 502, 'AUTH_SERVICE_REJECTED']
  ])('translates a %s answer of the service'
    , async function translatesAnswer (status, httpStatus, code) {
      const answer = { status } as AccountCreation
      const response = await request(setUp(createFixedAuthService(answer)))
        .post('/users').send(REGISTRATION)
      expectError(response, httpStatus, code)
    })

  it('answers 503 when the service is unavailable'
    , async function answersUnavailable () {
      async function unavailable (): Promise<never> {
        await Promise.resolve()
        throw new ExternalServiceUnavailableError('auth')
      }
      const response = await request(setUp({
        createAccount: unavailable
        , createSession: unavailable
      })).post('/users').send(REGISTRATION)
      expectError(response, 503, 'AUTH_SERVICE_UNAVAILABLE')
    })
})

describe('sessions', function describeSessions () {
  it('logs in, reads the current user and logs out'
    , async function fullSession () {
      const app = setUp()
      await request(app).post('/users').send(REGISTRATION)

      const login = await request(app).post('/sessions').send(CREDENTIALS)
      const me = await request(app).get('/users/me').auth(TOKEN
        , { type: 'bearer' })
      const logout = await request(app).delete('/sessions/current')
        .auth(TOKEN, { type: 'bearer' })
      const afterLogout = await request(app).get('/users/me')
        .auth(TOKEN, { type: 'bearer' })
      const repeatedLogout = await request(app).delete('/sessions/current')
        .auth(TOKEN, { type: 'bearer' })

      expect(login.status).toBe(201)
      expect(login.body).toEqual({ token: TOKEN })
      expect(me.body).toMatchObject({ email: 'ana@example.com'
        , roles: ['ADMIN'] })
      expect(logout.status).toBe(204)
      expectError(afterLogout, 401, 'TOKEN_REVOKED')
      expectError(repeatedLogout, 401, 'TOKEN_REVOKED')
    })

  it('rejects wrong credentials', async function rejectsCredentials () {
    const app = setUp(createFixedAuthService({ status: 'created', sub: SUB }
      , { status: 'invalid-credentials' }))
    const response = await request(app).post('/sessions').send(CREDENTIALS)
    expectError(response, 401, 'INVALID_CREDENTIALS')
  })

  it.each([
    ['without a password', { email: 'ana@example.com' }]
    , ['with an empty password', { email: 'ana@example.com', password: '' }]
    , ['without a valid email', { email: 'ana', password: 'secret' }]
  ])('rejects a login %s', async function rejectsLogin (description, body) {
    const response = await request(setUp()).post('/sessions').send(body)
    expectError(response, 400, 'INVALID_LOGIN')
  })

  it.each([
    ['no token', null, 'MISSING_TOKEN']
    , ['an invalid token', 'garbage', 'INVALID_TOKEN']
    , ['an expired token', 'expired', 'TOKEN_EXPIRED']
    , ['the token of an unknown user', 'nobody.token-1', 'INVALID_TOKEN']
  ])('rejects a request with %s'
    , async function rejectsToken (description, token, code) {
      const call = request(setUp()).get('/users/me')
      const response = token === null
        ? await call
        : await call.auth(token, { type: 'bearer' })
      expectError(response, 401, code)
    })
})

describe('role management routes', function describeRoleRoutes () {
  // The first registered user is the Admin; the second, a plain user.
  async function setUpUsers (): Promise<{
    app: ReturnType<typeof setUp>
    userId: string
  }> {
    const app = setUp(createSequentialAuthService())
    await request(app).post('/users').send(REGISTRATION)
    const second = await request(app).post('/users')
      .send({ ...REGISTRATION, email: 'bob@example.com' })
    return { app, userId: (second.body as { id: string }).id }
  }

  it('lets the Admin assign and remove a role', async function adminChanges () {
    const { app, userId } = await setUpUsers()
    const path = `/users/${userId}/roles/ORGANIZER`
    const assigned = await request(app).put(path)
      .auth('sub-1.token-1', { type: 'bearer' })
    const removed = await request(app).delete(path)
      .auth('sub-1.token-1', { type: 'bearer' })
    expect(assigned.status).toBe(204)
    expect(removed.status).toBe(204)
  })

  it('rejects a user who is not Admin', async function rejectsNonAdmin () {
    const { app, userId } = await setUpUsers()
    const response = await request(app).put(`/users/${userId}/roles/ADMIN`)
      .auth('sub-2.token-1', { type: 'bearer' })
    expectError(response, 403, 'FORBIDDEN')
  })

  it.each([
    ['the Farmer role', 'FARMER', 400, 'ROLE_NOT_ASSIGNABLE']
    , ['an unknown role', 'KING', 400, 'INVALID_ROLE']
  ])('rejects %s', async function rejectsRole (description, role, status
    , code) {
    const { app, userId } = await setUpUsers()
    const response = await request(app).put(`/users/${userId}/roles/${role}`)
      .auth('sub-1.token-1', { type: 'bearer' })
    expectError(response, status, code)
  })

  it('rejects a malformed user id', async function rejectsUserId () {
    const { app } = await setUpUsers()
    const response = await request(app).put('/users/not-an-id/roles/ADMIN')
      .auth('sub-1.token-1', { type: 'bearer' })
    expectError(response, 404, 'USER_NOT_FOUND')
  })
})
