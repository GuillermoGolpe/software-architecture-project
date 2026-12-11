import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  createTokenIssuer
  , type IssueToken
} from '../../../../src/simulators/auth/token-issuer'

export const ISSUER = 'test-issuer'
export const AUDIENCE = 'test-audience'
export const TTL_SECONDS = 900

const directories: string[] = []

// Each test gets its own accounts file, so tests never share state.
export async function createAccountsFile (): Promise<string> {
  const directory = await mkdtemp(path.join(tmpdir(), 'auth-simulator-'))
  directories.push(directory)
  return path.join(directory, 'accounts.json')
}

export async function removeAccountsFiles (): Promise<void> {
  const removals = directories.splice(0).map(function remove (directory) {
    return rm(directory, { recursive: true, force: true })
  })
  await Promise.all(removals)
}

export function createTestTokenIssuer (
  privateKeyPem: string
): Promise<IssueToken> {
  return createTokenIssuer({
    privateKeyPem
    , issuer: ISSUER
    , audience: AUDIENCE
    , ttlSeconds: TTL_SECONDS
  })
}
