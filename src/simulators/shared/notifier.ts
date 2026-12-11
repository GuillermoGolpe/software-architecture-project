import { Router } from 'express'
import type { JWTPayload } from 'jose'
import { setTimeout as wait } from 'node:timers/promises'
import { z } from 'zod'
import { HttpError } from '../../platform/http/http-error'
import type { Logger } from '../../platform/logger'
import { readField } from '../../platform/schemas'
import type { SignJwt } from './jwt-signer'

// How the notices reach the backend, besides the mode of /control/mode,
// which only affects the requests the backend sends (R4, R8):
// - normal: each notice once;
// - duplicate: each notice twice;
// - out-of-order: a notice waits until the next one of the same thing is
//   delivered, and arrives after it;
// - lost: the notice never leaves, for the simulators whose backend
//   recovers by asking (ADR-0012).
export const DELIVERIES = ['normal', 'duplicate', 'out-of-order'
  , 'lost'] as const

export type Delivery = typeof DELIVERIES[number]

export interface DeliveryControl<D extends Delivery = Delivery> {
  delivery: D
}

// GET and PUT /control/delivery, with the deliveries each simulator offers.
export function createDeliveryRouter<D extends Delivery> (
  deliveries: readonly D[]
  , control: DeliveryControl<D>
  , logger: Logger
  , name: string
): Router {
  const router = Router()
  router.get('/control/delivery', function getDelivery (request, response) {
    response.json({ delivery: control.delivery })
  })
  router.put('/control/delivery', function setDelivery (request, response) {
    const delivery = readField(request.body, 'delivery', z.enum(deliveries))
    if (delivery === null) {
      throw new HttpError(400, 'INVALID_DELIVERY'
        , `Send delivery as one of ${deliveries.join(', ')}`)
    }
    control.delivery = delivery
    logger.info({ delivery }, `${name} simulator delivery changed`)
    response.json({ delivery })
  })
  return router
}

// What is notified: the full state of one thing, with its version
// (ADR-0007, ADR-0012).
export interface Notice {
  id: string
  callbackUrl: string
  version: number
}

export interface NotifierOptions<N extends Notice> {
  // Names the notices in the logs, like "CNA notice".
  name: string
  // The log field that carries the id, like registrationRequestId.
  idField: string
  // The claims of the JWT besides its subject, the id.
  claimsOf: (notice: N) => JWTPayload
  // Extra log fields of a delivered or given up notice, like its status.
  logFieldsOf: (notice: N) => object
  sign: SignJwt
  logger: Logger
  control: DeliveryControl
  // Attempts after the first one, when the backend does not answer 2xx.
  retries: number
  retryDelayMs: number
  timeoutMs: number
}

export interface Notifier<N extends Notice> {
  notify: (notice: N) => void
  // Resolves when no notice is being delivered, so tests can wait for them.
  whenIdle: () => Promise<void>
}

export function createNotifier<N extends Notice> (
  options: NotifierOptions<N>
): Notifier<N> {
  const held = new Map<string, N>()
  const inFlight = new Set<Promise<void>>()
  const { logger, name, idField } = options

  // The JWT carries the full state and its version. Each attempt is signed
  // again, so a late retry is not rejected as expired.
  async function attempt (notice: N): Promise<boolean> {
    const token = await options.sign(notice.id, options.claimsOf(notice))
    try {
      const response = await fetch(notice.callbackUrl, {
        method: 'POST'
        , headers: { 'content-type': 'application/jwt' }
        , body: token
        , signal: AbortSignal.timeout(options.timeoutMs)
      })
      if (!response.ok) {
        logger.warn({ [idField]: notice.id
          , error: new Error(`The backend answered ${response.status}`) }
        , `${name} not confirmed`)
      }
      return response.ok
    } catch (error) {
      logger.warn({ error, [idField]: notice.id }
        , `${name} did not reach the backend`)
      return false
    }
  }

  // A limited number of retries, then the notice is given up.
  async function deliver (notice: N): Promise<void> {
    const fields = { [idField]: notice.id, noticeVersion: notice.version
      , ...options.logFieldsOf(notice) }
    for (let attempts = 1; attempts <= options.retries + 1; attempts++) {
      if (await attempt(notice)) {
        logger.info({ ...fields, attempts }, `${name} delivered`)
        return
      }
      if (attempts <= options.retries) {
        await wait(options.retryDelayMs)
      }
    }
    logger.warn({ ...fields, attempts: options.retries + 1 }
      , `${name} given up`)
  }

  async function deliverInOrder (notices: N[]): Promise<void> {
    for (const notice of notices) {
      await deliver(notice)
    }
  }

  function track (delivery: Promise<void>): void {
    const tracked = delivery.catch(function logFailure (error: unknown) {
      logger.error({ error }, `${name} delivery failed`)
    }).finally(function untrack () {
      inFlight.delete(tracked)
    })
    inFlight.add(tracked)
  }

  return {
    notify: function notify (notice) {
      const { delivery } = options.control
      if (delivery === 'lost') {
        logger.info({ [idField]: notice.id, noticeVersion: notice.version }
          , `${name} lost on purpose`)
        return
      }
      const previous = held.get(notice.id) ?? null
      if (delivery === 'out-of-order' && previous === null) {
        held.set(notice.id, notice)
        logger.info({ [idField]: notice.id, noticeVersion: notice.version }
          , `${name} held for later`)
        return
      }
      held.delete(notice.id)
      const notices = [notice]
      if (previous !== null) {
        notices.push(previous)
      }
      if (delivery === 'duplicate') {
        notices.push(notice)
      }
      track(deliverInOrder(notices))
    }
    , whenIdle: async function whenIdle () {
      while (inFlight.size > 0) {
        await Promise.all(inFlight)
      }
    }
  }
}
