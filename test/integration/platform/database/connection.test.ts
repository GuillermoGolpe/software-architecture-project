import { QueryTypes } from 'sequelize'
import { createTestDatabase } from '../../test-database'

interface TableLookup {
  table: string | null
}

describe('createDatabase', function describeCreateDatabase () {
  const database = createTestDatabase()

  afterAll(async function closeDatabase () {
    await database.close()
  })

  it('connects to Postgres', async function connects () {
    await expect(database.authenticate()).resolves.toBeUndefined()
  })

  it('finds the schema migrated', async function findsMigrations () {
    const [lookup] = await database.query<TableLookup>(
      'SELECT to_regclass(\'public."SequelizeMeta"\')::text AS table'
      , { type: QueryTypes.SELECT }
    )
    expect(lookup.table).toBe('"SequelizeMeta"')
  })
})
