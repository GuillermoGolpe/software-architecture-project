import {
  createExternalCallMeasures
  , createExternalServiceClient
  , ExternalServiceUnavailableError
  , type ExternalServicePolicy
  , maxCallMs
} from '../../../src/platform/external-service'
import { createLogger } from '../../../src/platform/logger'
import { createInMemoryMetrics } from '../../../src/platform/metrics/in-memory'
import { captureLogs, type LogLine } from './log-capture'

const POLICY: ExternalServicePolicy = {
  timeoutMs: 50
  , retries: 2
  , retryDelayMs: 1
  , failureThreshold: 2
  , openMs: 100
}

function setUp (): {
  client: ReturnType<typeof createExternalServiceClient>
  lines: LogLine[]
} {
  const { destination, lines } = captureLogs()
  const client = createExternalServiceClient('auth', POLICY
    , createLogger('info', destination))
  return { client, lines }
}

// An attempt that fails the given number of times and then answers.
function failingTimes (failures: number): {
  attempt: () => Promise<string>
  calls: () => number
} {
  let calls = 0
  return {
    attempt: async function attempt () {
      calls++
      await Promise.resolve()
      if (calls <= failures) {
        throw new Error('service failed')
      }
      return 'answer'
    }
    , calls: function countCalls () {
      return calls
    }
  }
}

function waitMs (ms: number): Promise<void> {
  return new Promise(function resolveLater (resolve) {
    setTimeout(resolve, ms)
  })
}

describe('createExternalServiceClient', function describeClient () {
  it('returns the answer and logs the call', async function answers () {
    const { client, lines } = setUp()
    const result = await client.call('createAccount', failingTimes(0).attempt)
    expect(result).toBe('answer')
    expect(lines).toEqual([expect.objectContaining({
      level: 'info'
      , service: 'auth'
      , operation: 'createAccount'
      , attempts: 1
      , outcome: 'success'
      , durationMs: expect.any(Number) as number
    })])
  })

  it('retries a failure', async function retries () {
    const { client } = setUp()
    const service = failingTimes(2)
    expect(await client.call('createAccount', service.attempt)).toBe('answer')
    expect(service.calls()).toBe(3)
  })

  it('gives up after the retries', async function givesUp () {
    const { client, lines } = setUp()
    const service = failingTimes(3)
    await expect(client.call('createAccount', service.attempt))
      .rejects.toBeInstanceOf(ExternalServiceUnavailableError)
    expect(service.calls()).toBe(3)
    expect(lines).toEqual([expect.objectContaining({
      level: 'warn', service: 'auth', outcome: 'failure'
    })])
  })

  it('stops waiting for an attempt after the timeout'
    , async function timesOut () {
      const { client } = setUp()
      const neverAnswers = function neverAnswers (): Promise<string> {
        return new Promise(function pending () {
          // Never settles, like a service that does not answer.
        })
      }
      const startedAt = performance.now()
      await expect(client.call('createAccount', neverAnswers))
        .rejects.toBeInstanceOf(ExternalServiceUnavailableError)
      const attempts = POLICY.retries + 1
      expect(performance.now() - startedAt)
        .toBeGreaterThanOrEqual(attempts * POLICY.timeoutMs - 5)
    })

  it('opens the circuit and then fails fast without calling'
    , async function opensCircuit () {
      const { client } = setUp()
      const service = failingTimes(Infinity)
      for (let call = 0; call < POLICY.failureThreshold; call++) {
        await expect(client.call('createAccount', service.attempt))
          .rejects.toBeInstanceOf(ExternalServiceUnavailableError)
      }
      const callsWhenOpened = service.calls()

      await expect(client.call('createAccount', service.attempt))
        .rejects.toBeInstanceOf(ExternalServiceUnavailableError)
      expect(service.calls()).toBe(callsWhenOpened)
    })

  it('says how long the circuit stays open, and nothing when the service '
    + 'itself failed', async function saysRetryAfter () {
    const { client } = setUp()
    const service = failingTimes(Infinity)
    const failures: ExternalServiceUnavailableError[] = []
    for (let call = 0; call <= POLICY.failureThreshold; call++) {
      await client.call('createAccount', service.attempt)
        .catch((error: unknown) => {
          if (error instanceof ExternalServiceUnavailableError) {
            failures.push(error)
          }
        })
    }

    const [failed] = failures
    const skipped = failures[POLICY.failureThreshold]
    expect(failed.retryAfterMs).toBeNull()
    expect(skipped.retryAfterMs).toBeGreaterThan(0)
    // At least 1 s, while the trial call may run: more than this openMs.
    expect(skipped.retryAfterMs).toBeLessThanOrEqual(
      Math.max(POLICY.openMs, 1000))
  })

  it('lets one attempt through after the open period, and closes on success'
    , async function closesCircuit () {
      const { client } = setUp()
      const failing = failingTimes(Infinity)
      for (let call = 0; call < POLICY.failureThreshold; call++) {
        await expect(client.call('createAccount', failing.attempt))
          .rejects.toBeInstanceOf(ExternalServiceUnavailableError)
      }
      await waitMs(POLICY.openMs)

      const recovered = failingTimes(0)
      expect(await client.call('createAccount', recovered.attempt))
        .toBe('answer')
      // Closed again: a new failure is retried before giving up.
      const failingAgain = failingTimes(1)
      expect(await client.call('createAccount', failingAgain.attempt))
        .toBe('answer')
      expect(failingAgain.calls()).toBe(2)
    })

  it('lets only one of several concurrent calls try after the open period'
    , async function singleTrial () {
      const { client } = setUp()
      const failing = failingTimes(Infinity)
      for (let call = 0; call < POLICY.failureThreshold; call++) {
        await expect(client.call('createAccount', failing.attempt))
          .rejects.toBeInstanceOf(ExternalServiceUnavailableError)
      }
      await waitMs(POLICY.openMs)

      const recovered = failingTimes(0)
      const results = await Promise.allSettled([
        client.call('createAccount', recovered.attempt)
        , client.call('createAccount', recovered.attempt)
      ])

      expect(recovered.calls()).toBe(1)
      expect(results.map(function toStatus (result) {
        return result.status
      })).toEqual(['fulfilled', 'rejected'])
    })

  it('reopens the circuit when the attempt after the open period fails'
    , async function reopensCircuit () {
      const { client } = setUp()
      const service = failingTimes(Infinity)
      for (let call = 0; call < POLICY.failureThreshold; call++) {
        await expect(client.call('createAccount', service.attempt))
          .rejects.toBeInstanceOf(ExternalServiceUnavailableError)
      }
      await waitMs(POLICY.openMs)
      const before = service.calls()

      await expect(client.call('createAccount', service.attempt))
        .rejects.toBeInstanceOf(ExternalServiceUnavailableError)
      await expect(client.call('createAccount', service.attempt))
        .rejects.toBeInstanceOf(ExternalServiceUnavailableError)
      expect(service.calls()).toBe(before + 1)
    })
})

describe('maxCallMs', function describeMaxCallMs () {
  it('adds every attempt timing out and the waits between them'
    , function addsAttempts () {
      // Three attempts of 50 ms and two waits of 1 ms.
      expect(maxCallMs(POLICY)).toBe(152)
    })
})

describe('createExternalCallMeasures', function describeMeasures () {
  it('counts each call once with its result, and its duration'
    , async function countsCalls () {
      const metrics = createInMemoryMetrics()
      const client = createExternalServiceClient('auth', POLICY
        , createLogger('silent'), createExternalCallMeasures(metrics))
      const { attempt } = failingTimes(1)
      await client.call('createSession', attempt)
      await expect(client.call('createSession', failingTimes(9).attempt))
        .rejects.toThrow(ExternalServiceUnavailableError)

      // The retry of the first call is not a second call.
      expect(metrics.count('external_calls_total'
        , { service: 'auth', outcome: 'success' })).toBe(1)
      expect(metrics.count('external_calls_total'
        , { service: 'auth', outcome: 'failure' })).toBe(1)
      expect(metrics.observations('external_call_seconds'
        , { service: 'auth' })).toHaveLength(2)
    })

  it('counts a call the open circuit skips', async function countsOpen () {
    const metrics = createInMemoryMetrics()
    const client = createExternalServiceClient('cna', POLICY
      , createLogger('silent'), createExternalCallMeasures(metrics))
    for (let i = 0; i < POLICY.failureThreshold + 1; i++) {
      await expect(client.call('submit', failingTimes(9).attempt))
        .rejects.toThrow(ExternalServiceUnavailableError)
    }

    expect(metrics.count('external_calls_total'
      , { service: 'cna', outcome: 'circuit-open' })).toBe(1)
  })
})
