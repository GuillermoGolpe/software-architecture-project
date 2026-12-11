import type { RequestHandler } from 'express'
import { HttpError } from './http-error'

// The user behind a request, as the module that owns users reports it.
// platform/ only knows roles as names: it never imports a module (ADR-0001).
export interface AuthenticatedUser {
  id: string
  roles: string[]
  tokenId: string
  tokenExpiresAt: Date
}

export type Authentication =
  | { status: 'authenticated', user: AuthenticatedUser }
  | { status: 'invalid' | 'expired' | 'revoked' }

// Implemented by the users module and connected when the app is built
// (ADR-0003).
export type Authenticate = (token: string) => Promise<Authentication>

declare module 'express-serve-static-core' {
  interface Locals {
    user?: AuthenticatedUser
  }
}

export interface AccessControl {
  // Any logged in user.
  authenticated: RequestHandler
  // A logged in user with at least one of the roles (ADR-0004).
  requireRole: (...roles: string[]) => RequestHandler
}

const BEARER = /^Bearer (\S+)$/

const REJECTIONS = {
  invalid: ['INVALID_TOKEN', 'The token is not valid']
  , expired: ['TOKEN_EXPIRED', 'The token expired, log in again']
  , revoked: ['TOKEN_REVOKED', 'The token was revoked, log in again']
} as const

// Each route declares who can use it, so routes without a user (health,
// registration, login, external notifications) simply do not use it.
export function createAccessControl (
  authenticate: Authenticate
): AccessControl {
  const authenticated: RequestHandler = async function authenticated (
    request
    , response
    , next
  ) {
    const token = BEARER.exec(request.headers.authorization ?? '')?.[1]
    if (token === undefined) {
      throw new HttpError(401, 'MISSING_TOKEN'
        , 'Send the token in the Authorization header as Bearer <token>')
    }
    const authentication = await authenticate(token)
    if (authentication.status !== 'authenticated') {
      const [code, message] = REJECTIONS[authentication.status]
      throw new HttpError(401, code, message)
    }
    response.locals.user = authentication.user
    next()
  }

  return {
    authenticated
    , requireRole: function requireRole (...roles) {
      return async function checkRole (request, response, next) {
        await authenticated(request, response, function checkRoles () {
          const user = currentUser(response.locals)
          if (!roles.some(function held (role) {
            return user.roles.includes(role)
          })) {
            throw new HttpError(403, 'FORBIDDEN'
              , `This needs one of these roles: ${roles.join(', ')}`)
          }
          next()
        })
      }
    }
  }
}

// The user that authenticated or requireRole set for the request.
export function currentUser (
  locals: { user?: AuthenticatedUser }
): AuthenticatedUser {
  if (locals.user === undefined) {
    throw new Error('The route has no authentication middleware')
  }
  return locals.user
}
