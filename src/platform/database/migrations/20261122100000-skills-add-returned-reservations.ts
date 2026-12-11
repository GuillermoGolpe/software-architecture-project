import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// A consumed unit goes back to the Farmer when a dispute annuls its event,
// so the reservation can be returned (F18, ADR-0015, D6 of feature
// stage-8-disputes). Returned is told apart from released, which means the
// Skill was never applied (R5).
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    ALTER TABLE skill_reservations
      DROP CONSTRAINT skill_reservations_status_check,
      ADD CONSTRAINT skill_reservations_status_check
        CHECK (status IN ('RESERVED', 'CONSUMED', 'RELEASED', 'RETURNED'));
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    ALTER TABLE skill_reservations
      DROP CONSTRAINT skill_reservations_status_check,
      ADD CONSTRAINT skill_reservations_status_check
        CHECK (status IN ('RESERVED', 'CONSUMED', 'RELEASED'));
  `)
}
