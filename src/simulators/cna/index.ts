import { createLogger } from '../../platform/logger'
import { createJwtSigner } from '../shared/jwt-signer'
import { listenSimulator, reportStartFailure } from '../shared/server'
import { createCnaSimulatorApp } from './app'
import { loadCnaSimulatorConfig } from './config'
import { createNotifier } from './notifier'
import { createRegistry } from './registry'

// Plays the CNA in its own process, like the auth simulator (ADR-0007).
const config = loadCnaSimulatorConfig(process.env)
const logger = createLogger(config.logLevel)
const NAME = 'CNA simulator'
const NOTICE_TIMEOUT_MS = 2000

async function start (): Promise<void> {
  const sign = await createJwtSigner({
    privateKeyPem: config.privateKeyPem
    , issuer: config.issuer
    , audience: config.audience
    , ttlSeconds: config.noticeTtlSeconds
  })
  const control = { behavior: config.behavior, delivery: config.delivery }
  const notifier = createNotifier({
    sign
    , logger
    , control
    , retries: config.noticeRetries
    , retryDelayMs: config.noticeRetryDelayMs
    , timeoutMs: NOTICE_TIMEOUT_MS
  })
  listenSimulator({
    name: NAME
    , app: createCnaSimulatorApp({
      logger
      , registry: createRegistry()
      , notifier
      , control
    })
    , port: config.port
    , logger
    , state: { ...control.behavior, delivery: control.delivery }
  })
}

start().catch(function fail (error: unknown) {
  reportStartFailure(logger, NAME, error)
})
