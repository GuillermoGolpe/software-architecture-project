import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// The notices that modules publish in their own transaction, so a change and
// its notice exist both or neither (ADR-0005). The relay sends the open ones
// to the queue, and whoever consumes a notice closes it.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE outbox (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      type TEXT NOT NULL,
      payload JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      sent_at TIMESTAMPTZ,
      closed_at TIMESTAMPTZ
    );

    -- The relay only reads open notices, which stay few while closed ones
    -- pile up.
    CREATE INDEX outbox_open ON outbox (created_at) WHERE closed_at IS NULL;
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, 'DROP TABLE outbox;')
}
