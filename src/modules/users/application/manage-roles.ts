import { ADMIN_MANAGED_ROLES, parseRole, type Role } from '../domain/user'
import type { UserRepository } from './ports'

export type RoleChangeFailure =
  | 'INVALID_ROLE'
  | 'ROLE_NOT_ASSIGNABLE'
  | 'CANNOT_CHANGE_OWN_ROLES'
  | 'USER_NOT_FOUND'
  | 'LAST_ADMIN'

export class RoleChangeError extends Error {
  readonly reason: RoleChangeFailure

  constructor (reason: RoleChangeFailure) {
    super(`Role change failed: ${reason}`)
    this.name = 'RoleChangeError'
    this.reason = reason
  }
}

export interface RoleChangeRequest {
  actorId: string
  userId: string
  role: string
  requestId: string | null
}

export type ChangeRole = (request: RoleChangeRequest) => Promise<void>

// The rules of who can change which role, before touching the database.
// An Admin never changes their own roles, so nobody removes their own Admin
// role by mistake (feature stage-1-users-and-roles).
function checkRoleChange (request: RoleChangeRequest): Role {
  if (request.actorId === request.userId) {
    throw new RoleChangeError('CANNOT_CHANGE_OWN_ROLES')
  }
  const role = parseRole(request.role)
  if (role === null) {
    throw new RoleChangeError('INVALID_ROLE')
  }
  if (!ADMIN_MANAGED_ROLES.includes(role)) {
    throw new RoleChangeError('ROLE_NOT_ASSIGNABLE')
  }
  return role
}

// Assigning a role the user already has changes nothing (R4).
export function createAssignRole (users: UserRepository): ChangeRole {
  return async function assignRole (request) {
    const role = checkRoleChange(request)
    const result = await users.assignRole({ ...request, role })
    if (result === 'user-not-found') {
      throw new RoleChangeError('USER_NOT_FOUND')
    }
  }
}

// Removing a role the user does not have changes nothing (R4).
export function createRemoveRole (users: UserRepository): ChangeRole {
  return async function removeRole (request) {
    const role = checkRoleChange(request)
    const result = await users.removeRole({ ...request, role })
    if (result === 'user-not-found') {
      throw new RoleChangeError('USER_NOT_FOUND')
    }
    if (result === 'last-admin') {
      throw new RoleChangeError('LAST_ADMIN')
    }
  }
}
