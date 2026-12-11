import { z } from 'zod'
import type {
  ExternalServiceClient
  , ExternalServicePolicy
} from '../../../../platform/external-service'
import {
  isClientError
  , postJson
  , serviceFailure
} from '../../../../platform/http-client'
import { readField } from '../../../../platform/schemas'
import type {
  AccountCreation
  , AuthService
  , SessionCreation
} from '../../application/ports'

// "Cierta cantidad de reintentos con timeouts" (criteria.md), plus the
// circuit breaker of ADR-0003. Fixed here, unlike the times of the AI in
// .env: they do not depend on the model or the machine, and the check of
// the outbox resend time does not use them (ADR-0006).
export const AUTH_SERVICE_POLICY: ExternalServicePolicy = {
  timeoutMs: 2000
  , retries: 2
  , retryDelayMs: 200
  , failureThreshold: 3
  , openMs: 10_000
}

const HTTP_CREATED = 201
const HTTP_OK = 200
const HTTP_CONFLICT = 409
const HTTP_UNAUTHORIZED = 401

export function createHttpAuthService (
  baseUrl: string
  , client: ExternalServiceClient
): AuthService {
  function post (
    path: string
    , body: object
    , signal: AbortSignal
  ): Promise<Response> {
    return postJson(`${baseUrl}${path}`, body, signal)
  }

  return {
    createAccount: function createAccount (email, password) {
      return client.call('createAccount', async function postAccount (signal) {
        const response = await post('/accounts', { email, password }, signal)
        return await toAccountCreation(response)
      })
    }
    , createSession: function createSession (email, password) {
      return client.call('createSession', async function postSession (signal) {
        const response = await post('/sessions', { email, password }, signal)
        return await toSessionCreation(response)
      })
    }
  }
}

// A 5xx is a failure of the service and is retried. Any other answer is
// definitive.
async function toAccountCreation (
  response: Response
): Promise<AccountCreation> {
  if (response.status === HTTP_CREATED || response.status === HTTP_OK) {
    return { status: 'created', sub: await readText(response, 'sub') }
  }
  if (response.status === HTTP_CONFLICT) {
    return { status: 'conflict' }
  }
  if (isClientError(response)) {
    return { status: 'rejected' }
  }
  throw serviceFailure('auth', response)
}

async function toSessionCreation (
  response: Response
): Promise<SessionCreation> {
  if (response.status === HTTP_OK) {
    return { status: 'created', token: await readText(response, 'token') }
  }
  if (response.status === HTTP_UNAUTHORIZED) {
    return { status: 'invalid-credentials' }
  }
  if (isClientError(response)) {
    return { status: 'rejected' }
  }
  throw serviceFailure('auth', response)
}

async function readText (response: Response, field: string): Promise<string> {
  const value = readField(await response.json(), field, z.string())
  if (value === null) {
    throw new Error(`The auth service answered without ${field}`)
  }
  return value
}
