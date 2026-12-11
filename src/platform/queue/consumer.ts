import { type Job, Queue, Worker } from 'bullmq'
import { Redis } from 'ioredis'
import { ExternalServiceUnavailableError } from '../external-service'
import type { Logger } from '../logger'
import type { QueuedNotice } from './producer'

// Processes one notice. It closes the notice in the transaction of its
// result, and throws to have BullMQ try it again later (ADR-0005).
export type NoticeHandler = (notice: QueuedNotice) => Promise<void>

export interface QueueConsumerOptions {
  redisUrl: string
  // The entry point of the process says which function of which module
  // handles each notice type, so platform/ knows no module (ADR-0005).
  handlers: Record<string, NoticeHandler>
  // How many notices of each type are processed at once.
  concurrency: number
  logger: Logger
  // Keeps the queues of the tests apart from the ones of the demo.
  prefix?: string
}

export interface QueueConsumer {
  // Waits for the notices in progress and stops.
  close: () => Promise<void>
}

// One BullMQ worker per notice type, each on its own queue. Only
// platform/queue/ knows BullMQ and its Redis client.
export function startQueueConsumer (
  options: QueueConsumerOptions
): QueueConsumer {
  const { logger } = options
  const consumers = Object.entries(options.handlers).map(
    function consume ([type, handler]) {
      // BullMQ waits for jobs on this connection, so it must keep retrying a
      // command while Redis is down instead of failing it.
      const connection = new Redis(options.redisUrl
        , { maxRetriesPerRequest: null })
      const queue = new Queue(type, { connection, prefix: options.prefix })
      const worker = new Worker(type, async function processJob (job) {
        try {
          await handler(toNotice(job))
        } catch (error) {
          await deferWhileCircuitOpen(queue, logger, job, error)
          throw error
        }
      }, { connection, concurrency: options.concurrency
        , prefix: options.prefix })
      worker.on('failed', function onFailed (job, error) {
        logFailure(logger, job, error)
      })
      worker.on('error', function onError (error) {
        logger.warn({ error }, 'Queue consumer connection failed')
      })
      return { worker, queue, connection }
    })

  return {
    close: async function close () {
      await Promise.all(consumers.map(async function closeWorker (
        { worker, queue }
      ) {
        await worker.close()
        await queue.close()
      }))
      // A connection passed to BullMQ stays open after its worker closes.
      for (const { connection } of consumers) {
        connection.disconnect()
      }
    }
  }
}

// While the circuit of a service is open every call fails at once, so the
// attempts of BullMQ would run out before the service is tried again. The
// job goes back to the queue without spending an attempt, and the queue
// waits until the circuit tries the service again: the rolls wait for the
// AI to come back (criteria.md, features/stage-9-load-tests.md). Any other
// error is left to the attempts of BullMQ.
async function deferWhileCircuitOpen (
  queue: Queue
  , logger: Logger
  , job: Job
  , error: unknown
): Promise<void> {
  if (!(error instanceof ExternalServiceUnavailableError)
    || error.retryAfterMs === null) {
    return
  }
  await queue.rateLimit(error.retryAfterMs)
  logger.warn({ noticeId: job.id ?? null, type: job.name
    , service: error.service, circuitOpen: true }
  , 'Queue waits for the circuit of the service')
  throw Worker.RateLimitError()
}

function toNotice (job: Job): QueuedNotice {
  if (job.id === undefined) {
    throw new Error(`Job of ${job.name} without id`)
  }
  return { id: job.id, type: job.name
    , payload: job.data as Record<string, unknown> }
}

// A failure is retried by BullMQ. After the last attempt the job is removed
// and its notice stays open, so the relay resends it later (ADR-0005).
function logFailure (
  logger: Logger
  , job: Job | undefined
  , error: Error
): void {
  const attempts = job?.attemptsMade ?? null
  const fields = { noticeId: job?.id ?? null, type: job?.name ?? null
    , attempts, error }
  if (attempts !== null && attempts >= (job?.opts.attempts ?? 1)) {
    logger.error(fields, 'Notice failed in all its attempts, resent later')
    return
  }
  logger.warn(fields, 'Notice failed, retrying')
}
