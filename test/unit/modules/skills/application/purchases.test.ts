import { randomUUID } from 'node:crypto'
import {
  createCheckPending
  , createPurchases
  , PurchaseError
  , type Purchases
} from '../../../../../src/modules/skills/application/purchases'
import type {
  PaymentNotice
} from '../../../../../src/modules/skills/application/ports'
import type { NoticeVerification } from '../../../../../src/platform/jwt'
import type { Skill } from '../../../../../src/modules/skills/domain/skill'
import {
  ExternalServiceUnavailableError
} from '../../../../../src/platform/external-service'
import { createLogger } from '../../../../../src/platform/logger'
import {
  createInMemoryGateway
  , createInMemoryPurchaseRepository
  , createInMemorySkillRepository
  , type InMemoryGateway
  , type InMemoryPurchaseRepository
} from '../in-memory-adapters'

const FARMER_ID = randomUUID()
const CHANGE = { adminId: randomUUID(), requestId: null }

interface TestPurchases {
  purchases: Purchases
  repository: InMemoryPurchaseRepository
  gateway: InMemoryGateway
  skill: Skill
  // The notices the verifier lets through, by token.
  notices: Map<string, NoticeVerification<PaymentNotice>>
}

async function setUp (consumable = true): Promise<TestPurchases> {
  const skills = createInMemorySkillRepository()
  const created = await skills.create({
    name: `Double Aura ${randomUUID()}`
    , description: 'Duplica'
    , price: 500
    , validFrom: new Date('2026-01-01T00:00:00.000Z')
    , validUntil: null
    , effect: 'MULTIPLY'
    , effectValue: 2
    , conditions: { category: null, impact: null, magnitude: null }
    , consumable
  }, CHANGE)
  if (created.status !== 'created') {
    throw new Error('The Skill was not created')
  }
  const repository = createInMemoryPurchaseRepository()
  const gateway = createInMemoryGateway()
  const notices = new Map<string, NoticeVerification<PaymentNotice>>()
  const purchases = createPurchases({
    purchases: repository
    , skills
    , gateway
    , verifyNotice: async function verify (token) {
      await Promise.resolve()
      return notices.get(token) ?? { status: 'invalid' }
    }
    , logger: createLogger('silent')
  })
  return { purchases, repository, gateway, skill: created.skill, notices }
}

function order (skill: Skill, units = 2): {
  farmerId: string
  order: { skillId: string, units: number }
  idempotencyKey: string
  requestId: null
} {
  return { farmerId: FARMER_ID, order: { skillId: skill.id, units }
    , idempotencyKey: randomUUID(), requestId: null }
}

function unitsOf (test: TestPurchases): number | undefined {
  return test.repository.inventory.get(`${FARMER_ID}/${test.skill.id}`)
}

describe('buying a Skill', function describePurchases () {
  it('saves the purchase, starts the payment and delivers on approval'
    , async function buys () {
      const test = await setUp()

      const started = await test.purchases.start(order(test.skill))

      expect(started.status).toBe('started')
      expect(started.purchase).toMatchObject({ status: 'APPROVED', units: 2
        , unitPrice: 500 })
      expect(unitsOf(test)).toBe(2)
    })

  it('keeps the purchase pending when the gateway is down (202)'
    , async function queues () {
      const test = await setUp()
      test.gateway.startAnswer = new ExternalServiceUnavailableError(
        'payments')

      const started = await test.purchases.start(order(test.skill))

      expect(started.status).toBe('queued')
      expect(started.purchase.status).toBe('PENDING')
      expect(test.repository.purchases).toHaveLength(1)
    })

  it('answers a repeated request with its purchase, without paying again'
    , async function repeats () {
      const test = await setUp()
      const request = order(test.skill)

      await test.purchases.start(request)
      const repeated = await test.purchases.start(request)

      expect(repeated.status).toBe('repeated')
      expect(test.gateway.started).toHaveLength(1)
      expect(unitsOf(test)).toBe(2)
    })

  it('rejects the same key with another order', async function reusesKey () {
    const test = await setUp()
    const request = order(test.skill)
    await test.purchases.start(request)

    await expect(test.purchases.start({ ...request
      , order: { ...request.order, units: 5 } }))
      .rejects.toEqual(new PurchaseError('IDEMPOTENCY_KEY_REUSED'))
  })

  it('sells a Skill that is not consumable one unit at a time, once'
    , async function sellsOnce () {
      const test = await setUp(false)

      await expect(test.purchases.start(order(test.skill, 2)))
        .rejects.toEqual(new PurchaseError('SINGLE_UNIT_SKILL'))
      await test.purchases.start(order(test.skill, 1))
      await expect(test.purchases.start(order(test.skill, 1)))
        .rejects.toEqual(new PurchaseError('SKILL_ALREADY_OWNED'))
    })

  it('does not sell a disabled Skill', async function refusesDisabled () {
    const test = await setUp()
    test.skill.enabled = false

    await expect(test.purchases.start(order(test.skill)))
      .rejects.toEqual(new PurchaseError('SKILL_NOT_AVAILABLE'))
  })
})

describe('the notices of the gateway', function describeNotices () {
  async function pendingPurchase (test: TestPurchases): Promise<string> {
    test.gateway.startAnswer = new ExternalServiceUnavailableError('payments')
    const { purchase } = await test.purchases.start(order(test.skill))
    return purchase.id
  }

  function notice (
    test: TestPurchases
    , purchaseId: string
    , status: 'APPROVED' | 'REJECTED' | 'PENDING'
    , version: number
  ): string {
    const token = randomUUID()
    test.notices.set(token, { status: 'valid'
      , notice: { purchaseId, payment: { status, version } } })
    return token
  }

  it('delivers once, however many times the approval arrives (F15, R4)'
    , async function deliversOnce () {
      const test = await setUp()
      const id = await pendingPurchase(test)
      const approval = notice(test, id, 'APPROVED', 2)

      expect(await test.purchases.receiveNotice(approval)).toBe('applied')
      expect(await test.purchases.receiveNotice(approval)).toBe('stale')
      expect(unitsOf(test)).toBe(2)
    })

  it('ignores notices out of order: approved and rejected are final'
    , async function ignoresOld () {
      const test = await setUp()
      const id = await pendingPurchase(test)

      await test.purchases.receiveNotice(notice(test, id, 'APPROVED', 3))

      expect(await test.purchases.receiveNotice(
        notice(test, id, 'PENDING', 2))).toBe('stale')
      expect(await test.purchases.receiveNotice(
        notice(test, id, 'REJECTED', 4))).toBe('stale')
      expect(test.repository.purchases[0].status).toBe('APPROVED')
    })

  it('rejects a notice that is not signed or names no purchase'
    , async function rejectsInvalid () {
      const test = await setUp()

      expect(await test.purchases.receiveNotice('forged')).toBe('invalid')
      expect(await test.purchases.receiveNotice(
        notice(test, randomUUID(), 'APPROVED', 2))).toBe('not-found')
    })
})

describe('the check of the pending purchases', function describeCheck () {
  const LATER = new Date(Date.now() + 60_000)

  function checkPending (test: TestPurchases): Promise<void> {
    return createCheckPending({ purchases: test.repository
      , gateway: test.gateway, logger: createLogger('silent') })(LATER)
  }

  it('applies what the gateway says, and starts again what it does not know'
    , async function checks () {
      const test = await setUp()
      test.gateway.startAnswer = new ExternalServiceUnavailableError(
        'payments')
      const lost = (await test.purchases.start(order(test.skill))).purchase
      const unknown = (await test.purchases.start(order(test.skill))).purchase
      test.gateway.startAnswer = { status: 'APPROVED', version: 2 }
      test.gateway.known.set(lost.id, { status: 'REJECTED', version: 2 })

      await checkPending(test)

      expect(test.repository.purchases.map(({ id, status }) => [id, status]))
        .toEqual([[lost.id, 'REJECTED'], [unknown.id, 'APPROVED']])
      expect(test.gateway.started).toContain(unknown.id)
    })

  it('ends the round when the gateway is down, leaving them pending'
    , async function waitsForGateway () {
      const test = await setUp()
      test.gateway.startAnswer = new ExternalServiceUnavailableError(
        'payments')
      await test.purchases.start(order(test.skill))
      await test.purchases.start(order(test.skill))
      test.gateway.started.length = 0

      await checkPending(test)

      expect(test.repository.purchases.map(({ status }) => status))
        .toEqual(['PENDING', 'PENDING'])
      expect(test.gateway.started).toEqual([])
    })
})
