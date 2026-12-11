import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// The battles of the battles module (ADR-0008). The rule ids have no foreign
// key, since they are an array: battles validates them through the port of
// rules, which keeps the rules each battle took in scoring_rule_uses
// (ADR-0008, ADR-0010).
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE battles (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      modality TEXT NOT NULL CHECK (modality <> ''),
      starts_at TIMESTAMPTZ NOT NULL,
      duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
      rule_ids TEXT[] NOT NULL CHECK (cardinality(rule_ids) > 0),
      status TEXT NOT NULL CHECK (status IN ('CREATED', 'IN_PROGRESS'
        , 'FINISHED', 'CANCELLED')),
      created_by UUID NOT NULL REFERENCES users (id),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    -- The primary key keeps a Farmer from joining a battle twice.
    CREATE TABLE battle_participants (
      battle_id UUID NOT NULL REFERENCES battles (id),
      farmer_id UUID NOT NULL REFERENCES users (id),
      PRIMARY KEY (battle_id, farmer_id)
    );
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    DROP TABLE battle_participants;
    DROP TABLE battles;
  `)
}
