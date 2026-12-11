import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// The Skill a Farmer arms in a roll (F16, ADR-0011, feature
// stage-8-skill-reservation).
//
// Arming takes a unit from the inventory and saves this row, in the
// transaction that registers the roll. One Skill per roll, and the unit
// leaves the reservation only once: consumed or released, from reserved.
// The roll belongs to aura-rolls, so it has no foreign key; the inventory row
// does, so only a Farmer who owns the Skill can arm it.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE skill_reservations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      roll_id UUID NOT NULL,
      farmer_id UUID NOT NULL,
      skill_id UUID NOT NULL,
      status TEXT NOT NULL DEFAULT 'RESERVED'
        CHECK (status IN ('RESERVED', 'CONSUMED', 'RELEASED')),
      reserved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      settled_at TIMESTAMPTZ,
      CHECK ((status = 'RESERVED') = (settled_at IS NULL)),
      CONSTRAINT skill_reservations_roll UNIQUE (roll_id),
      FOREIGN KEY (farmer_id, skill_id)
        REFERENCES inventory (farmer_id, skill_id)
    );
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    DROP TABLE skill_reservations;
  `)
}
