import { createLogger } from '../../platform/logger'
import { createJwtSigner } from '../shared/jwt-signer'
import { createNotifier } from '../shared/notifier'
import { listenSimulator, reportStartFailure } from '../shared/server'
import { createPaymentsSimulatorApp } from './app'
import { loadPaymentsSimulatorConfig } from './config'
import { createLedger, type Payment } from './ledger'

// Plays the payment gateway in its own process, like the CNA (ADR-0012).
const config = loadPaymentsSimulatorConfig(process.env)
const logger = createLogger(config.logLevel)
const NAME = 'Payments simulator'
const NOTICE_TIMEOUT_MS = 2000

async function start (): Promise<void> {
  const sign = await createJwtSigner({
    privateKeyPem: config.privateKeyPem
    , issuer: config.issuer
    , audience: config.audience
    , ttlSeconds: config.noticeTtlSeconds
  })
  const control = {
    behavior: config.behavior
    , delivery: config.delivery
    , outcome: config.outcome
  }
  const notifier = createNotifier<Payment>({
    name: 'Payment notice'
    , idField: 'purchaseId'
    , claimsOf: (payment) => ({ status: payment.status
      , version: payment.version })
    , logFieldsOf: (payment) => ({ paymentStatus: payment.status })
    , sign
    , logger
    , control
    , retries: config.noticeRetries
    , retryDelayMs: config.noticeRetryDelayMs
    , timeoutMs: NOTICE_TIMEOUT_MS
  })
  listenSimulator({
    name: NAME
    , app: createPaymentsSimulatorApp({
      logger
      , ledger: createLedger(control)
      , notifier
      , control
    })
    , port: config.port
    , logger
    , state: { ...control.behavior, delivery: control.delivery
      , outcome: control.outcome }
  })
}

start().catch(function fail (error: unknown) {
  reportStartFailure(logger, NAME, error)
})
