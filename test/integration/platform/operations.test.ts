import { randomUUID } from 'node:crypto'
import { QueryTypes, type Sequelize } from 'sequelize'
import { recordOperation } from '../../../src/platform/operations'
import { createTestDatabase } from '../test-database'

describe('operations log', function describeOperationsLog () {
  let database: Sequelize

  beforeAll(function connect () {
    database = createTestDatabase()
  })

  afterAll(async function disconnect () {
    await database.close()
  })

  async function recordOne (): Promise<string> {
    const entityId = randomUUID()
    await database.transaction(async function record (transaction) {
      await recordOperation(database, transaction, {
        actor: { type: 'service', id: 'cna' }
        , action: 'TEST_OPERATION'
        , entityType: 'test'
        , entityId
        , requestId: null
      })
    })
    return entityId
  }

  it('records an entry', async function records () {
    const entityId = await recordOne()
    const rows = await database.query(
      'SELECT actor_type, actor_id FROM operations WHERE entity_id = $1'
      , { bind: [entityId], type: QueryTypes.SELECT })
    expect(rows).toEqual([{ actor_type: 'service', actor_id: 'cna' }])
  })

  // The log of R6 is history: the database itself refuses to change it
  // (ADR-0002, ADR-0004).
  it.each([
    ['UPDATE'
      , 'UPDATE operations SET action = \'CHANGED\' WHERE entity_id = $1']
    , ['DELETE', 'DELETE FROM operations WHERE entity_id = $1']
  ])('rejects %s', async function rejectsChange (operation, sql) {
    const entityId = await recordOne()
    await expect(database.query(sql, { bind: [entityId] }))
      .rejects.toThrow(`operations is append-only: ${operation} is not allowed`)
  })

  it('rejects TRUNCATE', async function rejectsTruncate () {
    await recordOne()
    await expect(database.query('TRUNCATE operations'))
      .rejects.toThrow('operations is append-only: TRUNCATE is not allowed')
  })
})
