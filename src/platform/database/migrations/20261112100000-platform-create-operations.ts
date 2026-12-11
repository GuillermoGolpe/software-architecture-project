import type { QueryInterface } from 'sequelize'
import { protectHistory, runInTransaction } from '../migration'

// The operations log of R6 (ADR-0004). reject_history_change() protects every
// history table of ADR-0002: each one adds its triggers with protectHistory.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE FUNCTION reject_history_change() RETURNS trigger
    LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION '% is append-only: % is not allowed'
        , TG_TABLE_NAME, TG_OP;
    END
    $$;

    CREATE TABLE operations (
      id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'service')),
      actor_id TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      request_id TEXT
    );
    ${protectHistory('operations')}
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    DROP TABLE operations;
    DROP FUNCTION reject_history_change();
  `)
}
