import type { Sequelize, Transaction } from 'sequelize'
import { createQueryRows } from '../../../../platform/database/query'
import type { ReservationStore } from '../../application/ports'

export function createPostgresReservationStore (
  database: Sequelize
): ReservationStore {
  const queryRows = createQueryRows(database)
  return {
    // One statement: the conditional UPDATE locks the inventory row, so of
    // two rolls with the last unit only one gets a row back and saves its
    // reservation (ADR-0011, ADR-0002).
    reserveUnit: async function reserveUnit (armed, transaction) {
      const reserved = await queryRows<{ id: string }>(`
        WITH unit AS (
          UPDATE inventory
          SET available = available - 1, reserved = reserved + 1
          WHERE farmer_id = $2 AND skill_id = $3 AND available >= 1
          RETURNING farmer_id, skill_id
        )
        INSERT INTO skill_reservations (roll_id, farmer_id, skill_id)
        SELECT $1, farmer_id, skill_id FROM unit
        RETURNING id
      `, [armed.rollId, armed.farmerId, armed.skillId]
      , transaction as Transaction)
      return reserved.length === 1
    }
    , skillOfRoll: async function skillOfRoll (rollId, transaction) {
      const [row] = await queryRows<{ skillId: string }>(`
        SELECT skill_id AS "skillId" FROM skill_reservations
        WHERE roll_id = $1
      `, [rollId], transaction as Transaction)
      return row?.skillId ?? null
    }
    , lockReserved: async function lockReserved (rollId, transaction) {
      const [row] = await queryRows<{ skillId: string }>(`
        SELECT skill_id AS "skillId" FROM skill_reservations
        WHERE roll_id = $1 AND status = 'RESERVED'
        FOR UPDATE
      `, [rollId], transaction as Transaction)
      return row?.skillId ?? null
    }
    // One statement: the inventory changes only if the reservation was
    // still reserved, so a repeated notice settles nothing (ADR-0011, R4).
    , settle: async function settle (rollId, status, transaction) {
      await queryRows(`
        WITH settled AS (
          UPDATE skill_reservations
          SET status = $2, settled_at = now()
          WHERE roll_id = $1 AND status = 'RESERVED'
          RETURNING farmer_id, skill_id
        )
        UPDATE inventory
        SET reserved = inventory.reserved - 1
          , available = inventory.available
            + CASE WHEN $2::text = 'RELEASED' THEN 1 ELSE 0 END
        FROM settled
        WHERE inventory.farmer_id = settled.farmer_id
          AND inventory.skill_id = settled.skill_id
        RETURNING inventory.farmer_id
      `, [rollId, status], transaction as Transaction)
    }
    , giveBack: async function giveBack (rollId, transaction) {
      await queryRows(`
        WITH returned AS (
          UPDATE skill_reservations SET status = 'RETURNED'
          WHERE roll_id = $1 AND status = 'CONSUMED'
          RETURNING farmer_id, skill_id
        )
        UPDATE inventory SET available = inventory.available + 1
        FROM returned
        WHERE inventory.farmer_id = returned.farmer_id
          AND inventory.skill_id = returned.skill_id
        RETURNING inventory.farmer_id
      `, [rollId], transaction as Transaction)
    }
    // The conditional UPDATE locks the inventory row, so of two uses with
    // the last unit only one gets a row back (ADR-0002).
    , spendUnit: async function spendUnit (unit, transaction) {
      const spent = await queryRows<{ farmerId: string }>(`
        UPDATE inventory
        SET available = available - CASE WHEN $3 THEN 1 ELSE 0 END
        WHERE farmer_id = $1 AND skill_id = $2 AND available >= 1
        RETURNING farmer_id AS "farmerId"
      `, [unit.farmerId, unit.skillId, unit.consumable]
      , transaction as Transaction)
      return spent.length === 1
    }
  }
}
