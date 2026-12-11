import type { Sequelize } from 'sequelize'
import { requireVariable } from '../../src/platform/config'
import { createDatabase } from '../../src/platform/database/connection'

const TEST_DATABASE_SUFFIX = '_test'
const TEST_POOL_MAX = 5

// The integration setup drops the whole schema, so it refuses any database
// that is not clearly a test one, like the development database by mistake.
export function getTestDatabaseUrl (): string {
  const url = requireVariable(process.env, 'TEST_DATABASE_URL')
  const name = new URL(url).pathname.slice(1)
  if (!name.endsWith(TEST_DATABASE_SUFFIX)) {
    throw new Error('TEST_DATABASE_URL must point to a database ending in '
      + `${TEST_DATABASE_SUFFIX}, got ${name}`)
  }
  return url
}

export function createTestDatabase (): Sequelize {
  return createDatabase(getTestDatabaseUrl(), TEST_POOL_MAX)
}
