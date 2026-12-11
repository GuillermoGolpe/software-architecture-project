import { randomUUID } from 'node:crypto'
import type {
  Change
  , FindCategory
  , PaymentGateway
  , PurchaseRepository
  , SkillRepository
} from '../../../../src/modules/skills/application/ports'
import type {
  PaymentState
  , Purchase
} from '../../../../src/modules/skills/domain/purchase'
import type { Skill } from '../../../../src/modules/skills/domain/skill'

export interface InMemorySkillRepository extends SkillRepository {
  skills: Skill[]
  // The action of each recorded operation, in order (R6).
  operations: Array<{ action: string, change: Change }>
}

// The Skills of ADR-0011 without Postgres: the unique name, the CHECKs and
// the trigger are proved in the integration tests.
export function createInMemorySkillRepository (): InMemorySkillRepository {
  const skills: Skill[] = []
  const operations: InMemorySkillRepository['operations'] = []

  function nameTaken (name: string, exceptId: string | null): boolean {
    return skills.some((skill) => skill.id !== exceptId
      && skill.name.toLowerCase() === name.toLowerCase())
  }

  function find (id: string): Skill | undefined {
    return skills.find((skill) => skill.id === id)
  }

  return {
    skills
    , operations
    , list: async function list () {
      return await Promise.resolve([...skills])
    }
    , findById: async function findById (id) {
      return await Promise.resolve(find(id) ?? null)
    }
    , create: async function create (skill, change) {
      await Promise.resolve()
      if (nameTaken(skill.name, null)) {
        return { status: 'name-taken' }
      }
      const created = { ...skill, id: randomUUID(), enabled: true }
      skills.push(created)
      operations.push({ action: 'SKILL_CREATED', change })
      return { status: 'created', skill: created }
    }
    , update: async function update (id, definition, change) {
      await Promise.resolve()
      const skill = find(id)
      if (skill === undefined) {
        return { status: 'not-found' }
      }
      if (nameTaken(definition.name, id)) {
        return { status: 'name-taken' }
      }
      Object.assign(skill, definition)
      operations.push({ action: 'SKILL_MODIFIED', change })
      return { status: 'updated', skill }
    }
    , setEnabled: async function setEnabled (id, enabled, change) {
      await Promise.resolve()
      const skill = find(id)
      if (skill === undefined) {
        return { status: 'not-found' }
      }
      if (skill.enabled === enabled) {
        return { status: 'unchanged', skill }
      }
      skill.enabled = enabled
      operations.push(
        { action: enabled ? 'SKILL_ENABLED' : 'SKILL_DISABLED', change })
      return { status: 'changed', skill }
    }
  }
}

// The categories of rules, looked up without case like the real adapter.
export function createInMemoryFindCategory (names: string[]): FindCategory {
  return async function findCategory (name) {
    await Promise.resolve()
    return names.find((candidate) =>
      candidate.toLowerCase() === name.toLowerCase()) ?? null
  }
}

export interface InMemoryPurchaseRepository extends PurchaseRepository {
  purchases: Purchase[]
  // Available units by farmer and Skill, as "farmerId/skillId".
  inventory: Map<string, number>
  operations: string[]
}

// The purchases of ADR-0012 without Postgres: the conditional update is
// played by the same checks; its concurrency is proved in integration.
export function createInMemoryPurchaseRepository ()
  : InMemoryPurchaseRepository {
  const purchases: Purchase[] = []
  const inventory = new Map<string, number>()
  const operations: string[] = []

  return {
    purchases
    , inventory
    , operations
    , findByIdempotencyKey: async function findByKey (farmerId, key) {
      return await Promise.resolve(purchases.find((purchase) =>
        purchase.farmerId === farmerId && keys.get(purchase.id) === key)
        ?? null)
    }
    , findById: async function findById (id) {
      return await Promise.resolve(
        purchases.find((purchase) => purchase.id === id) ?? null)
    }
    , create: async function create (purchase) {
      await Promise.resolve()
      if (purchases.some((other) => other.farmerId === purchase.farmerId
        && keys.get(other.id) === purchase.idempotencyKey)) {
        return { status: 'repeated' }
      }
      if (!purchase.consumable && purchases.some((other) =>
        other.farmerId === purchase.farmerId
        && other.skillId === purchase.skillId && !other.consumable
        && other.status !== 'REJECTED')) {
        return { status: 'owned' }
      }
      const { idempotencyKey, ...fields } = purchase
      const created: Purchase = { ...fields, id: randomUUID()
        , status: 'PENDING', version: 0, createdAt: new Date() }
      keys.set(created.id, idempotencyKey)
      purchases.push(created)
      operations.push('PURCHASE_STARTED')
      return { status: 'created', purchase: created }
    }
    , applyPayment: async function applyPayment (purchaseId, payment) {
      await Promise.resolve()
      const purchase = purchases.find(({ id }) => id === purchaseId)
      if (purchase === undefined) {
        return 'not-found'
      }
      if (purchase.status !== 'PENDING'
        || purchase.version >= payment.version) {
        return 'stale'
      }
      purchase.status = payment.status
      purchase.version = payment.version
      if (payment.status === 'APPROVED') {
        const key = `${purchase.farmerId}/${purchase.skillId}`
        inventory.set(key, (inventory.get(key) ?? 0) + purchase.units)
      }
      if (payment.status !== 'PENDING') {
        operations.push(`PURCHASE_${payment.status}`)
      }
      return 'applied'
    }
    , listPendingSince: async function listPendingSince (createdBefore) {
      return await Promise.resolve(purchases.filter((purchase) =>
        purchase.status === 'PENDING' && purchase.createdAt < createdBefore))
    }
    , inventoryOf: async function inventoryOf (farmerId) {
      return await Promise.resolve([...inventory.entries()]
        .filter(([key]) => key.startsWith(`${farmerId}/`))
        .map(([key, available]) => ({ skillId: key.split('/')[1]
          , name: 'Skill', available, reserved: 0 })))
    }
  }
}

// The idempotency keys, kept apart because a Purchase does not carry it.
const keys = new Map<string, string>()

export interface InMemoryGateway extends PaymentGateway {
  // What the gateway answers to a start, or an Error to play it down.
  startAnswer: PaymentState | Error
  // What it knows of each purchase.
  known: Map<string, PaymentState>
  started: string[]
}

export function createInMemoryGateway (): InMemoryGateway {
  const gateway: InMemoryGateway = {
    startAnswer: { status: 'APPROVED', version: 2 }
    , known: new Map()
    , started: []
    , start: async function start (purchaseId) {
      await Promise.resolve()
      gateway.started.push(purchaseId)
      if (gateway.startAnswer instanceof Error) {
        throw gateway.startAnswer
      }
      gateway.known.set(purchaseId, gateway.startAnswer)
      return gateway.startAnswer
    }
    , find: async function find (purchaseId) {
      await Promise.resolve()
      if (gateway.startAnswer instanceof Error) {
        throw gateway.startAnswer
      }
      return gateway.known.get(purchaseId) ?? null
    }
  }
  return gateway
}
