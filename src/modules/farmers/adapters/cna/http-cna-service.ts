import type {
  ExternalServiceClient
  , ExternalServicePolicy
} from '../../../../platform/external-service'
import {
  isClientError
  , postJson
  , serviceFailure
} from '../../../../platform/http-client'
import type { CnaAnswer, CnaService } from '../../application/ports'

// "Cierta cantidad de reintentos con timeouts" (criteria.md), plus the
// circuit breaker of ADR-0003, like the authentication service. Fixed here
// for the same reason as the times of the authentication service.
export const CNA_SERVICE_POLICY: ExternalServicePolicy = {
  timeoutMs: 2000
  , retries: 2
  , retryDelayMs: 200
  , failureThreshold: 3
  , openMs: 10_000
}

const HTTP_ACCEPTED = 202
const HTTP_OK = 200

// callbackUrl comes from the configuration, never from the client, and goes
// with every submission (ADR-0007).
export function createHttpCnaService (
  baseUrl: string
  , callbackUrl: string
  , client: ExternalServiceClient
): CnaService {
  return {
    submit: function submit (submission) {
      return client.call('submitRegistration', async function post (signal) {
        const response = await postJson(`${baseUrl}/registration-requests`
          , { ...submission, callbackUrl }, signal)
        return toCnaAnswer(response)
      })
    }
  }
}

// 200 is the answer to a retried submission the CNA already had.
function toCnaAnswer (response: Response): CnaAnswer {
  if (response.status === HTTP_ACCEPTED || response.status === HTTP_OK) {
    return { status: 'accepted' }
  }
  if (isClientError(response)) {
    return { status: 'rejected' }
  }
  throw serviceFailure('cna', response)
}
