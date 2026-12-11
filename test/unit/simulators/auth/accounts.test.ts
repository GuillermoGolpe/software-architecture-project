import { readFile, writeFile } from 'node:fs/promises'
import { openAccountStore } from '../../../../src/simulators/auth/accounts'
import { createAccountsFile, removeAccountsFiles } from './fixtures'

describe('openAccountStore', function describeAccountStore () {
  afterAll(removeAccountsFiles)

  it('creates an account and authenticates it'
    , async function createsAndAuthenticates () {
      const store = await openAccountStore(await createAccountsFile())
      const result = await store.register('ana@example.com', 'secret')
      const sub = await store.authenticate('ana@example.com', 'secret')
      expect(result).toEqual({ status: 'created', sub })
    })

  it('completes a repeated registration with the same sub'
    , async function completesRepeatedRegistration () {
      const store = await openAccountStore(await createAccountsFile())
      const first = await store.register('ana@example.com', 'secret')
      const second = await store.register('ANA@example.com ', 'secret')
      expect(first.status).toBe('created')
      expect(second).toEqual({
        status: 'existing'
        , sub: first.status === 'created' ? first.sub : null
      })
    })

  it('rejects a registration of a taken email with another password'
    , async function rejectsTakenEmail () {
      const store = await openAccountStore(await createAccountsFile())
      await store.register('ana@example.com', 'secret')
      const result = await store.register('ana@example.com', 'other')
      expect(result).toEqual({ status: 'conflict' })
    })

  it('creates one account for two registrations at once'
    , async function serializesRegistrations () {
      const store = await openAccountStore(await createAccountsFile())
      const results = await Promise.all([
        store.register('ana@example.com', 'secret')
        , store.register('ana@example.com', 'secret')
      ])
      const statuses = results.map(function toStatus (result) {
        return result.status
      })
      expect(statuses.sort()).toEqual(['created', 'existing'])
    })

  it('does not authenticate a wrong password or an unknown email'
    , async function rejectsWrongCredentials () {
      const store = await openAccountStore(await createAccountsFile())
      await store.register('ana@example.com', 'secret')
      expect(await store.authenticate('ana@example.com', 'wrong')).toBeNull()
      expect(await store.authenticate('bob@example.com', 'secret')).toBeNull()
    })

  it('keeps the accounts after a restart, without plain passwords'
    , async function persistsHashedAccounts () {
      const file = await createAccountsFile()
      const store = await openAccountStore(file)
      await store.register('ana@example.com', 'plain-secret')

      expect(await readFile(file, 'utf8')).not.toContain('plain-secret')
      const restarted = await openAccountStore(file)
      expect(await restarted.authenticate('ana@example.com', 'plain-secret'))
        .not.toBeNull()
    })

  it.each([
    ['is not JSON', 'not json', 'not valid JSON']
    , ['is not a list', '{}', 'expected a list of accounts']
    , ['has an account without salt'
      , '[{"sub":"1","email":"a@b.c","passwordHash":"x"}]'
      , 'expected a list of accounts']
  ])('refuses an accounts file that %s'
    , async function refusesInvalidFile (name, content, reason) {
      const file = await createAccountsFile()
      await writeFile(file, content)
      await expect(openAccountStore(file)).rejects
        .toThrow(`Invalid accounts file ${file}: ${reason}`)
    })
})
