import {
  type CnaControl
  , createCnaSimulatorApp
} from '../../../../src/simulators/cna/app'
import {
  createNotifier
  , type Notifier
} from '../../../../src/simulators/cna/notifier'
import { createRegistry } from '../../../../src/simulators/cna/registry'
import { createJwtSigner } from '../../../../src/simulators/shared/jwt-signer'
import { generateKeyPair } from '../../../../src/simulators/shared/key-pair'
import { closeServers, listen } from '../../http-servers'
import { AUDIENCE, capturingLogger, ISSUER } from './fixtures'

export interface RunningCnaSimulator {
  url: string
  publicKeyPem: string
  control: CnaControl
  notifier: Notifier
}

// The real CNA simulator on a free port, so the backend adapters talk to it
// over HTTP as they would to the CNA (ADR-0007).
export async function startCnaSimulator (
  control: CnaControl = {
    behavior: { mode: 'success', delayMs: 0 }
    , delivery: 'normal'
  }
): Promise<RunningCnaSimulator> {
  const keys = generateKeyPair()
  const { logger } = capturingLogger()
  const notifier = createNotifier({
    sign: await createJwtSigner({
      privateKeyPem: keys.privateKeyPem
      , issuer: ISSUER
      , audience: AUDIENCE
      , ttlSeconds: 60
    })
    , logger
    , control
    , retries: 2
    , retryDelayMs: 0
    , timeoutMs: 1000
  })
  const app = createCnaSimulatorApp({ logger, registry: createRegistry()
    , notifier, control })
  return { url: await listen(app), publicKeyPem: keys.publicKeyPem, control
    , notifier }
}

export const stopCnaSimulators = closeServers
