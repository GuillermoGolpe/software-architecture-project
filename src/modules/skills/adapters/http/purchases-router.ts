import { type Request, Router } from 'express'
import {
  type AccessControl
  , currentUser
} from '../../../../platform/http/access-control'
import { HttpError } from '../../../../platform/http/http-error'
import {
  createNoticeHandlers
  , type NoticeRejections
} from '../../../../platform/http/notices'
import { parseId } from '../../../../platform/schemas'
import type { PurchaseRepository } from '../../application/ports'
import {
  type NoticeOutcome
  , PurchaseError
  , type PurchaseFailure
  , type Purchases
  , type StartedPurchase
} from '../../application/purchases'
import { MAX_UNITS, parsePurchaseOrder } from '../../domain/purchase'

export interface PurchasesRouterOptions {
  purchases: Purchases
  findPurchase: PurchaseRepository['findById']
  inventoryOf: PurchaseRepository['inventoryOf']
  access: AccessControl
}

// started: the gateway answered. queued: it did not, and the purchase is
// started again later (ADR-0012). repeated: the same request again (R4).
const START_STATUSES: Record<StartedPurchase['status'], number> = {
  started: 201
  , queued: 202
  , repeated: 200
}

// A Farmer buys Skills and sees their inventory (F14, F15). The gateway
// sends its notices without a user (ADR-0012).
export function createPurchasesRouter (
  options: PurchasesRouterOptions
): Router {
  const router = Router()
  const onlyFarmers = options.access.requireRole('FARMER')

  router.post('/purchases', onlyFarmers
    , async function startPurchase (request, response) {
      const order = parsePurchaseOrder(request.body)
      if (order === null) {
        throw new HttpError(400, 'INVALID_PURCHASE', 'Send a skillId and, '
          + `optionally, units from 1 to ${MAX_UNITS}`)
      }
      // Postgres returns ids in lower case, so a repeat compares equal.
      const idempotencyKey = parseId(request.get('Idempotency-Key'))
      if (idempotencyKey === null) {
        throw new HttpError(400, 'INVALID_IDEMPOTENCY_KEY'
          , 'Send a new UUID in the Idempotency-Key header for each purchase')
      }
      try {
        const started = await options.purchases.start({
          farmerId: currentUser(response.locals).id
          , order
          , idempotencyKey
          , requestId: response.locals.requestId ?? null
        })
        response.status(START_STATUSES[started.status]).json(started.purchase)
      } catch (error) {
        throw toHttpError(error)
      }
    })

  // Only its buyer sees a purchase.
  router.get('/purchases/:id', onlyFarmers
    , async function getPurchase (request: Request<{ id: string }>, response) {
      const id = parseId(request.params.id)
      const purchase = id === null ? null : await options.findPurchase(id)
      if (purchase === null
        || purchase.farmerId !== currentUser(response.locals).id) {
        throw new HttpError(404, 'PURCHASE_NOT_FOUND'
          , 'The purchase does not exist')
      }
      response.json(purchase)
    })

  router.get('/inventory', onlyFarmers
    , async function getInventory (request, response) {
      response.json(
        await options.inventoryOf(currentUser(response.locals).id))
    })

  router.post('/payments/notifications'
    , ...createNoticeHandlers(options.purchases.receiveNotice
      , NOTICE_REJECTIONS))

  return router
}

// What the gateway reads from each outcome. A discarded notice is still a
// 2xx, so the gateway stops retrying it (ADR-0012).
const NOTICE_REJECTIONS: NoticeRejections<NoticeOutcome> = {
  applied: null
  , stale: null
  , invalid: [401, 'INVALID_NOTICE_SIGNATURE'
    , 'The notice is not signed by the payment gateway']
  , malformed: [400, 'INVALID_NOTICE', 'The notice has no valid state']
  , 'not-found': [404, 'PURCHASE_NOT_FOUND'
    , 'There is no purchase with this id']
}

// Typed by the failures, so a new reason without its answer does not compile.
const DOMAIN_ERRORS: Record<PurchaseFailure, readonly [number, string]> = {
  SKILL_NOT_AVAILABLE: [409
    , 'The Skill is not in the store: it is disabled or out of its period']
  , SINGLE_UNIT_SKILL: [400
    , 'A Skill that is not consumable is bought one unit at a time']
  , SKILL_ALREADY_OWNED: [409
    , 'You already have, or are buying, this Skill that is never spent']
  , IDEMPOTENCY_KEY_REUSED: [409
    , 'The Idempotency-Key was already used for another purchase']
}

function toHttpError (error: unknown): unknown {
  if (error instanceof PurchaseError) {
    const [status, message] = DOMAIN_ERRORS[error.reason]
    return new HttpError(status, error.reason, message)
  }
  return error
}
