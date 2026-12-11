import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// Tokens revoked by a logout (ADR-0003). It is not history: rows are deleted
// once the token expires, because an expired token is rejected anyway.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE revoked_tokens (
      token_id TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users (id),
      expires_at TIMESTAMPTZ NOT NULL
    );

    CREATE INDEX revoked_tokens_expires_at ON revoked_tokens (expires_at);
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, 'DROP TABLE revoked_tokens;')
}
