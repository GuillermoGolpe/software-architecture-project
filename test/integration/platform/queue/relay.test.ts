import { setTimeout as wait } from 'node:timers/promises'
import { QueryTypes, type Sequelize } from 'sequelize'
import { createLogger } from '../../../../src/platform/logger'
import type {
  QueuedNotice
  , QueueProducer
} from '../../../../src/platform/queue/producer'
import {
  relayNotices
  , startRelay
} from '../../../../src/platform/queue/relay'
import { captureLogs } from '../../../unit/platform/log-capture'
import {
  createIsolatedSchema
  , type IsolatedSchema
} from '../../isolated-schema'

const BATCH_SIZE = 10
const RESEND_AFTER_MS = 60_000
const SHORT_POLL_MS = 20
// Longer than a test may take: a round that waits for it never ends in time.
const LONG_POLL_MS = 60_000
const CHECK_EVERY_MS = 20

// Records what it would send to Redis, or fails like Redis down.
function createFakeProducer (): QueueProducer & {
  sent: QueuedNotice[]
  failing: boolean
} {
  const sent: QueuedNotice[] = []
  return {
    sent
    , failing: false
    , add: async function add (notice) {
      await Promise.resolve()
      if (this.failing) {
        throw new Error('Connection is closed')
      }
      sent.push(notice)
    }
    , counts: function counts () {
      return Promise.resolve({})
    }
    , close: async function close () {
      await Promise.resolve()
    }
  }
}

async function insertNotice (
  database: Sequelize
  , columns: { sentAgoMs?: number, closed?: boolean } = {}
): Promise<string> {
  const [{ id }] = await database.query<{ id: string }>(`
    INSERT INTO outbox (type, payload, sent_at, closed_at)
    VALUES ('roll-registered', '{"rollId": "r"}'
      , now() - make_interval(secs => $1 / 1000.0)
      , CASE WHEN $2 THEN now() END)
    RETURNING id
  `, {
    bind: [columns.sentAgoMs ?? null, columns.closed ?? false]
    , type: QueryTypes.SELECT
  })
  return id
}

// Checks again until the check passes or Jest times the test out.
async function eventually (check: () => boolean): Promise<void> {
  while (!check()) {
    await wait(CHECK_EVERY_MS)
  }
}

async function sentAt (database: Sequelize, id: string): Promise<Date | null> {
  const [row] = await database.query<{ sentAt: Date | null }>(
    'SELECT sent_at AS "sentAt" FROM outbox WHERE id = $1'
    , { bind: [id], type: QueryTypes.SELECT })
  return row.sentAt
}

// Each test gets an empty outbox: the relay reads every open notice.
describe('outbox relay', function describeRelay () {
  let schema: IsolatedSchema
  let producer: ReturnType<typeof createFakeProducer>

  function relay (): Promise<number> {
    return relayNotices({
      database: schema.database
      , producer
      , batchSize: BATCH_SIZE
      , resendAfterMs: RESEND_AFTER_MS
    })
  }

  beforeEach(async function createSchema () {
    schema = await createIsolatedSchema()
    producer = createFakeProducer()
  })

  afterEach(async function dropSchema () {
    await schema.drop()
  })

  it('sends an unsent notice with its id and marks it as sent'
    , async function sendsNew () {
      const id = await insertNotice(schema.database)
      expect(await relay()).toBe(1)
      expect(producer.sent).toEqual([
        { id, type: 'roll-registered', payload: { rollId: 'r' } }
      ])
      expect(await sentAt(schema.database, id)).toBeInstanceOf(Date)
    })

  it('does not send a notice again before the resend time'
    , async function waitsToResend () {
      await insertNotice(schema.database, { sentAgoMs: 1000 })
      expect(await relay()).toBe(0)
    })

  it('sends again an open notice sent longer ago than the resend time'
    , async function resends () {
      const id = await insertNotice(schema.database
        , { sentAgoMs: RESEND_AFTER_MS * 2 })
      expect(await relay()).toBe(1)
      expect(producer.sent.map((notice) => notice.id)).toEqual([id])
    })

  it('never sends a closed notice', async function skipsClosed () {
    await insertNotice(schema.database
      , { sentAgoMs: RESEND_AFTER_MS * 2, closed: true })
    expect(await relay()).toBe(0)
  })

  it('keeps the notices unsent while Redis is down, and sends them after'
    , async function survivesRedisDown () {
      const id = await insertNotice(schema.database)
      producer.failing = true
      await expect(relay()).rejects.toThrow('Connection is closed')
      expect(await sentAt(schema.database, id)).toBeNull()

      producer.failing = false
      expect(await relay()).toBe(1)
    })

  it('sends at most one batch per round', async function limitsBatch () {
    for (let index = 0; index < BATCH_SIZE + 1; index++) {
      await insertNotice(schema.database)
    }
    expect(await relay()).toBe(BATCH_SIZE)
    expect(await relay()).toBe(1)
  })

  it('never sends the same notice from two relays at once'
    , async function twoRelays () {
      for (let index = 0; index < BATCH_SIZE; index++) {
        await insertNotice(schema.database)
      }
      const [first, second] = await Promise.all([relay(), relay()])
      const ids = producer.sent.map((notice) => notice.id)
      expect(first + second).toBe(BATCH_SIZE)
      expect(new Set(ids).size).toBe(ids.length)
    })

  describe('running every poll interval', function describeStartRelay () {
    const logs = captureLogs()

    function start (pollIntervalMs: number): ReturnType<typeof startRelay> {
      return startRelay({
        database: schema.database
        , producer
        , batchSize: BATCH_SIZE
        , resendAfterMs: RESEND_AFTER_MS
        , pollIntervalMs
        , logger: createLogger('debug', logs.destination)
      })
    }

    it('starts the next round at once after a full batch'
      , async function keepsGoing () {
        for (let index = 0; index < BATCH_SIZE * 2 + 1; index++) {
          await insertNotice(schema.database)
        }
        const running = start(LONG_POLL_MS)
        await eventually(() => producer.sent.length === BATCH_SIZE * 2 + 1)
        await running.stop()
      })

    it('logs a failed round and keeps going', async function survives () {
      await insertNotice(schema.database)
      producer.failing = true
      const running = start(SHORT_POLL_MS)
      await eventually(() => logs.lines.some((line) => line.level === 'warn'))

      producer.failing = false
      await eventually(() => producer.sent.length === 1)
      await running.stop()
    })

    it('sends nothing after it stops', async function stops () {
      const running = start(SHORT_POLL_MS)
      await running.stop()
      await insertNotice(schema.database)
      await wait(SHORT_POLL_MS * 5)
      expect(producer.sent).toEqual([])
    })
  })
})
