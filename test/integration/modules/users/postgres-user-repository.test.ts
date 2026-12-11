import { QueryTypes } from 'sequelize'
import {
  createPostgresUserRepository
} from
  '../../../../src/modules/users/adapters/persistence/postgres-user-repository'
import {
  createIsolatedSchema
  , type IsolatedSchema
} from '../../isolated-schema'

interface OperationRow {
  actorType: string
  actorId: string
  action: string
  entityId: string
  requestId: string | null
}

// Each test gets an empty schema, because who is the first user depends on
// the users table being empty.
async function withSchema (
  test: (schema: IsolatedSchema) => Promise<void>
): Promise<void> {
  const schema = await createIsolatedSchema()
  try {
    await test(schema)
  } finally {
    await schema.drop()
  }
}

describe('Postgres user repository', function describeRepository () {
  it('makes only the first user Admin and records each registration'
    , async function firstIsAdmin () {
      await withSchema(async function check ({ database }) {
        const users = createPostgresUserRepository(database)

        const first = await users.create(
          { email: 'ana@example.com', authSubject: 'sub-1' }, 'request-1')
        const second = await users.create(
          { email: 'bob@example.com', authSubject: 'sub-2' }, null)

        expect(first).toMatchObject({ status: 'created'
          , user: { roles: ['ADMIN'] } })
        expect(second).toMatchObject({ status: 'created', user: { roles: [] } })
        const operations = await database.query<OperationRow>(`
          SELECT actor_type AS "actorType", actor_id AS "actorId", action
            , entity_id AS "entityId", request_id AS "requestId"
          FROM operations ORDER BY id
        `, { type: QueryTypes.SELECT })
        const firstId = first.status === 'created' ? first.user.id : null
        expect(operations[0]).toEqual({
          actorType: 'user'
          , actorId: firstId
          , action: 'USER_REGISTERED'
          , entityId: firstId
          , requestId: 'request-1'
        })
        expect(operations).toHaveLength(2)
      })
    })

  it('makes exactly one Admin when two register at once on an empty table'
    , async function oneAdminUnderConcurrency () {
      await withSchema(async function check ({ database }) {
        const users = createPostgresUserRepository(database)

        const results = await Promise.all([
          users.create({ email: 'ana@example.com', authSubject: 'sub-1' }
            , null)
          , users.create({ email: 'bob@example.com', authSubject: 'sub-2' }
            , null)
        ])

        const admins = results.filter(function isAdmin (result) {
          return result.status === 'created'
            && result.user.roles.includes('ADMIN')
        })
        expect(admins).toHaveLength(1)
      })
    })

  it('reports a taken email without recording an operation'
    , async function reportsTakenEmail () {
      await withSchema(async function check ({ database }) {
        const users = createPostgresUserRepository(database)
        await users.create({ email: 'ana@example.com', authSubject: 'sub-1' }
          , null)

        const repeated = await users.create(
          { email: 'ana@example.com', authSubject: 'sub-1' }, null)

        expect(repeated).toEqual({ status: 'email-taken' })
        expect(await users.existsWithEmail('ana@example.com')).toBe(true)
        const [{ count }] = await database.query<{ count: string }>(
          'SELECT count(*) FROM operations', { type: QueryTypes.SELECT })
        expect(count).toBe('1')
      })
    })

  it('finds the session of a token with the roles and its revocation'
    , async function findsSession () {
      await withSchema(async function check ({ database }) {
        const users = createPostgresUserRepository(database)
        const created = await users.create(
          { email: 'ana@example.com', authSubject: 'sub-1' }, null)
        const user = created.status === 'created' ? created.user : null

        expect(await users.findById(user?.id ?? '')).toEqual(user)
        expect(await users.findSession('sub-1', 'token-1'))
          .toEqual({ user, revoked: false })
        expect(await users.findSession('unknown', 'token-1')).toBeNull()
      })
    })

  it('revokes a token once, records it once and drops expired ones'
    , async function revokesToken () {
      await withSchema(async function check ({ database }) {
        const users = createPostgresUserRepository(database)
        const created = await users.create(
          { email: 'ana@example.com', authSubject: 'sub-1' }, null)
        const userId = created.status === 'created' ? created.user.id : ''
        const later = new Date(Date.now() + 60_000)
        const past = new Date(Date.now() - 60_000)

        await users.revokeToken({ userId, tokenId: 'old', expiresAt: past }
          , null)
        await users.revokeToken({ userId, tokenId: 'token-1', expiresAt: later }
          , 'request-1')
        await users.revokeToken({ userId, tokenId: 'token-1', expiresAt: later }
          , 'request-2')

        expect(await users.findSession('sub-1', 'token-1'))
          .toMatchObject({ revoked: true })
        const tokens = await database.query<{ tokenId: string }>(
          'SELECT token_id AS "tokenId" FROM revoked_tokens'
          , { type: QueryTypes.SELECT })
        expect(tokens).toEqual([{ tokenId: 'token-1' }])
        const logouts = await database.query<{ requestId: string }>(`
          SELECT request_id AS "requestId" FROM operations
          WHERE action = 'USER_LOGGED_OUT' AND entity_id = 'token-1'
        `, { type: QueryTypes.SELECT })
        expect(logouts).toEqual([{ requestId: 'request-1' }])
      })
    })

  it('assigns and removes a role once, recording each change once'
    , async function assignsAndRemovesRole () {
      await withSchema(async function check ({ database }) {
        const users = createPostgresUserRepository(database)
        const [adminId, userId] = await createUsers(users, 2)
        const change = { userId, role: 'ORGANIZER' as const, actorId: adminId
          , requestId: 'request-1' }

        expect(await users.assignRole(change)).toBe('assigned')
        expect(await users.assignRole(change)).toBe('unchanged')
        expect(await users.removeRole(change)).toBe('removed')
        expect(await users.removeRole(change)).toBe('unchanged')
        expect(await users.assignRole({ ...change
          , userId: '00000000-0000-0000-0000-000000000000' }))
          .toBe('user-not-found')

        const entries = await database.query(`
          SELECT action, actor_type AS "actorType", actor_id AS "actorId"
            , entity_type AS "entityType", request_id AS "requestId"
          FROM operations WHERE entity_id = $1 ORDER BY id
        `, { bind: [`${userId}/ORGANIZER`], type: QueryTypes.SELECT })
        const recorded = { actorType: 'user', actorId: adminId
          , entityType: 'user-role', requestId: 'request-1' }
        expect(entries).toEqual([
          { action: 'ROLE_ASSIGNED', ...recorded }
          , { action: 'ROLE_REMOVED', ...recorded }
        ])
      })
    })

  it('never leaves the system without Admins, even with two removals at once'
    , async function keepsAnAdmin () {
      await withSchema(async function check ({ database }) {
        const users = createPostgresUserRepository(database)
        const [firstId, secondId] = await createUsers(users, 2)
        await users.assignRole({ userId: secondId, role: 'ADMIN'
          , actorId: firstId, requestId: null })

        // Each Admin removes the other at the same time.
        const results = await Promise.all([
          users.removeRole({ userId: secondId, role: 'ADMIN'
            , actorId: firstId, requestId: null })
          , users.removeRole({ userId: firstId, role: 'ADMIN'
            , actorId: secondId, requestId: null })
        ])

        expect(results.sort()).toEqual(['last-admin', 'removed'])
        const admins = await database.query(
          'SELECT 1 FROM user_roles WHERE role = \'ADMIN\''
          , { type: QueryTypes.SELECT })
        expect(admins).toHaveLength(1)
      })
    })
})

// Registers the given number of users; the first one is the Admin.
async function createUsers (
  users: ReturnType<typeof createPostgresUserRepository>
  , count: number
): Promise<string[]> {
  const ids: string[] = []
  for (let index = 1; index <= count; index++) {
    const created = await users.create({ email: `user${index}@example.com`
      , authSubject: `sub-${index}` }, null)
    if (created.status !== 'created') {
      throw new Error('The test user was not created')
    }
    ids.push(created.user.id)
  }
  return ids
}
