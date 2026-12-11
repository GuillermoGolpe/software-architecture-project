import type {
  Authenticate
  , AuthenticatedUser
} from '../../../platform/http/access-control'
import { normalizeEmail } from '../domain/user'
import type { AuthService, UserRepository, VerifyToken } from './ports'

export type LoginFailure = 'INVALID_CREDENTIALS' | 'AUTH_SERVICE_REJECTED'

export class LoginError extends Error {
  readonly reason: LoginFailure

  constructor (reason: LoginFailure) {
    super(`Login failed: ${reason}`)
    this.name = 'LoginError'
    this.reason = reason
  }
}

export type Login = (email: string, password: string) => Promise<string>

// Logging in is the only step that needs the authentication service: the
// token it returns is verified locally afterwards (ADR-0003).
export function createLogin (authService: AuthService): Login {
  return async function login (email, password) {
    const session = await authService.createSession(normalizeEmail(email)
      , password)
    if (session.status === 'invalid-credentials') {
      throw new LoginError('INVALID_CREDENTIALS')
    }
    if (session.status === 'rejected') {
      throw new LoginError('AUTH_SERVICE_REJECTED')
    }
    return session.token
  }
}

// Verifies the signature and claims locally, then reads the roles and the
// revocation in one query, so a role change or a logout counts on the next
// request (ADR-0003, ADR-0004).
export function createAuthenticate (
  verifyToken: VerifyToken
  , users: UserRepository
): Authenticate {
  return async function authenticate (token) {
    const verification = await verifyToken(token)
    if (verification.status !== 'valid') {
      return { status: verification.status }
    }
    const session = await users.findSession(verification.subject
      , verification.tokenId)
    if (session === null) {
      return { status: 'invalid' }
    }
    if (session.revoked) {
      return { status: 'revoked' }
    }
    return {
      status: 'authenticated'
      , user: {
        id: session.user.id
        , roles: session.user.roles
        , tokenId: verification.tokenId
        , tokenExpiresAt: verification.expiresAt
      }
    }
  }
}

export type Logout = (
  user: AuthenticatedUser
  , requestId: string | null
) => Promise<void>

export function createLogout (users: UserRepository): Logout {
  return async function logout (user, requestId) {
    await users.revokeToken({
      userId: user.id
      , tokenId: user.tokenId
      , expiresAt: user.tokenExpiresAt
    }, requestId)
  }
}
