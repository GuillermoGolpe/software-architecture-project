import {
  createRegisterUser
  , RegistrationError
  , type RegistrationFailure
} from '../../../../../src/modules/users/application/register-user'
import type {
  AccountCreation
} from '../../../../../src/modules/users/application/ports'
import {
  createFixedAuthService
  , createInMemoryUserRepository
} from '../in-memory-adapters'

const CREATED: AccountCreation = { status: 'created', sub: 'sub-1' }

function registration (email: string): {
  email: string
  password: string
  passwordConfirmation: string
} {
  return { email, password: 'secret', passwordConfirmation: 'secret' }
}

describe('registerUser', function describeRegisterUser () {
  it('makes the first user Admin and the next ones plain users'
    , async function firstIsAdmin () {
      const users = createInMemoryUserRepository()
      const registerUser = createRegisterUser(users
        , createFixedAuthService(CREATED))

      const first = await registerUser(registration('ana@example.com'), 'r1')
      const second = await registerUser(registration('bob@example.com'), 'r2')

      expect(first.roles).toEqual(['ADMIN'])
      expect(second.roles).toEqual([])
      expect(users.requestIds).toEqual(['r1', 'r2'])
    })

  it('stores the email in lower case', async function normalizesEmail () {
    const registerUser = createRegisterUser(createInMemoryUserRepository()
      , createFixedAuthService(CREATED))
    const user = await registerUser(registration(' Ana@Example.com '), null)
    expect(user.email).toBe('ana@example.com')
  })

  it.each<[string, AccountCreation | null, RegistrationFailure]>([
    ['the confirmation differs', null, 'PASSWORD_MISMATCH']
    , ['the service has the email with another password'
      , { status: 'conflict' }, 'EMAIL_ALREADY_REGISTERED']
    , ['the service rejects it', { status: 'rejected' }
      , 'AUTH_SERVICE_REJECTED']
  ])('fails when %s', async function fails (description, answer, reason) {
    const registerUser = createRegisterUser(createInMemoryUserRepository()
      , createFixedAuthService(answer ?? CREATED))
    const input = answer === null
      ? { ...registration('ana@example.com'), passwordConfirmation: 'other' }
      : registration('ana@example.com')
    await expect(registerUser(input, null)).rejects
      .toEqual(new RegistrationError(reason))
  })

  it('rejects an email that is already registered'
    , async function rejectsTakenEmail () {
      const registerUser = createRegisterUser(createInMemoryUserRepository()
        , createFixedAuthService(CREATED))
      await registerUser(registration('ana@example.com'), null)
      await expect(registerUser(registration('ANA@example.com'), null))
        .rejects.toEqual(new RegistrationError('EMAIL_ALREADY_REGISTERED'))
    })
})
