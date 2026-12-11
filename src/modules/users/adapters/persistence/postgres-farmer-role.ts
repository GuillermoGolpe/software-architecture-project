import type { Sequelize } from 'sequelize'
import {
  createQueryRows
  , type Transaction
} from '../../../../platform/database/query'

// Gives or takes the Farmer role in the transaction of the licence change,
// so the role can never disagree with the licence (ADR-0004, ADR-0007).
// farmers records the operation: the role follows from the licence.
export type SetFarmerRole = (
  transaction: Transaction
  , userId: string
  , granted: boolean
) => Promise<void>

export function createSetFarmerRole (database: Sequelize): SetFarmerRole {
  const queryRows = createQueryRows(database)
  return async function setFarmerRole (transaction, userId, granted) {
    const sql = granted
      ? `INSERT INTO user_roles (user_id, role) VALUES ($1, 'FARMER')
        ON CONFLICT DO NOTHING`
      : 'DELETE FROM user_roles WHERE user_id = $1 AND role = \'FARMER\''
    await queryRows(sql, [userId], transaction)
  }
}
