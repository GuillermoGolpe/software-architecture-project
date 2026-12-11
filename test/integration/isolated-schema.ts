import { randomUUID } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import type { QueryInterface, Sequelize } from 'sequelize'
import { createTestDatabase } from './test-database'

const MIGRATIONS = path.join(__dirname
  , '../../src/platform/database/migrations')

interface Migration {
  up: (queryInterface: QueryInterface) => Promise<void>
}

export interface IsolatedSchema {
  database: Sequelize
  drop: () => Promise<void>
}

// A schema of its own with every migration applied, for the tests that need
// a table to start empty, like "the first user is Admin". Tests never clean
// the shared schema (ADR-0002), so these get a new one instead.
export async function createIsolatedSchema (): Promise<IsolatedSchema> {
  const schema = `test_${randomUUID().replaceAll('-', '')}`
  const creator = createTestDatabase()
  try {
    await creator.query(`CREATE SCHEMA ${schema}`)
  } finally {
    await creator.close()
  }
  const database = createTestDatabase()
  // Every pooled connection must look in the new schema.
  database.addHook('afterConnect', async function useSchema (connection) {
    const client = connection as { query: (sql: string) => Promise<unknown> }
    await client.query(`SET search_path TO ${schema}`)
  })
  await applyMigrations(database)
  return {
    database
    , drop: async function drop () {
      await database.query(`DROP SCHEMA ${schema} CASCADE`)
      await database.close()
    }
  }
}

async function applyMigrations (database: Sequelize): Promise<void> {
  const files = (await readdir(MIGRATIONS)).filter(function isMigration (file) {
    return file.endsWith('.ts')
  }).sort()
  for (const file of files) {
    const migration = await import(path.join(MIGRATIONS, file)) as Migration
    await migration.up(database.getQueryInterface())
  }
}
