import type { Sequelize } from 'sequelize'
import { createQueryRows } from '../../../../platform/database/query'
import type { StateReading } from '../../../../platform/metrics/metrics'

// Who a roll that is not resolved yet waits for: the AI while it is pending,
// a Moderator while it is in review (F7, F17).
const WAITING = { PENDING: 'ai', IN_REVIEW: 'moderator' } as const

interface StatusCount {
  status: keyof typeof WAITING
  rolls: string
}

// The pending rolls of R7, counted in Postgres when Prometheus asks
// (ADR-0009), so the number is right even after a process restarts.
export function createPendingRollsReading (
  database: Sequelize
): () => Promise<StateReading[]> {
  const queryRows = createQueryRows(database)
  return async function readPendingRolls () {
    const rows = await queryRows<StatusCount>(`
      SELECT status, count(*) AS rolls FROM aura_rolls
      WHERE status IN ('PENDING', 'IN_REVIEW')
      GROUP BY status
    `, [])
    return Object.entries(WAITING).map(function reading ([status, waiting]) {
      const row = rows.find((candidate) => candidate.status === status)
      return { labels: { waiting }, value: Number(row?.rolls ?? 0) }
    })
  }
}
