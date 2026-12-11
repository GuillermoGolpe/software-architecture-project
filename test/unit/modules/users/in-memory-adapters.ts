import { randomUUID } from 'node:crypto'
import type {
  AccountCreation
  , AuthService
  , RevokedToken
  , SessionCreation
  , UserRepository
} from '../../../../src/modules/users/application/ports'
import {
  rolesForNewUser
  , type User
} from '../../../../src/modules/users/domain/user'

interface StoredUser extends User {
  authSubject: string
}

export interface InMemoryUserRepository extends UserRepository {
  users: StoredUser[]
  revokedTokens: RevokedToken[]
  requestIds: Array<string | null>
}

// Unit tests use these instead of Postgres (AGENTS.md, "Pruebas").
export function createInMemoryUserRepository (): InMemoryUserRepository {
  const users: StoredUser[] = []
  const revokedTokens: RevokedToken[] = []
  const requestIds: Array<string | null> = []

  function toUser ({ id, email, roles }: StoredUser): User {
    return { id, email, roles }
  }

  return {
    users
    , revokedTokens
    , requestIds
    , existsWithEmail: async function existsWithEmail (email) {
      await Promise.resolve()
      return users.some(function hasEmail (user) {
        return user.email === email
      })
    }
    , create: async function create (newUser, requestId) {
      if (await this.existsWithEmail(newUser.email)) {
        return { status: 'email-taken' }
      }
      const user = {
        id: randomUUID()
        , email: newUser.email
        , authSubject: newUser.authSubject
        , roles: rolesForNewUser(users.length === 0)
      }
      users.push(user)
      requestIds.push(requestId)
      return { status: 'created', user: toUser(user) }
    }
    , findById: async function findById (id) {
      await Promise.resolve()
      const user = users.find(function hasId (candidate) {
        return candidate.id === id
      })
      return user === undefined ? null : toUser(user)
    }
    , findSession: async function findSession (authSubject, tokenId) {
      await Promise.resolve()
      const user = users.find(function hasSubject (candidate) {
        return candidate.authSubject === authSubject
      })
      if (user === undefined) {
        return null
      }
      const revoked = revokedTokens.some(function isToken (token) {
        return token.tokenId === tokenId
      })
      return { user: toUser(user), revoked }
    }
    , assignRole: async function assignRole (change) {
      await Promise.resolve()
      const user = findStoredUser(users, change.userId)
      if (user === null) {
        return 'user-not-found'
      }
      if (user.roles.includes(change.role)) {
        return 'unchanged'
      }
      user.roles.push(change.role)
      requestIds.push(change.requestId)
      return 'assigned'
    }
    , removeRole: async function removeRole (change) {
      await Promise.resolve()
      const user = findStoredUser(users, change.userId)
      if (user === null) {
        return 'user-not-found'
      }
      const otherAdmins = users.filter(function isOtherAdmin (candidate) {
        return candidate.id !== user.id && candidate.roles.includes('ADMIN')
      })
      if (change.role === 'ADMIN' && otherAdmins.length === 0) {
        return 'last-admin'
      }
      if (!user.roles.includes(change.role)) {
        return 'unchanged'
      }
      user.roles.splice(user.roles.indexOf(change.role), 1)
      requestIds.push(change.requestId)
      return 'removed'
    }
    , revokeToken: async function revokeToken (token, requestId) {
      await Promise.resolve()
      if (!revokedTokens.some(function isToken (revoked) {
        return revoked.tokenId === token.tokenId
      })) {
        revokedTokens.push(token)
        requestIds.push(requestId)
      }
    }
  }
}

function findStoredUser (
  users: StoredUser[]
  , userId: string
): StoredUser | null {
  return users.find(function hasId (user) {
    return user.id === userId
  }) ?? null
}

// Answers every registration and login with the given results.
export function createFixedAuthService (
  account: AccountCreation
  , session: SessionCreation = { status: 'created', token: 'token' }
): AuthService {
  return {
    createAccount: async function createAccount () {
      await Promise.resolve()
      return account
    }
    , createSession: async function createSession () {
      await Promise.resolve()
      return session
    }
  }
}
