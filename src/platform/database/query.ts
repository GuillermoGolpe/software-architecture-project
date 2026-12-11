import { QueryTypes, type Sequelize, type Transaction } from 'sequelize'

export type { Transaction }

export type QueryRows = <T extends object>(
  sql: string
  , bind: unknown[]
  , transaction?: Transaction | null
) => Promise<T[]>

// Parameterized SQL that returns rows, the one way repositories read and
// write (AGENTS.md, ADR-0002).
export function createQueryRows (database: Sequelize): QueryRows {
  return async function queryRows<T extends object> (
    sql: string
    , bind: unknown[]
    , transaction: Transaction | null = null
  ): Promise<T[]> {
    return await database.query<T>(sql
      , { bind, transaction, type: QueryTypes.SELECT })
  }
}

// Postgres reports a broken unique constraint with this code, and names it.
export function isUniqueViolation (
  error: unknown
  , constraint: string
): boolean {
  if (typeof error !== 'object' || error === null || !('parent' in error)) {
    return false
  }
  const parent = error.parent as { code?: unknown, constraint?: unknown }
  return parent.code === '23505' && parent.constraint === constraint
}
