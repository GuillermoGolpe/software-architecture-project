import {
  createAssignRole
  , createRemoveRole
  , RoleChangeError
  , type RoleChangeFailure
} from '../../../../../src/modules/users/application/manage-roles'
import {
  createInMemoryUserRepository
  , type InMemoryUserRepository
} from '../in-memory-adapters'

// An Admin and a plain user, registered in that order.
async function setUp (): Promise<{
  users: InMemoryUserRepository
  adminId: string
  userId: string
}> {
  const users = createInMemoryUserRepository()
  const admin = await users.create({ email: 'admin@example.com'
    , authSubject: 'sub-admin' }, null)
  const user = await users.create({ email: 'ana@example.com'
    , authSubject: 'sub-ana' }, null)
  if (admin.status !== 'created' || user.status !== 'created') {
    throw new Error('The test users were not created')
  }
  return { users, adminId: admin.user.id, userId: user.user.id }
}

describe('role management', function describeRoles () {
  it('assigns and removes a role once', async function assignsAndRemoves () {
    const { users, adminId, userId } = await setUp()
    const assignRole = createAssignRole(users)
    const removeRole = createRemoveRole(users)
    const change = { actorId: adminId, userId, role: 'ORGANIZER'
      , requestId: 'r1' }

    await assignRole(change)
    await assignRole(change)
    expect((await users.findById(userId))?.roles).toEqual(['ORGANIZER'])

    await removeRole(change)
    await removeRole(change)
    expect((await users.findById(userId))?.roles).toEqual([])
    // One entry for the assignment and one for the removal (R4).
    expect(users.requestIds.slice(2)).toEqual(['r1', 'r1'])
  })

  it.each<[string, string, RoleChangeFailure]>([
    ['a role that does not exist', 'KING', 'INVALID_ROLE']
    , ['the Farmer role', 'FARMER', 'ROLE_NOT_ASSIGNABLE']
  ])('rejects %s', async function rejectsRole (description, role, reason) {
    const { users, adminId, userId } = await setUp()
    await expect(createAssignRole(users)({ actorId: adminId, userId, role
      , requestId: null })).rejects.toEqual(new RoleChangeError(reason))
  })

  it('rejects an Admin changing their own roles'
    , async function rejectsOwnRoles () {
      const { users, adminId } = await setUp()
      await expect(createRemoveRole(users)({ actorId: adminId
        , userId: adminId, role: 'ADMIN', requestId: null }))
        .rejects.toEqual(new RoleChangeError('CANNOT_CHANGE_OWN_ROLES'))
    })

  it('rejects an unknown user', async function rejectsUnknownUser () {
    const { users, adminId } = await setUp()
    await expect(createAssignRole(users)({ actorId: adminId
      , userId: 'missing', role: 'MODERATOR', requestId: null }))
      .rejects.toEqual(new RoleChangeError('USER_NOT_FOUND'))
  })

  it('refuses to remove the last Admin', async function keepsLastAdmin () {
    const { users, adminId, userId } = await setUp()
    // The use case does not check the actor's role: the middleware does
    // (ADR-0004, point 7).
    await expect(createRemoveRole(users)({ actorId: userId, userId: adminId
      , role: 'ADMIN', requestId: null }))
      .rejects.toEqual(new RoleChangeError('LAST_ADMIN'))
  })
})
