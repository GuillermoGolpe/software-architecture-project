import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { createTestDatabase, getTestDatabaseUrl } from './test-database'

const ROOT = path.join(__dirname, '../..')
// The package's own script, not node_modules/.bin: on Windows .bin holds
// shell shims that node cannot run.
const SEQUELIZE_CLI = path.join(ROOT
  , 'node_modules/sequelize-cli/lib/sequelize')

// Each run starts from an empty schema with every migration applied. It
// drops the schema instead of truncating, because history tables reject
// TRUNCATE (ADR-0002).
export default async function globalSetup (): Promise<void> {
  const database = createTestDatabase()
  try {
    await database.query('DROP SCHEMA public CASCADE')
    await database.query('CREATE SCHEMA public')
  } finally {
    await database.close()
  }
  runMigrations()
}

function runMigrations (): void {
  const result = spawnSync(process.execPath, [SEQUELIZE_CLI, 'db:migrate']
    , {
      cwd: ROOT
      , encoding: 'utf8'
      , env: { ...process.env, DATABASE_URL: getTestDatabaseUrl() }
    })
  if (result.status !== 0) {
    throw new Error(`Migrations failed: ${result.stdout}${result.stderr}`)
  }
}
