import type { Sequelize } from 'sequelize'
import { createQueryRows } from '../../../../platform/database/query'
import type { StateReading } from '../../../../platform/metrics/metrics'

// The pending payments of R7: the purchases that wait for the confirmation
// of the gateway (F14, F15), counted in Postgres when Prometheus asks
// (ADR-0009), so the number is right even after a process restarts.
export function createPendingPurchasesReading (
  database: Sequelize
): () => Promise<StateReading[]> {
  const queryRows = createQueryRows(database)
  return async function readPendingPurchases () {
    const [{ purchases }] = await queryRows<{ purchases: string }>(`
      SELECT count(*) AS purchases FROM purchases WHERE status = 'PENDING'
    `, [])
    return [{ labels: {}, value: Number(purchases) }]
  }
}
