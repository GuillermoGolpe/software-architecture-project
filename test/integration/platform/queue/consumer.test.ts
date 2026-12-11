import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { Queue } from 'bullmq'
import { requireVariable } from '../../../../src/platform/config'
import {
  ExternalServiceUnavailableError
} from '../../../../src/platform/external-service'
import { createLogger } from '../../../../src/platform/logger'
import {
  type NoticeHandler
  , type QueueConsumer
  , startQueueConsumer
} from '../../../../src/platform/queue/consumer'
import {
  createQueueProducer
  , type QueueProducer
} from '../../../../src/platform/queue/producer'
import { captureLogs } from '../../../unit/platform/log-capture'

const TYPE = 'roll-registered'
const JOB = { attempts: 2, backoffMs: 10 }
const CHECK_EVERY_MS = 20

// Checks again until the check passes or Jest times the test out.
async function eventually (check: () => boolean): Promise<void> {
  while (!check()) {
    await wait(CHECK_EVERY_MS)
  }
}

// Runs against the Redis of Docker Compose, each test with its own prefix so
// it never touches the queues of the demo.
describe('queue consumer', function describeConsumer () {
  const logs = captureLogs()
  let prefix: string
  let producer: QueueProducer
  let consumer: QueueConsumer | null

  function start (handler: NoticeHandler): void {
    consumer = startQueueConsumer({
      redisUrl: requireVariable(process.env, 'REDIS_URL')
      , handlers: { [TYPE]: handler }
      , concurrency: 1
      , logger: createLogger('info', logs.destination)
      , prefix
    })
  }

  beforeEach(function createQueues () {
    prefix = `test-${randomUUID()}`
    logs.lines.splice(0)
    consumer = null
    producer = createQueueProducer({
      redisUrl: requireVariable(process.env, 'REDIS_URL')
      , job: JOB
      , timeoutMs: 2000
      , logger: createLogger('silent')
      , prefix
    })
  })

  afterEach(async function removeQueues () {
    await consumer?.close()
    await producer.close()
    const queue = new Queue(TYPE, {
      connection: { url: requireVariable(process.env, 'REDIS_URL') }
      , prefix
    })
    await queue.obliterate({ force: true })
    await queue.close()
  })

  it('hands each notice to the handler of its type, with its id'
    , async function handsNotice () {
      const handled: unknown[] = []
      start(async function handle (notice) {
        await Promise.resolve()
        handled.push(notice)
      })
      const id = randomUUID()
      await producer.add({ id, type: TYPE, payload: { rollId: 'r' } })

      await eventually(() => handled.length === 1)
      expect(handled).toEqual([{ id, type: TYPE, payload: { rollId: 'r' } }])
    })

  it('retries a failed notice, and logs an error after the last attempt'
    , async function retries () {
      let calls = 0
      start(async function fail () {
        await Promise.resolve()
        calls++
        throw new Error('The AI is down')
      })
      const id = randomUUID()
      await producer.add({ id, type: TYPE, payload: {} })

      await eventually(() => logs.lines.some((line) => line.level === 'error'))
      expect(calls).toBe(JOB.attempts)
      expect(logs.lines.map(({ level, noticeId, attempts }) =>
        ({ level, noticeId, attempts }))).toEqual([
        { level: 'warn', noticeId: id, attempts: 1 }
        , { level: 'error', noticeId: id, attempts: 2 }
      ])
    })

  it('waits for an open circuit without spending the attempts of the job'
    , async function waitsForCircuit () {
      let calls = 0
      const handledAt: number[] = []
      start(async function circuitOpenFirst () {
        await Promise.resolve()
        calls++
        // More skips than attempts: without the wait, the job would be gone.
        if (calls <= JOB.attempts + 1) {
          throw new ExternalServiceUnavailableError('ai'
            , { retryAfterMs: 100 })
        }
        handledAt.push(Date.now())
      })
      const startedAt = Date.now()
      await producer.add({ id: randomUUID(), type: TYPE, payload: {} })

      await eventually(() => handledAt.length === 1)
      expect(calls).toBe(JOB.attempts + 2)
      expect(handledAt[0] - startedAt).toBeGreaterThanOrEqual(
        (JOB.attempts + 1) * 100)
      expect(logs.lines.some(({ level }) => level === 'error')).toBe(false)
      expect(logs.lines.filter(({ circuitOpen }) => circuitOpen === true))
        .toHaveLength(JOB.attempts + 1)
    })
})
