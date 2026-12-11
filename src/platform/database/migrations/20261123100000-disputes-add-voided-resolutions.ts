import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// A Second Chance closes the pending disputes of the event it invalidates
// as voided, without a moderator (ADR-0016, point 6). Only that decision
// goes without one: confirming and annulling still need a moderator.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    ALTER TABLE dispute_resolutions
      ALTER COLUMN moderator_id DROP NOT NULL,
      DROP CONSTRAINT dispute_resolutions_decision_check,
      ADD CONSTRAINT dispute_resolutions_decision_check
        CHECK (decision IN ('CONFIRMED', 'ANNULLED', 'VOIDED')),
      ADD CONSTRAINT dispute_resolutions_moderator
        CHECK ((decision = 'VOIDED') = (moderator_id IS NULL));
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    ALTER TABLE dispute_resolutions
      DROP CONSTRAINT dispute_resolutions_moderator,
      DROP CONSTRAINT dispute_resolutions_decision_check,
      ADD CONSTRAINT dispute_resolutions_decision_check
        CHECK (decision IN ('CONFIRMED', 'ANNULLED')),
      ALTER COLUMN moderator_id SET NOT NULL;
  `)
}
