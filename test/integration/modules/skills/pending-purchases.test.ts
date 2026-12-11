import { randomUUID } from 'node:crypto'
import {
  createPendingPurchasesCheck
  , registerPurchaseStates
} from '../../../../src/modules/skills/index'
import {
  createPostgresPurchaseRepository
} from
  '../../../../src/modules/skills/adapters/persistence/postgres-purchases'
import {
  createPostgresSkillRepository
} from '../../../../src/modules/skills/adapters/persistence/postgres-skills'
import type {
  PaymentState
} from '../../../../src/modules/skills/domain/purchase'
import {
  createExternalCallMeasures
} from '../../../../src/platform/external-service'
import { createLogger } from '../../../../src/platform/logger'
import {
  createInMemoryMetrics
} from '../../../../src/platform/metrics/in-memory'
import {
  createIsolatedSchema
  , type IsolatedSchema
} from '../../isolated-schema'

// Counts the whole table, so it uses a schema of its own (AGENTS.md).
describe('the pending payments of R7', function describePendingPurchases () {
  let schema: IsolatedSchema

  beforeEach(async function createSchema () {
    schema = await createIsolatedSchema()
  })

  afterEach(async function dropSchema () {
    await schema.drop()
  })

  async function createFarmer (): Promise<string> {
    const [[{ id }]] = await schema.database.query(`INSERT INTO users
      (email, auth_subject) VALUES ($1, $2) RETURNING id`
    , { bind: [`${randomUUID()}@test.demo`, randomUUID()] }) as unknown as
      [[{ id: string }]]
    return id
  }

  async function createSkill (): Promise<string> {
    const result = await createPostgresSkillRepository(schema.database)
      .create({
        name: `Skill ${randomUUID()}`
        , description: 'Para un test'
        , price: 100
        , validFrom: new Date('2026-01-01T00:00:00.000Z')
        , validUntil: null
        , effect: 'MULTIPLY'
        , effectValue: 2
        , conditions: { category: null, impact: null, magnitude: null }
        , consumable: true
      }, { adminId: randomUUID(), requestId: null })
    if (result.status !== 'created') {
      throw new Error('The Skill was not created')
    }
    return result.skill.id
  }

  // A purchase, left as the payment leaves it, or pending without one.
  async function buy (payment: PaymentState | null): Promise<void> {
    const purchases = createPostgresPurchaseRepository(schema.database)
    const result = await purchases.create({
      farmerId: await createFarmer()
      , skillId: await createSkill()
      , units: 1
      , unitPrice: 100
      , consumable: true
      , idempotencyKey: randomUUID()
    }, null)
    if (result.status !== 'created') {
      throw new Error('The purchase was not created')
    }
    if (payment !== null) {
      await purchases.applyPayment(result.purchase.id, payment)
    }
  }

  it('counts only the purchases that wait for their payment'
    , async function countsPending () {
      await buy(null)
      await buy(null)
      await buy({ status: 'APPROVED', version: 1 })
      await buy({ status: 'REJECTED', version: 1 })
      const metrics = createInMemoryMetrics()
      registerPurchaseStates(metrics, schema.database)

      expect(await metrics.readState('purchases_pending')).toEqual([
        { labels: {}, value: 2 }
      ])
    })

  it('counts the calls of the check in the errors of the gateway'
    , async function countsCheckCalls () {
      await buy(null)
      const metrics = createInMemoryMetrics()
      const checkPending = createPendingPurchasesCheck({
        database: schema.database
        , logger: createLogger('silent')
        // Nothing listens on port 1, like a gateway that is down.
        , payments: { serviceUrl: 'http://127.0.0.1:1'
          , callbackUrl: 'http://127.0.0.1:3000/payments/notifications' }
        , externalCalls: createExternalCallMeasures(metrics)
      })

      await checkPending(new Date(Date.now() + 60_000))

      expect(metrics.count('external_calls_total'
        , { service: 'payments', outcome: 'failure' })).toBe(1)
    })

  it('reports zero when nothing waits', async function reportsZero () {
    const metrics = createInMemoryMetrics()
    registerPurchaseStates(metrics, schema.database)

    expect(await metrics.readState('purchases_pending')).toEqual([
      { labels: {}, value: 0 }
    ])
  })
})
