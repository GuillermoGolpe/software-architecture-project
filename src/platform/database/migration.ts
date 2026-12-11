import type { QueryInterface } from 'sequelize'

// Each migration runs in its own transaction, so one that fails leaves the
// schema as it was instead of half changed (AGENTS.md, ADR-0002).
export async function runInTransaction (
  queryInterface: QueryInterface
  , sql: string
): Promise<void> {
  const database = queryInterface.sequelize
  await database.transaction(async function applyChange (transaction) {
    await database.query(sql, { transaction })
  })
}

// The two triggers that make a history table append-only (ADR-0002), with
// reject_history_change() from the migration of operations.
export function protectHistory (table: string): string {
  return `
    CREATE TRIGGER ${table}_reject_change
      BEFORE UPDATE OR DELETE ON ${table}
      FOR EACH ROW EXECUTE FUNCTION reject_history_change();
    CREATE TRIGGER ${table}_reject_truncate
      BEFORE TRUNCATE ON ${table}
      FOR EACH STATEMENT EXECUTE FUNCTION reject_history_change();`
}

export function unprotectHistory (table: string): string {
  return `
    DROP TRIGGER ${table}_reject_change ON ${table};
    DROP TRIGGER ${table}_reject_truncate ON ${table};`
}
