import {
  createUsersRouter
} from '../../../../src/modules/users/adapters/http/users-router'
import type {
  AuthService
  , VerifyToken
} from '../../../../src/modules/users/application/ports'
import {
  createAssignRole
  , createRemoveRole
} from '../../../../src/modules/users/application/manage-roles'
import {
  createRegisterUser
} from '../../../../src/modules/users/application/register-user'
import {
  createAuthenticate
  , createLogin
  , createLogout
} from '../../../../src/modules/users/application/sessions'
import {
  createAccessControl
} from '../../../../src/platform/http/access-control'
import { createApp } from '../../../../src/platform/http/app'
import { createLogger } from '../../../../src/platform/logger'
import { captureLogs } from '../../platform/log-capture'
import { createInMemoryUserRepository } from './in-memory-adapters'

// The users routes wired like in src/modules/users/index.ts, with the
// in-memory repository instead of Postgres.
export function createUsersApp (
  authService: AuthService
  , verifyToken: VerifyToken
): ReturnType<typeof createApp> {
  const users = createInMemoryUserRepository()
  const router = createUsersRouter({
    registerUser: createRegisterUser(users, authService)
    , login: createLogin(authService)
    , logout: createLogout(users)
    , findUser: users.findById
    , assignRole: createAssignRole(users)
    , removeRole: createRemoveRole(users)
    , access: createAccessControl(createAuthenticate(verifyToken, users))
  })
  return createApp({
    metrics: null
    , checkReady: null
    , logger: createLogger('silent', captureLogs().destination)
    , routers: [router]
  })
}
