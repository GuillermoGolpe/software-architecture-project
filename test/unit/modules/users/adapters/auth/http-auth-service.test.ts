import {
  createHttpAuthService
} from '../../../../../../src/modules/users/adapters/auth/http-auth-service'
import {
  createExternalServiceClient
  , ExternalServiceUnavailableError
} from '../../../../../../src/platform/external-service'
import { createLogger } from '../../../../../../src/platform/logger'
import type {
  RequestBehavior
} from '../../../../../../src/simulators/shared/control'
import { captureLogs } from '../../../../platform/log-capture'
import {
  startSimulator
  , stopSimulators
} from '../../../../simulators/auth/running-simulator'

// The timeout leaves room for hashing the password while the other test
// files run in parallel.
const POLICY = {
  timeoutMs: 1000
  , retries: 1
  , retryDelayMs: 1
  , failureThreshold: 10
  , openMs: 1000
}

async function setUp (behavior: RequestBehavior): Promise<
  ReturnType<typeof createHttpAuthService>
> {
  const simulator = await startSimulator({ behavior })
  const logger = createLogger('silent', captureLogs().destination)
  return createHttpAuthService(simulator.url
    , createExternalServiceClient('auth', POLICY, logger))
}

describe('createHttpAuthService', function describeHttpAuthService () {
  afterAll(stopSimulators)

  it('creates an account and gets the same sub on a repeated one'
    , async function createsAccount () {
      const auth = await setUp({ mode: 'success', delayMs: 0 })
      const first = await auth.createAccount('ana@example.com', 'secret')
      const second = await auth.createAccount('ana@example.com', 'secret')
      expect(first).toEqual({
        status: 'created'
        , sub: expect.any(String) as string
      })
      expect(second).toEqual(first)
    })

  it('reports a taken email', async function reportsConflict () {
    const auth = await setUp({ mode: 'success', delayMs: 0 })
    await auth.createAccount('ana@example.com', 'secret')
    expect(await auth.createAccount('ana@example.com', 'other'))
      .toEqual({ status: 'conflict' })
  })

  it('reports a rejection without retrying', async function reportsReject () {
    const auth = await setUp({ mode: 'reject', delayMs: 0 })
    expect(await auth.createAccount('ana@example.com', 'secret'))
      .toEqual({ status: 'rejected' })
  })

  it('gives up when the service is down', async function givesUpWhenDown () {
    const auth = await setUp({ mode: 'down', delayMs: 0 })
    await expect(auth.createAccount('ana@example.com', 'secret'))
      .rejects.toBeInstanceOf(ExternalServiceUnavailableError)
  })

  it('gives up when the service is slower than the timeout'
    , async function givesUpWhenSlow () {
      const auth = await setUp({
        mode: 'delay'
        , delayMs: POLICY.timeoutMs + 500
      })
      await expect(auth.createAccount('ana@example.com', 'secret'))
        .rejects.toBeInstanceOf(ExternalServiceUnavailableError)
    })

  it('logs in and reports wrong credentials', async function logsIn () {
    const auth = await setUp({ mode: 'success', delayMs: 0 })
    await auth.createAccount('ana@example.com', 'secret')
    expect(await auth.createSession('ana@example.com', 'secret'))
      .toEqual({ status: 'created', token: expect.any(String) as string })
    expect(await auth.createSession('ana@example.com', 'wrong'))
      .toEqual({ status: 'invalid-credentials' })
  })

  it('completes the registration when the first response is lost'
    , async function survivesLostResponse () {
      const auth = await setUp({ mode: 'duplicate', delayMs: 0 })
      expect(await auth.createAccount('ana@example.com', 'secret'))
        .toEqual({ status: 'created', sub: expect.any(String) as string })
    })
})
