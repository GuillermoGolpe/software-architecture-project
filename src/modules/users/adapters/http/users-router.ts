import { type RequestHandler, Router } from 'express'
import { z } from 'zod'
import {
  ExternalServiceUnavailableError
} from '../../../../platform/external-service'
import {
  type AccessControl
  , currentUser
} from '../../../../platform/http/access-control'
import { HttpError } from '../../../../platform/http/http-error'
import { parseId } from '../../../../platform/schemas'
import {
  type ChangeRole
  , RoleChangeError
  , type RoleChangeFailure
} from '../../application/manage-roles'
import {
  type Registration
  , type RegisterUser
  , RegistrationError
  , type RegistrationFailure
} from '../../application/register-user'
import {
  type Login
  , LoginError
  , type LoginFailure
  , type Logout
} from '../../application/sessions'
import type { User } from '../../domain/user'

export interface UsersRouterOptions {
  registerUser: RegisterUser
  login: Login
  logout: Logout
  findUser: (id: string) => Promise<User | null>
  assignRole: ChangeRole
  removeRole: ChangeRole
  access: AccessControl
}

export function createUsersRouter (options: UsersRouterOptions): Router {
  const router = Router()

  router.post('/users', async function register (request, response) {
    try {
      const user = await options.registerUser(readRegistration(request.body)
        , response.locals.requestId ?? null)
      response.status(201).json(user)
    } catch (error) {
      throw toHttpError(error)
    }
  })

  router.get('/users/me', options.access.authenticated
    , async function getCurrentUser (request, response) {
      const user = await options.findUser(currentUser(response.locals).id)
      if (user === null) {
        const [status, message] = DOMAIN_ERRORS.USER_NOT_FOUND
        throw new HttpError(status, 'USER_NOT_FOUND', message)
      }
      response.json(user)
    })

  router.post('/sessions', async function login (request, response) {
    const { email, password } = readCredentials(request.body)
    try {
      response.status(201).json({ token: await options.login(email, password) })
    } catch (error) {
      throw toHttpError(error)
    }
  })

  router.delete('/sessions/current', options.access.authenticated
    , async function logout (request, response) {
      await options.logout(currentUser(response.locals)
        , response.locals.requestId ?? null)
      response.status(204).end()
    })

  // PUT and DELETE are idempotent by definition, like the change (R4).
  const onlyAdmins = options.access.requireRole('ADMIN')
  router.put('/users/:id/roles/:role', onlyAdmins
    , handleRoleChange(options.assignRole))
  router.delete('/users/:id/roles/:role', onlyAdmins
    , handleRoleChange(options.removeRole))

  return router
}

function handleRoleChange (
  changeRole: ChangeRole
): RequestHandler<{ id: string, role: string }> {
  return async function changeUserRole (request, response) {
    try {
      await changeRole({
        actorId: currentUser(response.locals).id
        , userId: readUserId(request.params.id)
        , role: request.params.role
        , requestId: response.locals.requestId ?? null
      })
      response.status(204).end()
    } catch (error) {
      throw toHttpError(error)
    }
  }
}

// A malformed id cannot belong to any user.
function readUserId (value: string): string {
  const id = parseId(value)
  if (id === null) {
    throw new RoleChangeError('USER_NOT_FOUND')
  }
  return id
}

// Rejected here with a 400, so a malformed request never reaches the
// authentication service and never looks like a failure of it.
const CREDENTIALS = z.object({
  email: z.string().includes('@')
  , password: z.string().min(1)
})

const REGISTRATION = CREDENTIALS.extend({ passwordConfirmation: z.string() })

type Credentials = z.infer<typeof CREDENTIALS>

function readCredentials (body: unknown): Credentials {
  const credentials = CREDENTIALS.safeParse(body).data
  if (credentials === undefined) {
    throw new HttpError(400, 'INVALID_LOGIN'
      , 'Send an email and a non-empty password')
  }
  return credentials
}

function readRegistration (body: unknown): Registration {
  const registration = REGISTRATION.safeParse(body).data
  if (registration === undefined) {
    throw new HttpError(400, 'INVALID_REGISTRATION'
      , 'Send an email, a password and its confirmation')
  }
  return registration
}

// Typed by the failures, so a new reason without its answer does not compile.
const DOMAIN_ERRORS: Record<
  RegistrationFailure | LoginFailure | RoleChangeFailure
  , readonly [number, string]
> = {
  PASSWORD_MISMATCH: [400, 'The password and its confirmation do not match']
  , EMAIL_ALREADY_REGISTERED: [409, 'The email is already registered']
  , INVALID_CREDENTIALS: [401, 'The email or the password is wrong']
  , AUTH_SERVICE_REJECTED: [502
    , 'The authentication service rejected the request']
  , INVALID_ROLE: [400, 'The role does not exist']
  , ROLE_NOT_ASSIGNABLE: [400
    , 'Only Organizer, Moderator and Admin are managed here: the Farmer role '
      + 'comes from the CNA licence']
  , CANNOT_CHANGE_OWN_ROLES: [403, 'An Admin cannot change their own roles']
  , USER_NOT_FOUND: [404, 'The user does not exist']
  , LAST_ADMIN: [409, 'The system needs at least one Admin']
}

function toHttpError (error: unknown): unknown {
  if (error instanceof RegistrationError || error instanceof LoginError
    || error instanceof RoleChangeError) {
    const [status, message] = DOMAIN_ERRORS[error.reason]
    return new HttpError(status, error.reason, message)
  }
  if (error instanceof ExternalServiceUnavailableError) {
    return new HttpError(503, 'AUTH_SERVICE_UNAVAILABLE'
      , 'The authentication service is unavailable, try again later')
  }
  return error
}
