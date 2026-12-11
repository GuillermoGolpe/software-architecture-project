import type { QueryInterface } from 'sequelize'
import { protectHistory, runInTransaction } from '../migration'

// The disputes of F18 and their resolutions (ADR-0015).
//
// Both are history: a dispute is pending while it has no resolution, and
// the unique resolution per dispute lets the database pick the first of two
// moderators (R4, ADR-0002). Each participant disputes an event once. The
// battle is the one of the event, which has no foreign key either.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE disputes (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      event_id UUID NOT NULL REFERENCES aura_events (id),
      battle_id UUID NOT NULL,
      farmer_id UUID NOT NULL REFERENCES users (id),
      reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 2000),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT disputes_event_farmer UNIQUE (event_id, farmer_id)
    );
    CREATE TABLE dispute_resolutions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      dispute_id UUID NOT NULL REFERENCES disputes (id),
      moderator_id UUID NOT NULL REFERENCES users (id),
      decision TEXT NOT NULL CHECK (decision IN ('CONFIRMED', 'ANNULLED')),
      resolved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT dispute_resolutions_dispute UNIQUE (dispute_id)
    );
    ${protectHistory('disputes')}
    ${protectHistory('dispute_resolutions')}
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    DROP TABLE dispute_resolutions;
    DROP TABLE disputes;
  `)
}
