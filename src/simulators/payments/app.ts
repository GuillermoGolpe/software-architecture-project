import { type Express, type Request, Router } from 'express'
import { z } from 'zod'
import { HttpError } from '../../platform/http/http-error'
import type { Logger } from '../../platform/logger'
import { ID, readField, URL_TEXT } from '../../platform/schemas'
import { createSimulatorApp } from '../shared/app'
import { createBehaviorMiddleware } from '../shared/behavior'
import { type RequestControl, REQUEST_MODES } from '../shared/control'
import {
  createDeliveryRouter
  , DELIVERIES
  , type DeliveryControl
  , type Notifier
} from '../shared/notifier'
import {
  type Ledger
  , OUTCOMES
  , type OutcomeControl
  , type Payment
  , STATUSES
  , type Submission
} from './ledger'

export type PaymentsControl = RequestControl & DeliveryControl
  & OutcomeControl

export interface PaymentsSimulatorOptions {
  logger: Logger
  ledger: Ledger
  notifier: Notifier<Payment>
  control: PaymentsControl
}

export function createPaymentsSimulatorApp (
  options: PaymentsSimulatorOptions
): Express {
  return createSimulatorApp({
    logger: options.logger
    , modes: REQUEST_MODES
    , control: options.control
    , routers: [createDecisionRouter(options), createGatewayRouter(options)]
  })
}

// The demo plays the gateway: how new payments end, how notices are
// delivered, and the decision on a pending payment, which notifies it.
function createDecisionRouter (options: PaymentsSimulatorOptions): Router {
  const { control, logger, ledger, notifier } = options
  const router = Router()

  router.get('/control/outcome', function getOutcome (request, response) {
    response.json({ outcome: control.outcome })
  })
  router.put('/control/outcome', function setOutcome (request, response) {
    const outcome = readField(request.body, 'outcome', z.enum(OUTCOMES))
    if (outcome === null) {
      throw new HttpError(400, 'INVALID_OUTCOME'
        , 'Send outcome as approve, pending or reject')
    }
    control.outcome = outcome
    logger.info({ outcome }, 'Payments simulator outcome changed')
    response.json({ outcome })
  })

  router.use(createDeliveryRouter(DELIVERIES, control, logger, 'Payments'))

  router.put('/control/payments/:id/status', function decide (
    request: Request<{ id: string }>
    , response
  ) {
    const status = readField(request.body, 'status', z.enum(STATUSES))
    if (status === null) {
      throw new HttpError(400, 'INVALID_STATUS'
        , 'Send status as APPROVED or REJECTED')
    }
    const decision = ledger.decide(request.params.id, status)
    if (decision.status === 'not-found') {
      throw notFound()
    }
    if (decision.status === 'not-pending') {
      throw new HttpError(409, 'PAYMENT_NOT_PENDING'
        , 'Only a pending payment can be approved or rejected')
    }
    notifier.notify(decision.payment)
    response.json(toView(decision.payment))
  })

  return router
}

function createGatewayRouter (options: PaymentsSimulatorOptions): Router {
  const router = Router()
  const simulate = createBehaviorMiddleware(options.control, {
    status: 422
    , code: 'PAYMENT_REJECTED'
    , message: 'The gateway refused to take the payment'
  })

  // The answer carries the state, so an immediate approval or rejection is
  // applied right away; the notices of it are sent too (ADR-0012).
  router.post('/payments', simulate, function start (request, response) {
    const { payment, created, notices } = options.ledger
      .start(readSubmission(request.body))
    for (const notice of notices) {
      options.notifier.notify(notice)
    }
    response.status(created ? 201 : 200).json(toView(payment))
  })

  // For the backend's check of its old pending purchases (ADR-0012).
  router.get('/payments/:id', simulate, function find (
    request: Request<{ id: string }>
    , response
  ) {
    const payment = options.ledger.find(request.params.id)
    if (payment === null) {
      throw notFound()
    }
    response.json(toView(payment))
  })

  return router
}

const SUBMISSION = z.object({
  purchaseId: ID
  , amount: z.int().min(0)
  , callbackUrl: URL_TEXT
}).transform(({ purchaseId, ...submission }) => ({ id: purchaseId
  , ...submission }))

function readSubmission (body: unknown): Submission {
  const submission = SUBMISSION.safeParse(body).data
  if (submission === undefined) {
    throw new HttpError(400, 'INVALID_PAYMENT'
      , 'Send a purchaseId, a non-negative integer amount and a callbackUrl')
  }
  return submission
}

// What the backend reads from the gateway. The callback URL is its own.
export interface PaymentView {
  purchaseId: string
  status: Payment['status']
  version: number
}

function toView (payment: Payment): PaymentView {
  return {
    purchaseId: payment.id
    , status: payment.status
    , version: payment.version
  }
}

function notFound (): HttpError {
  return new HttpError(404, 'PAYMENT_NOT_FOUND'
    , 'The gateway has no payment for this purchase')
}
