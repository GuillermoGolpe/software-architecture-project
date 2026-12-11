import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// Purchases of Skills and the inventory of each Farmer (F14, F15, ADR-0011,
// ADR-0012).
//
// A purchase is saved pending before calling the gateway, and changes only
// with a version newer than the last one applied and only from pending:
// approved and rejected are final. The idempotency key stops a double click,
// and the partial index stops a second purchase of a Skill that is never
// spent, which the purchase copies as consumable because it never changes.
//
// The inventory is a counter per Farmer and Skill. Stage 8 reserves and
// spends units with conditional updates; the CHECKs keep both counters from
// going negative.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE purchases (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      farmer_id UUID NOT NULL REFERENCES users (id),
      skill_id UUID NOT NULL REFERENCES skills (id),
      units INTEGER NOT NULL CHECK (units > 0),
      unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
      consumable BOOLEAN NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
      version INTEGER NOT NULL DEFAULT 0 CHECK (version >= 0),
      idempotency_key UUID NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CHECK (consumable OR units = 1),
      UNIQUE (farmer_id, idempotency_key)
    );
    CREATE UNIQUE INDEX purchases_one_non_consumable
      ON purchases (farmer_id, skill_id)
      WHERE NOT consumable AND status IN ('PENDING', 'APPROVED');
    CREATE INDEX purchases_pending ON purchases (created_at)
      WHERE status = 'PENDING';

    CREATE TABLE inventory (
      farmer_id UUID NOT NULL REFERENCES users (id),
      skill_id UUID NOT NULL REFERENCES skills (id),
      available INTEGER NOT NULL DEFAULT 0 CHECK (available >= 0),
      reserved INTEGER NOT NULL DEFAULT 0 CHECK (reserved >= 0),
      PRIMARY KEY (farmer_id, skill_id)
    );
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    DROP TABLE inventory;
    DROP TABLE purchases;
  `)
}
