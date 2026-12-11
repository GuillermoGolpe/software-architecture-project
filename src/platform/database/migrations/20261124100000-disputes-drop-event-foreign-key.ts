import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// The event of a dispute belongs to scoring, so it has no foreign key, like
// the event of a Second Chance (ADR-0001, rule 3; ADR-0016, point 3).
// disputes checks that the event exists before saving a dispute.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    ALTER TABLE disputes DROP CONSTRAINT disputes_event_id_fkey;
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    ALTER TABLE disputes ADD CONSTRAINT disputes_event_id_fkey
      FOREIGN KEY (event_id) REFERENCES aura_events (id);
  `)
}
