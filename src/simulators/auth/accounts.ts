import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'

const deriveKey = promisify(scrypt) as (
  password: string
  , salt: Buffer
  , keyLength: number
) => Promise<Buffer>

const KEY_LENGTH = 64
const SALT_LENGTH = 16

const ACCOUNTS = z.array(z.object({
  sub: z.string()
  , email: z.string()
  , passwordHash: z.string()
  , salt: z.string()
}))

type Account = z.infer<typeof ACCOUNTS>[number]

// The registration contract of ADR-0004: repeating a registration with the
// same password completes it with the same sub, and another password is
// rejected, so nobody can take over an account left half created.
export type RegistrationResult =
  | { status: 'created', sub: string }
  | { status: 'existing', sub: string }
  | { status: 'conflict' }

export interface AccountStore {
  register: (email: string, password: string) => Promise<RegistrationResult>
  authenticate: (email: string, password: string) => Promise<string | null>
}

export async function openAccountStore (file: string): Promise<AccountStore> {
  const accounts = await loadAccounts(file)
  // Registrations run one at a time: two at once for the same email must not
  // both create an account.
  let queue: Promise<unknown> = Promise.resolve()

  async function registerNow (
    email: string
    , password: string
  ): Promise<RegistrationResult> {
    const existing = accounts.get(email)
    if (existing !== undefined) {
      return await matchesPassword(existing, password)
        ? { status: 'existing', sub: existing.sub }
        : { status: 'conflict' }
    }
    const salt = randomBytes(SALT_LENGTH)
    const account = {
      sub: randomUUID()
      , email
      , passwordHash: (await hash(password, salt)).toString('base64')
      , salt: salt.toString('base64')
    }
    accounts.set(email, account)
    await saveAccounts(file, accounts)
    return { status: 'created', sub: account.sub }
  }

  return {
    register: function register (email, password) {
      const result = queue.then(function registerInTurn () {
        return registerNow(normalizeEmail(email), password)
      })
      queue = result.catch(function keepQueueRunning () {
        return null
      })
      return result
    }
    , authenticate: async function authenticate (email, password) {
      const account = accounts.get(normalizeEmail(email))
      if (account === undefined || !await matchesPassword(account, password)) {
        return null
      }
      return account.sub
    }
  }
}

function normalizeEmail (email: string): string {
  return email.trim().toLowerCase()
}

function hash (password: string, salt: Buffer): Promise<Buffer> {
  return deriveKey(password, salt, KEY_LENGTH)
}

async function matchesPassword (
  account: Account
  , password: string
): Promise<boolean> {
  const expected = Buffer.from(account.passwordHash, 'base64')
  const actual = await hash(password, Buffer.from(account.salt, 'base64'))
  return timingSafeEqual(expected, actual)
}

async function loadAccounts (file: string): Promise<Map<string, Account>> {
  let content: string
  try {
    content = await readFile(file, 'utf8')
  } catch (error) {
    if (isMissingFile(error)) {
      return new Map()
    }
    throw error
  }
  const accounts = parseAccounts(file, content)
  return new Map(accounts.map(function byEmail (account) {
    return [account.email, account]
  }))
}

// A broken file stops the simulator at startup with the reason, instead of
// failing later on the first login.
function parseAccounts (file: string, content: string): Account[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch (error) {
    throw new Error(`Invalid accounts file ${file}: not valid JSON`
      , { cause: error })
  }
  const accounts = ACCOUNTS.safeParse(parsed).data
  if (accounts === undefined) {
    throw new Error(`Invalid accounts file ${file}: expected a list of `
      + 'accounts with sub, email, passwordHash and salt')
  }
  return accounts
}

// Writes a temporary file and renames it, so a crash mid-write never leaves
// a broken accounts file.
async function saveAccounts (
  file: string
  , accounts: Map<string, Account>
): Promise<void> {
  const temporaryFile = `${file}.tmp`
  const content = JSON.stringify([...accounts.values()], null, 2)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(temporaryFile, content)
  await rename(temporaryFile, file)
}

// Checks the shape and not instanceof Error: errors from node:fs may come
// from another realm, as inside Jest.
function isMissingFile (error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error
    && error.code === 'ENOENT'
}
