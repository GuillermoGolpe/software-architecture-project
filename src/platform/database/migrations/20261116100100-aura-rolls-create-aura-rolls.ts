import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// The rolls of the farmers (F6). Battles and users belong to other modules,
// so their ids have no foreign key (ADR-0001, rule 3). The unique key per
// farmer is what keeps a repeated request from creating a second roll (R4).
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE aura_rolls (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      battle_id UUID NOT NULL,
      farmer_id UUID NOT NULL,
      idempotency_key UUID NOT NULL,
      description TEXT NOT NULL
        CHECK (char_length(description) BETWEEN 1 AND 2000),
      evidence TEXT CHECK (char_length(evidence) <= 2000),
      status TEXT NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'EVALUATED', 'IN_REVIEW', 'REJECTED')),
      registered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (farmer_id, idempotency_key)
    );
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, 'DROP TABLE aura_rolls;')
}
