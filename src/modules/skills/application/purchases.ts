import {
  ExternalServiceUnavailableError
} from '../../../platform/external-service'
import type { Logger } from '../../../platform/logger'
import {
  isSameOrder
  , type PaymentState
  , type Purchase
  , type PurchaseOrder
} from '../domain/purchase'
import { isOnSale } from '../domain/skill'
import type {
  PaymentApplication
  , PaymentGateway
  , PurchaseRepository
  , SkillRepository
  , VerifyPaymentNotice
} from './ports'

export type PurchaseFailure =
  | 'SKILL_NOT_AVAILABLE'
  | 'SINGLE_UNIT_SKILL'
  | 'SKILL_ALREADY_OWNED'
  | 'IDEMPOTENCY_KEY_REUSED'

export class PurchaseError extends Error {
  readonly reason: PurchaseFailure

  constructor (reason: PurchaseFailure) {
    super(`Purchase failed: ${reason}`)
    this.name = 'PurchaseError'
    this.reason = reason
  }
}

export interface PurchaseRequest {
  farmerId: string
  order: PurchaseOrder
  idempotencyKey: string
  requestId: string | null
}

// started: the gateway answered, and its answer is applied. queued: the
// gateway did not answer, and the check of the pending purchases starts it
// again later (ADR-0012). repeated: the same request came again.
export interface StartedPurchase {
  status: 'started' | 'queued' | 'repeated'
  purchase: Purchase
}

export type NoticeOutcome = PaymentApplication | 'invalid' | 'malformed'

export interface Purchases {
  start: (request: PurchaseRequest) => Promise<StartedPurchase>
  receiveNotice: (token: string) => Promise<NoticeOutcome>
}

// One round of the check: the pending purchases older than the cutoff.
export type CheckPending = (createdBefore: Date) => Promise<void>

export interface PaymentsOptions {
  purchases: PurchaseRepository
  gateway: PaymentGateway
  logger: Logger
}

export interface PurchasesOptions extends PaymentsOptions {
  skills: SkillRepository
  verifyNotice: VerifyPaymentNotice
}

interface PaymentSteps {
  // Applies an answer of the gateway, whatever brought it: the start, a
  // notice or the check. Only one of them changes the purchase (F15, R4).
  apply: (
    purchaseId: string
    , payment: PaymentState
    , operation: string
  ) => Promise<PaymentApplication>
  // false when the gateway did not answer: the check starts it again.
  startPayment: (purchase: Purchase) => Promise<boolean>
}

function createPaymentSteps (options: PaymentsOptions): PaymentSteps {
  const { purchases, gateway, logger } = options

  async function apply (
    purchaseId: string
    , payment: PaymentState
    , operation: string
  ): Promise<PaymentApplication> {
    const result = await purchases.applyPayment(purchaseId, payment)
    // A stale answer is a success: it is expected, and changes nothing.
    logger.info({ service: 'payments', operation, purchaseId
      , paymentStatus: payment.status, noticeVersion: payment.version
      , outcome: result === 'not-found' ? 'failure' : 'success' }
    , `Payment ${result}`)
    return result
  }

  return {
    apply
    , startPayment: async function startPayment (purchase) {
      const startedAt = Date.now()
      try {
        const payment = await gateway.start(purchase.id
          , purchase.units * purchase.unitPrice)
        logger.info({ service: 'payments', operation: 'startPayment'
          , purchaseId: purchase.id, durationMs: Date.now() - startedAt
          , outcome: 'success' }, 'Payment started')
        await apply(purchase.id, payment, 'startPayment')
        return true
      } catch (error) {
        if (!(error instanceof ExternalServiceUnavailableError)) {
          throw error
        }
        logger.warn({ service: 'payments', operation: 'startPayment'
          , purchaseId: purchase.id, durationMs: Date.now() - startedAt
          , outcome: 'failure', error }
        , 'Payment not started: the check will start it again')
        return false
      }
    }
  }
}

export function createPurchases (options: PurchasesOptions): Purchases {
  const { purchases, skills, logger } = options
  const { apply, startPayment } = createPaymentSteps(options)

  async function findRepeated (
    request: PurchaseRequest
  ): Promise<StartedPurchase | null> {
    const existing = await purchases.findByIdempotencyKey(request.farmerId
      , request.idempotencyKey)
    if (existing === null) {
      return null
    }
    if (!isSameOrder(existing, request.order)) {
      throw new PurchaseError('IDEMPOTENCY_KEY_REUSED')
    }
    return { status: 'repeated', purchase: existing }
  }

  async function reload (purchase: Purchase): Promise<Purchase> {
    return await purchases.findById(purchase.id) ?? purchase
  }

  return {
    start: async function start (request) {
      const repeated = await findRepeated(request)
      if (repeated !== null) {
        return repeated
      }
      const skill = await skills.findById(request.order.skillId)
      if (skill === null || !isOnSale(skill, new Date())) {
        throw new PurchaseError('SKILL_NOT_AVAILABLE')
      }
      if (!skill.consumable && request.order.units !== 1) {
        throw new PurchaseError('SINGLE_UNIT_SKILL')
      }
      // Saved before calling: a payment the gateway took is never lost.
      const created = await purchases.create({
        farmerId: request.farmerId
        , skillId: skill.id
        , units: request.order.units
        , unitPrice: skill.price
        , consumable: skill.consumable
        , idempotencyKey: request.idempotencyKey
      }, request.requestId)
      if (created.status !== 'created') {
        // A double click on a Skill that is never spent may hit the index
        // of owned Skills before the key: it is still a repeat (R4).
        const winner = await findRepeated(request)
        if (winner !== null) {
          return winner
        }
        if (created.status === 'owned') {
          throw new PurchaseError('SKILL_ALREADY_OWNED')
        }
        throw new Error('The purchase of a taken idempotency key was not '
          + 'found')
      }
      const started = await startPayment(created.purchase)
      return {
        status: started ? 'started' : 'queued'
        , purchase: await reload(created.purchase)
      }
    }
    , receiveNotice: async function receiveNotice (token) {
      const verification = await options.verifyNotice(token)
      if (verification.status !== 'valid') {
        logger.warn({ service: 'payments', operation: 'receiveNotice'
          , outcome: 'failure' }, `Payment notice ${verification.status}`)
        return verification.status
      }
      const { purchaseId, payment } = verification.notice
      return await apply(purchaseId, payment, 'receiveNotice')
    }
  }
}

// A purchase the gateway does not know never reached it: it is started
// again with the same key. A gateway down ends the round, and the next one
// tries again (ADR-0012).
export function createCheckPending (options: PaymentsOptions): CheckPending {
  const { purchases, gateway, logger } = options
  const { apply, startPayment } = createPaymentSteps(options)

  async function check (purchase: Purchase): Promise<boolean> {
    const payment = await gateway.find(purchase.id)
    if (payment === null) {
      return await startPayment(purchase)
    }
    await apply(purchase.id, payment, 'checkPayment')
    return true
  }

  return async function checkPending (createdBefore) {
    const pending = await purchases.listPendingSince(createdBefore)
    for (const purchase of pending) {
      let reached: boolean
      try {
        reached = await check(purchase)
      } catch (error) {
        if (!(error instanceof ExternalServiceUnavailableError)) {
          throw error
        }
        reached = false
      }
      if (!reached) {
        logger.warn({ service: 'payments', operation: 'checkPayment'
          , purchaseId: purchase.id, outcome: 'failure' }
        , 'Payment check stopped: the gateway is unavailable')
        return
      }
    }
  }
}
