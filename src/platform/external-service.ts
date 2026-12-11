import { setTimeout as wait } from 'node:timers/promises'
import type { Logger } from './logger'
import type { Metrics } from './metrics/metrics'

export type ExternalServiceName = 'ai' | 'cna' | 'auth' | 'payments'

export interface ExternalServicePolicy {
  timeoutMs: number
  retries: number
  retryDelayMs: number
  // Consecutive failed calls that open the circuit.
  failureThreshold: number
  // How long the circuit stays open before it lets one call through.
  openMs: number
}

// The longest a call may take: every attempt timing out, with the waits
// between them, as createExternalServiceClient tries.
export function maxCallMs (policy: ExternalServicePolicy): number {
  return (policy.retries + 1) * policy.timeoutMs
    + policy.retries * policy.retryDelayMs
}

export class ExternalServiceUnavailableError extends Error {
  readonly service: ExternalServiceName
  // While the circuit is open, how long until it tries the service again;
  // null when the service itself failed. A queue waits that long instead of
  // spending its attempts (features/stage-9-load-tests.md).
  readonly retryAfterMs: number | null

  constructor (
    service: ExternalServiceName
    , options?: ErrorOptions & { retryAfterMs?: number }
  ) {
    super(`The ${service} service is unavailable`, options)
    this.name = 'ExternalServiceUnavailableError'
    this.service = service
    this.retryAfterMs = options?.retryAfterMs ?? null
  }
}

// After the open period, the circuit stays open while its single trial call
// runs: a caller waits at least this before asking again.
const MIN_RETRY_AFTER_MS = 1000

// An attempt resolves with the answer of the service, including a definitive
// rejection like a wrong password. It throws only when the service failed or
// did not answer, which is what gets retried.
export type Attempt<T> = (signal: AbortSignal) => Promise<T>

export interface ExternalServiceClient {
  call: <T>(operation: string, attempt: Attempt<T>) => Promise<T>
}

export type CallOutcome = 'success' | 'failure' | 'circuit-open'

// What each external call adds to the metrics of R7 (ADR-0009): one count
// per call with its result, and its duration.
export interface ExternalCallMeasures {
  record: (
    service: ExternalServiceName
    , outcome: CallOutcome
    , seconds: number
  ) => void
}

// One per process: every client of the process shares its metrics.
export function createExternalCallMeasures (
  metrics: Metrics
): ExternalCallMeasures {
  const calls = metrics.counter({
    name: 'external_calls_total'
    , help: 'Calls to external services, by service and result'
    , labelNames: ['service', 'outcome']
  })
  const duration = metrics.histogram({
    name: 'external_call_seconds'
    , help: 'Duration of the calls to external services, with retries'
    , labelNames: ['service']
    , buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60]
  })
  return {
    record: function record (service, outcome, seconds) {
      calls.inc({ service, outcome })
      duration.observe({ service }, seconds)
    }
  }
}

// Timeout per attempt, a few retries and a circuit breaker, the same for
// every external service (ADR-0003, R3). Each call logs the service, its
// duration and its result, and counts them in the metrics (R7).
export function createExternalServiceClient (
  service: ExternalServiceName
  , policy: ExternalServicePolicy
  , logger: Logger
  , measures: ExternalCallMeasures | null = null
): ExternalServiceClient {
  let consecutiveFailures = 0
  let openedAt: number | null = null
  let trialInFlight = false

  // Open while the open period lasts, and also after it while the single
  // trial call is still running: concurrent calls fail fast meanwhile.
  function isOpen (): boolean {
    if (openedAt === null) {
      return false
    }
    return Date.now() - openedAt < policy.openMs || trialInFlight
  }

  function retryAfterMs (): number {
    const openFor = policy.openMs - (Date.now() - (openedAt ?? Date.now()))
    return Math.max(openFor, MIN_RETRY_AFTER_MS)
  }

  async function attemptWithRetries<T> (attempt: Attempt<T>): Promise<{
    result: T
    attempts: number
  }> {
    // Once the open period ends, a single attempt decides whether the
    // circuit closes again.
    const maxAttempts = openedAt === null ? policy.retries + 1 : 1
    let lastError: unknown = null
    for (let attempts = 1; attempts <= maxAttempts; attempts++) {
      try {
        return { result: await attemptWithin(attempt, policy.timeoutMs)
          , attempts }
      } catch (error) {
        lastError = error
        if (attempts < maxAttempts) {
          await wait(policy.retryDelayMs)
        }
      }
    }
    throw lastError
  }

  return {
    call: async function call (operation, attempt) {
      if (isOpen()) {
        logger.warn({ service, operation, outcome: 'circuit-open' }
          , 'External call skipped')
        measures?.record(service, 'circuit-open', 0)
        throw new ExternalServiceUnavailableError(service
          , { retryAfterMs: retryAfterMs() })
      }
      const startedAt = performance.now()
      const isTrial = openedAt !== null
      trialInFlight = isTrial
      try {
        const { result, attempts } = await attemptWithRetries(attempt)
        consecutiveFailures = 0
        openedAt = null
        const elapsedMs = performance.now() - startedAt
        logger.info({ service, operation, attempts, outcome: 'success'
          , durationMs: Math.round(elapsedMs) }
        , 'External call succeeded')
        measures?.record(service, 'success', elapsedMs / 1000)
        return result
      } catch (error) {
        consecutiveFailures++
        if (openedAt !== null
          || consecutiveFailures >= policy.failureThreshold) {
          openedAt = Date.now()
        }
        const elapsedMs = performance.now() - startedAt
        logger.warn({ service, operation, outcome: 'failure', error
          , circuitOpen: openedAt !== null
          , durationMs: Math.round(elapsedMs) }
        , 'External call failed')
        measures?.record(service, 'failure', elapsedMs / 1000)
        throw new ExternalServiceUnavailableError(service, { cause: error })
      } finally {
        if (isTrial) {
          trialInFlight = false
        }
      }
    }
  }
}

// Unlike withTimeout (src/platform/timeout.ts), it also tells the attempt to
// stop, through its abort signal, and gives up even if the attempt ignores it.
async function attemptWithin<T> (
  attempt: Attempt<T>
  , timeoutMs: number
): Promise<T> {
  const signal = AbortSignal.timeout(timeoutMs)
  const timedOut = new Promise<never>(function rejectOnAbort (resolve, reject) {
    signal.addEventListener('abort', function onAbort () {
      reject(new Error(`No answer after ${timeoutMs} ms`))
    })
  })
  return await Promise.race([attempt(signal), timedOut])
}
