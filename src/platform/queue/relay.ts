import { setTimeout as wait } from 'node:timers/promises'
import { QueryTypes, type Sequelize } from 'sequelize'
import type { Logger } from '../logger'
import type { QueuedNotice, QueueProducer } from './producer'

export interface RelayOptions {
  database: Sequelize
  producer: QueueProducer
  batchSize: number
  // An open notice sent longer ago than this is sent again: its job may have
  // been lost in Redis or removed after all its attempts (ADR-0005).
  resendAfterMs: number
}

// Sends one batch of open notices to the queue and marks them as sent, in one
// transaction. SKIP LOCKED lets two relays run at once, as during a restart
// of PM2, without sending the same notice at the same time. If Redis fails,
// the transaction rolls back and the notices wait for the next round, so a
// roll is never lost (R2, R3). Returns how many notices it sent.
export async function relayNotices (options: RelayOptions): Promise<number> {
  const { database } = options
  return await database.transaction(async function relay (transaction) {
    const notices = await database.query<QueuedNotice>(`
      SELECT id, type, payload FROM outbox
      WHERE closed_at IS NULL
        AND (sent_at IS NULL
          OR sent_at < now() - make_interval(secs => $1 / 1000.0))
      ORDER BY created_at
      LIMIT $2
      FOR UPDATE SKIP LOCKED
    `, {
      bind: [options.resendAfterMs, options.batchSize]
      , transaction
      , type: QueryTypes.SELECT
    })
    for (const notice of notices) {
      await options.producer.add(notice)
    }
    if (notices.length > 0) {
      await database.query(
        'UPDATE outbox SET sent_at = now() WHERE id = ANY($1)'
        , { bind: [notices.map(({ id }) => id)], transaction })
    }
    return notices.length
  })
}

export interface Relay {
  // Finishes the round in progress and stops.
  stop: () => Promise<void>
}

// Runs a round every pollIntervalMs. A full batch means more notices are
// waiting, so the next round starts at once.
export function startRelay (
  options: RelayOptions & { pollIntervalMs: number, logger: Logger }
): Relay {
  const stopping = new AbortController()

  async function run (): Promise<void> {
    while (!stopping.signal.aborted) {
      const sent = await relayRound()
      if (sent < options.batchSize) {
        await wait(options.pollIntervalMs, undefined
          , { signal: stopping.signal }).catch(ignoreStop)
      }
    }
  }

  // stop() cuts the wait short, which rejects it: that is no error.
  function ignoreStop (error: unknown): void {
    if (!stopping.signal.aborted) {
      throw error
    }
  }

  async function relayRound (): Promise<number> {
    try {
      const sent = await relayNotices(options)
      if (sent > 0) {
        options.logger.debug({ sent }, 'Outbox notices sent')
      }
      return sent
    } catch (error) {
      options.logger.warn({ error }, 'Outbox relay failed, retrying later')
      return 0
    }
  }

  // relayRound catches its errors, so only a bug can reject this. It is left
  // unhandled on purpose: the process crashes and PM2 starts it again.
  const running = run()
  return {
    stop: async function stop () {
      stopping.abort()
      await running
    }
  }
}
