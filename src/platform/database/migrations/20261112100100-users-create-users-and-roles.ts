import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// Users and their roles (ADR-0004). The unique constraints are what keeps a
// repeated registration or role assignment from duplicating anything (R4).
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      -- Stored in lower case, so the unique constraint also stops Ana@x.com
      -- next to ana@x.com, even if a caller forgets to normalize it.
      email TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
      auth_subject TEXT NOT NULL UNIQUE,
      registered_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE user_roles (
      user_id UUID NOT NULL REFERENCES users (id),
      role TEXT NOT NULL
        CHECK (role IN ('FARMER', 'ORGANIZER', 'MODERATOR', 'ADMIN')),
      assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, role)
    );
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    DROP TABLE user_roles;
    DROP TABLE users;
  `)
}
