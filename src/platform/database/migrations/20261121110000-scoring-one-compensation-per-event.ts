import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// An event is compensated once at most: a repeated request, or a dispute and
// a Second Chance on the same event, save nothing more (R4, feature
// stage-8-compensations).
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    ALTER TABLE compensating_entries
      ADD CONSTRAINT compensating_entries_event UNIQUE (event_id);
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    ALTER TABLE compensating_entries
      DROP CONSTRAINT compensating_entries_event;
  `)
}
