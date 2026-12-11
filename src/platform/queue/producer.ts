import { once } from 'node:events'
import { Queue } from 'bullmq'
import { Redis } from 'ioredis'
import type { JobRetries } from '../config'
import type { Logger } from '../logger'
import { withTimeout } from '../timeout'
import type { Notice } from './outbox'

export interface QueuedNotice extends Notice {
  id: string
}

export interface QueueProducer {
  add: (notice: QueuedNotice) => Promise<void>
  // How many jobs of the type are in each state (ADR-0009).
  counts: (type: string) => Promise<Record<string, number>>
  close: () => Promise<void>
}

export interface QueueProducerOptions {
  redisUrl: string
  job: JobRetries
  timeoutMs: number
  logger: Logger
  // Keeps the queues of the tests apart from the ones of the demo.
  prefix?: string
}

// One BullMQ queue per notice type, so each process only gets the notices it
// handles (ADR-0005). All the queues share one connection. Only
// platform/queue/ knows BullMQ and its Redis client.
export function createQueueProducer (
  options: QueueProducerOptions
): QueueProducer {
  // Without the offline queue a command fails at once while Redis is down.
  const redis = new Redis(options.redisUrl, { enableOfflineQueue: false })
  redis.on('error', function onError (error) {
    options.logger.warn({ error }, 'Queue connection failed')
  })
  const queues = new Map<string, Queue>()

  function queueFor (type: string): Queue {
    const existing = queues.get(type)
    if (existing !== undefined) {
      return existing
    }
    const queue = new Queue(type, { connection: redis, prefix: options.prefix })
    queues.set(type, queue)
    return queue
  }

  async function readCounts (type: string): Promise<Record<string, number>> {
    await connected(redis)
    return await queueFor(type).getJobCounts('waiting', 'active', 'delayed'
      , 'failed')
  }

  async function send (notice: QueuedNotice): Promise<void> {
    await connected(redis)
    // The notice id is the job id, so BullMQ ignores a resend while the job
    // is still in Redis. A job that ends, well or after all its attempts,
    // is removed: an open notice is resent as a new job (ADR-0005).
    await queueFor(notice.type).add(notice.type, notice.payload, {
      jobId: notice.id
      , attempts: options.job.attempts
      , backoff: { type: 'exponential', delay: options.job.backoffMs }
      , removeOnComplete: true
      , removeOnFail: true
    })
  }

  // BullMQ and ioredis wait for Redis without a limit, as when Redis is
  // paused or the connection is half open. An add given up on may still
  // reach Redis later: it carries the notice id, so the resend is ignored.
  return {
    add: async function add (notice) {
      await withTimeout(send(notice), options.timeoutMs, 'Queue')
    }
    , counts: async function counts (type) {
      return await withTimeout(readCounts(type), options.timeoutMs, 'Queue')
    }
    , close: async function close () {
      await Promise.all([...queues.values()].map(function closeQueue (queue) {
        return queue.close()
      }))
      // A shared connection stays open after its queues close.
      redis.disconnect()
    }
  }
}

// While Redis is down, fail at once instead of waiting with the outbox rows
// locked. A connection attempt in progress, as right after starting, is
// awaited: the timeout of add bounds it.
async function connected (redis: Redis): Promise<void> {
  if (redis.status === 'connecting' || redis.status === 'connect') {
    // Rejects if the connection emits an error first.
    await once(redis, 'ready')
  }
  if (redis.status !== 'ready') {
    throw new Error(`Queue connection is ${redis.status}`)
  }
}

