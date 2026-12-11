import type { NoticeVerification } from '../../../platform/jwt'
import type {
  InventoryItem
  , PaymentState
  , Purchase
} from '../domain/purchase'
import type { NewSkill, Skill, SkillDefinition } from '../domain/skill'

// Who asked for a change, for operations (R6, ADR-0004).
export interface Change {
  adminId: string
  requestId: string | null
}

export type SkillCreation =
  | { status: 'created', skill: Skill }
  | { status: 'name-taken' }

export type SkillUpdate =
  | { status: 'updated', skill: Skill }
  | { status: 'not-found' | 'name-taken' }

// unchanged: it already was in that state, so nothing is recorded (R4).
export type SkillToggle =
  | { status: 'changed' | 'unchanged', skill: Skill }
  | { status: 'not-found' }

export interface SkillRepository {
  list: () => Promise<Skill[]>
  // Inside the transaction of the caller when it gets one, so arming a Skill
  // does not take a second connection while it holds the first.
  findById: (
    id: string
    , transaction?: SkillTransaction
  ) => Promise<Skill | null>
  // Each one records its operation in the same transaction.
  create: (skill: NewSkill, change: Change) => Promise<SkillCreation>
  update: (
    id: string
    , definition: SkillDefinition
    , change: Change
  ) => Promise<SkillUpdate>
  setEnabled: (
    id: string
    , enabled: boolean
    , change: Change
  ) => Promise<SkillToggle>
}

// The transaction of the module that arms the Skill, opaque here so the
// application never sees the ORM (ADR-0001 rule 6, ADR-0002).
export type SkillTransaction = object

// A Skill a Farmer arms in a roll (F16, ADR-0011).
export interface ArmedSkill {
  rollId: string
  farmerId: string
  skillId: string
}

export interface ReservationStore {
  // Takes a unit from the inventory and saves the reservation, or does
  // nothing and returns false when the Farmer has no unit left: the same
  // unit is never armed twice (R4).
  reserveUnit: (
    skill: ArmedSkill
    , transaction: SkillTransaction
  ) => Promise<boolean>
  skillOfRoll: (
    rollId: string
    , transaction: SkillTransaction
  ) => Promise<string | null>
  // The Skill of the reservation of the roll while it is still reserved,
  // locked until the transaction ends; null when there is none or it was
  // already settled by a previous notice (R4).
  lockReserved: (
    rollId: string
    , transaction: SkillTransaction
  ) => Promise<string | null>
  // Moves a reserved unit out of the reservation: spent when consumed, back
  // to available when released. Does nothing if it is no longer reserved.
  settle: (
    rollId: string
    , status: 'CONSUMED' | 'RELEASED'
    , transaction: SkillTransaction
  ) => Promise<void>
  // Puts a consumed unit back in the available ones. Does nothing if it was
  // not consumed or was already returned (R4).
  giveBack: (rollId: string, transaction: SkillTransaction) => Promise<void>
  // Takes a unit of a Skill used without arming it, or only checks that
  // the Farmer has one when it is not consumable. false when there is none
  // left: the same unit is never spent twice (R4).
  spendUnit: (
    unit: { farmerId: string, skillId: string, consumable: boolean }
    , transaction: SkillTransaction
  ) => Promise<boolean>
}

// The categories of rules, which a condition has to name (ADR-0010).
// Returns the name as the category has it, or null when it does not exist.
export type FindCategory = (name: string) => Promise<string | null>

// The payment gateway behind its port (ADR-0012, R3). Both throw
// ExternalServiceUnavailableError when the gateway fails or does not answer.
export interface PaymentGateway {
  // Starts the payment with our purchase id as its key: starting it again
  // never charges twice. A gateway that refuses it answers it rejected.
  start: (purchaseId: string, amount: number) => Promise<PaymentState>
  // null when the gateway does not know the purchase.
  find: (purchaseId: string) => Promise<PaymentState | null>
}

export interface PaymentNotice {
  purchaseId: string
  payment: PaymentState
}

export type VerifyPaymentNotice = (
  token: string
) => Promise<NoticeVerification<PaymentNotice>>

export interface NewPurchase {
  farmerId: string
  skillId: string
  units: number
  unitPrice: number
  consumable: boolean
  idempotencyKey: string
}

// repeated: another request with the same key saved it first. owned: the
// Farmer already has, or is buying, that Skill that is never spent.
export type PurchaseCreation =
  | { status: 'created', purchase: Purchase }
  | { status: 'repeated' }
  | { status: 'owned' }

// applied: the state changed, and an approval delivered the units in the
// same transaction. stale: a repeated, old or late answer that changes
// nothing (R4).
export type PaymentApplication = 'applied' | 'stale' | 'not-found'

export interface PurchaseRepository {
  findByIdempotencyKey: (
    farmerId: string
    , idempotencyKey: string
  ) => Promise<Purchase | null>
  findById: (id: string) => Promise<Purchase | null>
  // Records the operation with the Farmer as actor.
  create: (
    purchase: NewPurchase
    , requestId: string | null
  ) => Promise<PurchaseCreation>
  // Records the operation with the gateway as actor (ADR-0004).
  applyPayment: (
    purchaseId: string
    , payment: PaymentState
  ) => Promise<PaymentApplication>
  listPendingSince: (createdBefore: Date) => Promise<Purchase[]>
  inventoryOf: (farmerId: string) => Promise<InventoryItem[]>
}
