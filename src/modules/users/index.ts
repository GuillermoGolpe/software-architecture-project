import type { Router } from 'express'
import type { Database } from '../../platform/database/connection'
import {
  createExternalServiceClient
  , type ExternalCallMeasures
} from '../../platform/external-service'
import {
  type AccessControl
  , createAccessControl
} from '../../platform/http/access-control'
import type { Logger } from '../../platform/logger'
import {
  AUTH_SERVICE_POLICY
  , createHttpAuthService
} from './adapters/auth/http-auth-service'
import { createTokenVerifier } from './adapters/auth/jwt-verifier'
import { createUsersRouter } from './adapters/http/users-router'
import {
  createSetFarmerRole
  , type SetFarmerRole
} from './adapters/persistence/postgres-farmer-role'
import {
  createPostgresUserRepository
} from './adapters/persistence/postgres-user-repository'
import {
  createAssignRole
  , createRemoveRole
} from './application/manage-roles'
import { createRegisterUser } from './application/register-user'
import {
  createAuthenticate
  , createLogin
  , createLogout
} from './application/sessions'

export type { SetFarmerRole }

export interface UsersModuleOptions {
  database: Database
  logger: Logger
  authServiceUrl: string
  authPublicKeyPem: string
  authIssuer: string
  authAudience: string
  // Shared by every client of the process (ADR-0009).
  externalCalls: ExternalCallMeasures
}

export interface UsersModule {
  router: Router
  // Other modules protect their routes with it (ADR-0003, ADR-0004).
  access: AccessControl
  // Only farmers uses it, with the licence (ADR-0004).
  setFarmerRole: SetFarmerRole
}

export async function createUsersModule (
  options: UsersModuleOptions
): Promise<UsersModule> {
  const users = createPostgresUserRepository(options.database)
  const authService = createHttpAuthService(options.authServiceUrl
    , createExternalServiceClient('auth', AUTH_SERVICE_POLICY, options.logger
      , options.externalCalls))
  const verifyToken = await createTokenVerifier({
    publicKeyPem: options.authPublicKeyPem
    , issuer: options.authIssuer
    , audience: options.authAudience
  })
  const access = createAccessControl(createAuthenticate(verifyToken, users))
  const router = createUsersRouter({
    registerUser: createRegisterUser(users, authService)
    , login: createLogin(authService)
    , logout: createLogout(users)
    , findUser: users.findById
    , assignRole: createAssignRole(users)
    , removeRole: createRemoveRole(users)
    , access
  })
  return { router, access
    , setFarmerRole: createSetFarmerRole(options.database) }
}
