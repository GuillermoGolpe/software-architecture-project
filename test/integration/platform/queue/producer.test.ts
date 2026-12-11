import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer, type AddressInfo, type Socket } from 'node:net'
import { Queue } from 'bullmq'
import { requireVariable } from '../../../../src/platform/config'
import { createLogger } from '../../../../src/platform/logger'
import {
  createQueueProducer
  , type QueueProducer
} from '../../../../src/platform/queue/producer'

const TYPE = 'roll-registered'
const JOB = { attempts: 5, backoffMs: 2000 }
const TIMEOUT_MS = 500
// Nothing listens on this port, like Redis down.
const UNREACHABLE_REDIS_URL = 'redis://127.0.0.1:1'
const FAIL_FAST_MS = 2000

function redisUrl (): string {
  return requireVariable(process.env, 'REDIS_URL')
}

function createProducer (url: string, prefix: string): QueueProducer {
  return createQueueProducer({
    redisUrl: url
    , job: JOB
    , timeoutMs: TIMEOUT_MS
    , logger: createLogger('silent')
    , prefix
  })
}

// Runs against the Redis of Docker Compose, each test with its own prefix so
// it never touches the queues of the demo.
describe('queue producer', function describeProducer () {
  let prefix: string
  let producer: QueueProducer
  let queue: Queue

  beforeEach(function createQueues () {
    prefix = `test-${randomUUID()}`
    producer = createProducer(redisUrl(), prefix)
    queue = new Queue(TYPE, { connection: { url: redisUrl() }, prefix })
  })

  afterEach(async function removeQueues () {
    await producer.close()
    await queue.obliterate({ force: true })
    await queue.close()
  })

  it('adds a job with the notice id and the retries of the config'
    , async function addsJob () {
      const id = randomUUID()
      await producer.add({ id, type: TYPE, payload: { rollId: 'r' } })

      const job = await queue.getJob(id)
      expect(job?.data).toEqual({ rollId: 'r' })
      expect(job?.opts).toMatchObject({
        attempts: JOB.attempts
        , backoff: { type: 'exponential', delay: JOB.backoffMs }
      })
    })

  it('ignores a resend while the job is still in Redis'
    , async function ignoresResend () {
      const id = randomUUID()
      await producer.add({ id, type: TYPE, payload: { rollId: 'r' } })
      await producer.add({ id, type: TYPE, payload: { rollId: 'r' } })
      expect(await queue.getJobCounts('wait')).toEqual({ wait: 1 })
    })
})

describe('queue producer with Redis down', function describeRedisDown () {
  it('fails at once instead of waiting', async function failsFast () {
    const producer = createProducer(UNREACHABLE_REDIS_URL, 'unused')
    const started = Date.now()
    await expect(producer.add({ id: randomUUID(), type: TYPE, payload: {} }))
      .rejects.toThrow()
    expect(Date.now() - started).toBeLessThan(FAIL_FAST_MS)
    await producer.close()
  })
})

// Accepts the connection and never answers, like a paused Redis.
describe('queue producer with Redis not answering'
  , function describeSilentRedis () {
    it('gives up after the timeout', async function givesUp () {
      const sockets: Socket[] = []
      const server = createServer(function hold (socket) {
        sockets.push(socket)
      })
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      const { port } = server.address() as AddressInfo
      const producer = createProducer(`redis://127.0.0.1:${port}`, 'unused')

      await expect(producer.add({ id: randomUUID(), type: TYPE, payload: {} }))
        .rejects.toThrow(`Queue did not answer within ${TIMEOUT_MS} ms`)

      await producer.close()
      for (const socket of sockets) {
        socket.destroy()
      }
      server.close()
    })
  })
