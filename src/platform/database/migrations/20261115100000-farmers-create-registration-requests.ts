import type { QueryInterface } from 'sequelize'
import { runInTransaction } from '../migration'

// The licence requests of the farmers module (ADR-0007). The id is the one
// the backend sends the CNA. The constraints keep the guarantees in the
// database (ADR-0002): one blocking request per user, also for two requests
// at once, and a national farmer number that belongs to a single request.
export async function up (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface, `
    CREATE TABLE registration_requests (
      id UUID PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users (id),
      full_name TEXT NOT NULL CHECK (full_name <> ''),
      specialties TEXT[] NOT NULL CHECK (cardinality(specialties) > 0),
      status TEXT NOT NULL CHECK (status IN ('PENDING', 'APPROVED'
        , 'OBSERVED', 'REJECTED', 'SUSPENDED', 'REVOKED')),
      national_farmer_number TEXT
        CONSTRAINT registration_requests_national_farmer_number_key UNIQUE,
      -- The last CNA notice applied, 0 before the first one: only a newer
      -- one changes the row.
      version INTEGER NOT NULL CHECK (version >= 0),
      requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE UNIQUE INDEX registration_requests_one_blocking_per_user
      ON registration_requests (user_id)
      WHERE status IN ('PENDING', 'APPROVED', 'SUSPENDED', 'REVOKED');
  `)
}

export async function down (queryInterface: QueryInterface): Promise<void> {
  await runInTransaction(queryInterface
    , 'DROP TABLE registration_requests;')
}
