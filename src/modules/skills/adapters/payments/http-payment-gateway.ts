import type {
  ExternalServiceClient
  , ExternalServicePolicy
} from '../../../../platform/external-service'
import { postJson, serviceFailure } from '../../../../platform/http-client'
import type { PaymentGateway } from '../../application/ports'
import { type PaymentState, parsePaymentState } from '../../domain/purchase'

// "Cierta cantidad de reintentos con timeouts" (criteria.md), plus the
// circuit breaker of ADR-0003, like the CNA.
export const PAYMENTS_SERVICE_POLICY: ExternalServicePolicy = {
  timeoutMs: 2000
  , retries: 2
  , retryDelayMs: 200
  , failureThreshold: 3
  , openMs: 10_000
}

const HTTP_NOT_FOUND = 404
// How the gateway refuses to take a payment. Any other 4xx, like a wrong
// callback URL, is a failure of the integration, not of the payment.
const HTTP_REFUSED = 422

// A refusal to take the payment ends the purchase: there is no payment to
// wait for, and no gateway version yet.
const REFUSED: PaymentState = { status: 'REJECTED', version: 1 }

// callbackUrl comes from the configuration and goes with every start.
export function createHttpPaymentGateway (
  baseUrl: string
  , callbackUrl: string
  , client: ExternalServiceClient
): PaymentGateway {
  return {
    start: function start (purchaseId, amount) {
      return client.call('startPayment', async function post (signal) {
        const response = await postJson(`${baseUrl}/payments`
          , { purchaseId, amount, callbackUrl }, signal)
        if (response.ok) {
          return await readPaymentState(response)
        }
        if (response.status === HTTP_REFUSED) {
          return REFUSED
        }
        throw serviceFailure('payments', response)
      })
    }
    , find: function find (purchaseId) {
      return client.call('findPayment', async function get (signal) {
        const response = await fetch(`${baseUrl}/payments/${purchaseId}`
          , { signal })
        if (response.status === HTTP_NOT_FOUND) {
          return null
        }
        if (!response.ok) {
          throw serviceFailure('payments', response)
        }
        return await readPaymentState(response)
      })
    }
  }
}

// An answer without a valid state is a failure of the gateway, retried.
async function readPaymentState (response: Response): Promise<PaymentState> {
  const state = parsePaymentState(await response.json())
  if (state === null) {
    throw new Error('The payments service answered an invalid state')
  }
  return state
}
