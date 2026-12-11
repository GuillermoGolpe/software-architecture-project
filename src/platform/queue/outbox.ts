import type { Sequelize, Transaction } from 'sequelize'
import { createQueryRows } from '../database/query'

// A notice for another process. Each module defines its types and their
// content; platform/ only moves them (ADR-0005).
export interface Notice {
  type: string
  payload: Record<string, unknown>
}

// Written in the transaction of the change itself, so there is never a change
// without its notice or a notice without its change (ADR-0005).
export async function publishNotice (
  database: Sequelize
  , transaction: Transaction
  , notice: Notice
): Promise<void> {
  await database.query('INSERT INTO outbox (type, payload) VALUES ($1, $2)'
    , { bind: [notice.type, JSON.stringify(notice.payload)], transaction })
}

// Whoever consumes a notice closes it in the transaction where it saves its
// result, so the relay resends it until it is processed (ADR-0005). Returns
// the seconds since the notice was published, or null when it was already
// closed: a repeated notice. Postgres computes the wait, so the clocks of the
// processes do not matter (R7, features/stage-6-ranking-lag.md).
export async function closeNotice (
  database: Sequelize
  , transaction: Transaction
  , id: string
): Promise<number | null> {
  const [closed] = await createQueryRows(database)<{ waitedSeconds: number }>(
    `UPDATE outbox SET closed_at = now() WHERE id = $1 AND closed_at IS NULL
      RETURNING EXTRACT(EPOCH FROM now() - created_at)::float8
        AS "waitedSeconds"`
    , [id], transaction)
  return closed?.waitedSeconds ?? null
}
