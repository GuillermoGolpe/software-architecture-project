import type { Sequelize } from 'sequelize'
import { createQueryRows } from '../database/query'
import type { Metrics } from '../metrics/metrics'
import type { QueueProducer } from './producer'

// The states of a job that the queue shows (features/stage-9-metrics.md).
const JOB_STATES = ['waiting', 'active', 'delayed', 'failed'] as const

// The jobs of each queue by state, read from BullMQ when Prometheus asks.
// There is one queue per notice type, so the queue says what is waiting
// (ADR-0005). Only the relay registers it, which runs a single instance.
export function registerQueueStates (
  metrics: Metrics
  , producer: QueueProducer
  , noticeTypes: readonly string[]
): void {
  metrics.state({
    name: 'queue_jobs'
    , help: 'Jobs in each queue of BullMQ, by state'
    , labelNames: ['queue', 'state']
    , read: async function readQueues () {
      const counts = await Promise.all(noticeTypes.map(producer.counts))
      return noticeTypes.flatMap(function readings (queue, index) {
        return JOB_STATES.map(function reading (state) {
          return { labels: { queue, state }, value: counts[index][state] ?? 0 }
        })
      })
    }
  })
}

interface OpenNotices {
  type: string
  open: string
  seconds: string
}

// The notices of each type that wait for whoever consumes it, and how long
// the oldest one has waited, counted in the outbox when Prometheus asks
// (ADR-0009). The consumer closes the notice in the transaction of its
// result, so for `roll-evaluated` they are the evaluated rolls the rankings
// do not show yet (ADR-0014), and they keep growing while the consumer is
// down. Only the relay registers them, which runs a single instance.
export function registerOutboxStates (
  metrics: Metrics
  , database: Sequelize
  , noticeTypes: readonly string[]
): void {
  const queryRows = createQueryRows(database)

  // Every type, with 0 for one that has no open notice.
  async function readOpen (
    value: (row: OpenNotices | undefined) => number
  ): Promise<Array<{ labels: { type: string }, value: number }>> {
    const rows = await queryRows<OpenNotices>(`
      SELECT type, count(*) AS open
        , EXTRACT(EPOCH FROM now() - min(created_at)) AS seconds
      FROM outbox WHERE closed_at IS NULL AND type = ANY($1)
      GROUP BY type
    `, [noticeTypes])
    return noticeTypes.map(function reading (type) {
      return { labels: { type }
        , value: value(rows.find((candidate) => candidate.type === type)) }
    })
  }

  metrics.state({
    name: 'outbox_open'
    , help: 'Notices of each type not processed yet'
    , labelNames: ['type']
    , read: async function readOpenCount () {
      return await readOpen((row) => Number(row?.open ?? 0))
    }
  })
  metrics.state({
    name: 'outbox_oldest_open_seconds'
    , help: 'Age of the oldest notice of each type not processed yet'
    , labelNames: ['type']
    , read: async function readOldestOpen () {
      return await readOpen((row) => Number(row?.seconds ?? 0))
    }
  })
}
