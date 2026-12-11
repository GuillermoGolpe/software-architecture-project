import { createLogger } from '../../../../src/platform/logger'
import { openAccountStore } from '../../../../src/simulators/auth/accounts'
import { createAuthSimulatorApp } from '../../../../src/simulators/auth/app'
import type { RequestControl } from '../../../../src/simulators/shared/control'
import { generateKeyPair } from '../../../../src/simulators/shared/key-pair'
import { closeServers, listen } from '../../http-servers'
import { captureLogs } from '../../platform/log-capture'
import {
  createAccountsFile
  , createTestTokenIssuer
  , removeAccountsFiles
} from './fixtures'

export interface RunningSimulator {
  url: string
  publicKeyPem: string
}

// The real simulator on a free port, so adapters talk to it over HTTP as
// they would to a real service (ADR-0003). The control object changes its
// mode while the test runs.
export async function startSimulator (
  control: RequestControl
): Promise<RunningSimulator> {
  const keys = generateKeyPair()
  const app = createAuthSimulatorApp({
    logger: createLogger('silent', captureLogs().destination)
    , accounts: await openAccountStore(await createAccountsFile())
    , issueToken: await createTestTokenIssuer(keys.privateKeyPem)
    , control
  })
  return { url: await listen(app), publicKeyPem: keys.publicKeyPem }
}

export async function stopSimulators (): Promise<void> {
  await closeServers()
  await removeAccountsFiles()
}
