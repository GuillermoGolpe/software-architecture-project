import { normalizeEmail, type User } from '../domain/user'
import type { AuthService, UserRepository } from './ports'

export type RegistrationFailure =
  | 'PASSWORD_MISMATCH'
  | 'EMAIL_ALREADY_REGISTERED'
  | 'AUTH_SERVICE_REJECTED'

export class RegistrationError extends Error {
  readonly reason: RegistrationFailure

  constructor (reason: RegistrationFailure) {
    super(`Registration failed: ${reason}`)
    this.name = 'RegistrationError'
    this.reason = reason
  }
}

export interface Registration {
  email: string
  password: string
  passwordConfirmation: string
}

export type RegisterUser = (
  registration: Registration
  , requestId: string | null
) => Promise<User>

// The account goes to the authentication service first and the user to our
// database after. If the second write fails, repeating the registration with
// the same password gets the same sub and completes it (ADR-0004).
export function createRegisterUser (
  users: UserRepository
  , authService: AuthService
): RegisterUser {
  return async function registerUser (registration, requestId) {
    if (registration.password !== registration.passwordConfirmation) {
      throw new RegistrationError('PASSWORD_MISMATCH')
    }
    const email = normalizeEmail(registration.email)
    if (await users.existsWithEmail(email)) {
      throw new RegistrationError('EMAIL_ALREADY_REGISTERED')
    }
    const account = await authService.createAccount(email
      , registration.password)
    if (account.status === 'conflict') {
      throw new RegistrationError('EMAIL_ALREADY_REGISTERED')
    }
    if (account.status === 'rejected') {
      throw new RegistrationError('AUTH_SERVICE_REJECTED')
    }
    const creation = await users.create({ email, authSubject: account.sub }
      , requestId)
    // Another registration of the same email won the race.
    if (creation.status === 'email-taken') {
      throw new RegistrationError('EMAIL_ALREADY_REGISTERED')
    }
    return creation.user
  }
}
