import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize } from 'sequelize'
import {
  createPostgresPurchaseRepository
} from
  '../../../../src/modules/skills/adapters/persistence/postgres-purchases'
import type {
  NewPurchase
  , PurchaseRepository
} from '../../../../src/modules/skills/application/ports'
import { createTestDatabase } from '../../test-database'
import { createFarmer, createSkill } from './skill-fixtures'

// Each test uses its own farmer and Skill, so the shared test database needs
// no cleaning (ADR-0002).
describe('purchases in Postgres', function describePurchases () {
  let database: Sequelize
  let repository: PurchaseRepository

  beforeAll(function connect () {
    database = createTestDatabase()
    repository = createPostgresPurchaseRepository(database)
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  async function aPurchase (consumable = true): Promise<NewPurchase> {
    return {
      farmerId: await createFarmer(database)
      , skillId: await createSkill(database, { consumable })
      , units: consumable ? 3 : 1
      , unitPrice: 100
      , consumable
      , idempotencyKey: randomUUID()
    }
  }

  async function createPending (purchase: NewPurchase): Promise<string> {
    const result = await repository.create(purchase, null)
    if (result.status !== 'created') {
      throw new Error('The purchase was not created')
    }
    return result.purchase.id
  }

  async function availableOf (purchase: NewPurchase): Promise<number> {
    const [item] = await repository.inventoryOf(purchase.farmerId)
    return item?.available ?? 0
  }

  it('saves the purchase pending and recognizes a repeated key (R4)'
    , async function saves () {
      const purchase = await aPurchase()

      const first = await repository.create(purchase, 'r-1')
      const second = await repository.create(purchase, 'r-1')

      expect(first).toMatchObject({ status: 'created'
        , purchase: { status: 'PENDING', version: 0, units: 3 } })
      expect(second).toEqual({ status: 'repeated' })
    })

  it('delivers the units once, even with the approval twice at once (F15)'
    , async function deliversOnce () {
      const purchase = await aPurchase()
      const id = await createPending(purchase)
      const approval = { status: 'APPROVED', version: 2 } as const

      const results = await Promise.all([
        repository.applyPayment(id, approval)
        , repository.applyPayment(id, approval)
      ])

      expect(results.sort()).toEqual(['applied', 'stale'])
      expect(await availableOf(purchase)).toBe(3)
      const actions = await database.query<{ action: string }>(
        `SELECT action FROM operations WHERE entity_id = $1
          AND actor_type = 'service' AND actor_id = 'payments'`
        , { bind: [id], type: QueryTypes.SELECT })
      expect(actions).toEqual([{ action: 'PURCHASE_APPROVED' }])
    })

  it('keeps approved and rejected final, whatever arrives later'
    , async function keepsFinal () {
      const purchase = await aPurchase()
      const id = await createPending(purchase)

      await repository.applyPayment(id, { status: 'REJECTED', version: 2 })

      expect(await repository.applyPayment(id
        , { status: 'APPROVED', version: 3 })).toBe('stale')
      expect(await availableOf(purchase)).toBe(0)
      expect(await repository.applyPayment(randomUUID()
        , { status: 'APPROVED', version: 2 })).toBe('not-found')
    })

  it('stops a second purchase of a Skill that is never spent, until one is '
    + 'rejected', async function sellsOnce () {
    const purchase = await aPurchase(false)
    const id = await createPending(purchase)
    const again = { ...purchase, idempotencyKey: randomUUID() }

    expect(await repository.create(again, null)).toEqual({ status: 'owned' })
    await repository.applyPayment(id, { status: 'REJECTED', version: 2 })
    expect((await repository.create(again, null)).status).toBe('created')
  })

  it('lets one of two simultaneous requests with the same key through, '
    + 'for a Skill that is never spent (R4)', async function doubleClick () {
    const purchase = await aPurchase(false)

    const results = await Promise.all([repository.create(purchase, null)
      , repository.create(purchase, null)])

    const statuses = results.map(({ status }) => status)
    expect(statuses.filter((status) => status === 'created')).toHaveLength(1)
    expect(['repeated', 'owned'])
      .toContain(statuses.find((status) => status !== 'created'))
  })

  it('rejects a Skill that is not consumable with more than one unit'
    , async function checksUnits () {
      const purchase = await aPurchase(false)

      await expect(repository.create({ ...purchase, units: 2 }, null))
        .rejects.toThrow()
    })

  it('lists the purchases pending since a moment', async function lists () {
    const purchase = await aPurchase()
    const id = await createPending(purchase)

    const later = await repository.listPendingSince(
      new Date(Date.now() + 60_000))
    const before = await repository.listPendingSince(
      new Date(Date.now() - 60_000))

    expect(later.map((pending) => pending.id)).toContain(id)
    expect(before.map((pending) => pending.id)).not.toContain(id)
  })
})
