import { randomUUID } from 'node:crypto'
import request from 'supertest'
import {
  createPurchasesRouter
} from '../../../../../../src/modules/skills/adapters/http/purchases-router'
import type {
  PaymentNotice
} from '../../../../../../src/modules/skills/application/ports'
import {
  createPurchases
} from '../../../../../../src/modules/skills/application/purchases'
import {
  ExternalServiceUnavailableError
} from '../../../../../../src/platform/external-service'
import {
  type AuthenticatedUser
  , createAccessControl
} from '../../../../../../src/platform/http/access-control'
import { createApp } from '../../../../../../src/platform/http/app'
import type { NoticeVerification } from '../../../../../../src/platform/jwt'
import { createLogger } from '../../../../../../src/platform/logger'
import {
  createInMemoryGateway
  , createInMemoryPurchaseRepository
  , createInMemorySkillRepository
  , type InMemoryGateway
} from '../../in-memory-adapters'

function user (roles: string[]): AuthenticatedUser {
  return {
    id: randomUUID()
    , roles
    , tokenId: randomUUID()
    , tokenExpiresAt: new Date(Date.now() + 60_000)
  }
}

// Each user's token is its id, so a test logs in as anyone.
const FARMER = user(['FARMER'])
const OTHER_FARMER = user(['FARMER'])
const ADMIN = user(['ADMIN'])

interface TestApp {
  app: ReturnType<typeof createApp>
  gateway: InMemoryGateway
  skillId: string
  // The notices the verifier lets through, by token.
  notices: Map<string, NoticeVerification<PaymentNotice>>
}

async function setUp (): Promise<TestApp> {
  const skills = createInMemorySkillRepository()
  const created = await skills.create({
    name: 'Double Aura'
    , description: 'Duplica'
    , price: 500
    , validFrom: new Date('2026-01-01T00:00:00.000Z')
    , validUntil: null
    , effect: 'MULTIPLY'
    , effectValue: 2
    , conditions: { category: null, impact: null, magnitude: null }
    , consumable: true
  }, { adminId: ADMIN.id, requestId: null })
  if (created.status !== 'created') {
    throw new Error('The Skill was not created')
  }
  const purchases = createInMemoryPurchaseRepository()
  const gateway = createInMemoryGateway()
  const notices = new Map<string, NoticeVerification<PaymentNotice>>()
  const access = createAccessControl(async function authenticate (token) {
    await Promise.resolve()
    const found = [FARMER, OTHER_FARMER, ADMIN].find(({ id }) => id === token)
    return found === undefined
      ? { status: 'invalid' }
      : { status: 'authenticated', user: found }
  })
  const app = createApp({
    logger: createLogger('silent')
    , metrics: null
    , checkReady: null
    , routers: [createPurchasesRouter({
      purchases: createPurchases({
        purchases
        , skills
        , gateway
        , verifyNotice: async function verify (token) {
          await Promise.resolve()
          return notices.get(token) ?? { status: 'invalid' }
        }
        , logger: createLogger('silent')
      })
      , findPurchase: purchases.findById
      , inventoryOf: purchases.inventoryOf
      , access
    })]
  })
  return { app, gateway, skillId: created.skill.id, notices }
}

function buy (
  test: TestApp
  , who: AuthenticatedUser = FARMER
  , key: string = randomUUID()
): request.Test {
  return request(test.app).post('/purchases')
    .set('Authorization', `Bearer ${who.id}`)
    .set('Idempotency-Key', key)
    .send({ skillId: test.skillId, units: 2 })
}

function expectCode (response: request.Response, code: string): void {
  expect(response.body).toMatchObject({ error: { code } })
}

// The id of the purchase a request created.
function idOf (response: request.Response): string {
  const { id } = response.body as { id: unknown }
  if (typeof id !== 'string') {
    throw new Error('The response has no id')
  }
  return id
}

function sendNotice (test: TestApp, token: string): request.Test {
  return request(test.app).post('/payments/notifications')
    .set('content-type', 'application/jwt').send(token)
}

describe('purchases over HTTP', function describeRouter () {
  it('answers 201 when the gateway answered, 200 to a repeat and 202 when '
    + 'it is down', async function answers () {
    const test = await setUp()
    const key = randomUUID()

    const started = await buy(test, FARMER, key)
    const repeated = await buy(test, FARMER, key)
    test.gateway.startAnswer = new ExternalServiceUnavailableError('payments')
    const queued = await buy(test)

    expect([started.status, repeated.status, queued.status])
      .toEqual([201, 200, 202])
    expect(started.body).toMatchObject({ status: 'APPROVED', units: 2 })
    expect(repeated.body).toEqual(started.body)
    expect(queued.body).toMatchObject({ status: 'PENDING' })
  })

  it('lets only Farmers buy, with a valid key', async function guards () {
    const test = await setUp()

    const admin = await buy(test, ADMIN)
    const noKey = await request(test.app).post('/purchases')
      .set('Authorization', `Bearer ${FARMER.id}`)
      .send({ skillId: test.skillId })

    expect(admin.status).toBe(403)
    expect(noKey.status).toBe(400)
    expectCode(noKey, 'INVALID_IDEMPOTENCY_KEY')
  })

  it('shows a purchase only to its buyer, and the inventory of each one'
    , async function shows () {
      const test = await setUp()
      const id = idOf(await buy(test))

      const own = await request(test.app).get(`/purchases/${id}`)
        .set('Authorization', `Bearer ${FARMER.id}`)
      const other = await request(test.app).get(`/purchases/${id}`)
        .set('Authorization', `Bearer ${OTHER_FARMER.id}`)
      const inventory = await request(test.app).get('/inventory')
        .set('Authorization', `Bearer ${FARMER.id}`)

      expect([own.status, other.status]).toEqual([200, 404])
      expect(inventory.body).toMatchObject(
        [{ skillId: test.skillId, available: 2 }])
    })

  it('answers each notice as ADR-0012 says', async function notices () {
    const test = await setUp()
    test.gateway.startAnswer = new ExternalServiceUnavailableError('payments')
    const id = idOf(await buy(test))
    test.notices.set('approval', { status: 'valid'
      , notice: { purchaseId: id, payment: { status: 'APPROVED', version: 2 } }
    })
    test.notices.set('unknown', { status: 'valid', notice: {
      purchaseId: randomUUID(), payment: { status: 'APPROVED', version: 2 } }
    })
    test.notices.set('malformed', { status: 'malformed' })

    const applied = await sendNotice(test, 'approval')
    const repeated = await sendNotice(test, 'approval')
    const unsigned = await sendNotice(test, 'forged')
    const unknown = await sendNotice(test, 'unknown')
    const malformed = await sendNotice(test, 'malformed')

    expect([applied.status, repeated.status, unsigned.status, unknown.status
      , malformed.status]).toEqual([204, 204, 401, 404, 400])
    expectCode(unsigned, 'INVALID_NOTICE_SIGNATURE')
  })
})
