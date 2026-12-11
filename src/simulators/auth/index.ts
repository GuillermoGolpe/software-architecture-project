import { createLogger } from '../../platform/logger'
import { listenSimulator, reportStartFailure } from '../shared/server'
import { openAccountStore } from './accounts'
import { createAuthSimulatorApp } from './app'
import { loadAuthSimulatorConfig } from './config'
import { createTokenIssuer } from './token-issuer'

// Plays the external authentication service in its own process, so the demo
// can stop it for real (ADR-0003).
const NAME = 'Auth simulator'
const config = loadAuthSimulatorConfig(process.env)
const logger = createLogger(config.logLevel)

async function start (): Promise<void> {
  const accounts = await openAccountStore(config.accountsFile)
  const issueToken = await createTokenIssuer({
    privateKeyPem: config.privateKeyPem
    , issuer: config.issuer
    , audience: config.audience
    , ttlSeconds: config.tokenTtlSeconds
  })
  const control = { behavior: config.behavior }
  listenSimulator({
    name: NAME
    , app: createAuthSimulatorApp({ logger, accounts, issueToken, control })
    , port: config.port
    , logger
    , state: control.behavior
  })
}

start().catch(function fail (error: unknown) {
  reportStartFailure(logger, NAME, error)
})
