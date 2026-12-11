import type { Sequelize } from 'sequelize'
import {
  createQueryRows
  , type Transaction
} from '../../../../platform/database/query'

// Of the given users, the ones with an approved licence, locked until the
// transaction ends. A CNA notice that suspends one of them waits for it, so
// it is never added to a battle after its suspension (ADR-0007, ADR-0008).
// It relies on READ COMMITTED: the lock waits and rereads the committed row.
export type LockEnabledFarmers = (
  transaction: Transaction
  , userIds: string[]
) => Promise<string[]>

export function createLockEnabledFarmers (
  database: Sequelize
): LockEnabledFarmers {
  const queryRows = createQueryRows(database)
  return async function lockEnabledFarmers (transaction, userIds) {
    const rows = await queryRows<{ userId: string }>(`
      SELECT user_id AS "userId" FROM registration_requests
      WHERE user_id = ANY($1::uuid[]) AND status = 'APPROVED'
      FOR SHARE
    `, [userIds], transaction)
    return rows.map(function readUserId (row) {
      return row.userId
    })
  }
}
