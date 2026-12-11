import { z } from 'zod'
import {
  integer
  , LOG_LEVEL
  , PORT
  , readVariable
  , requirePemVariable
  , requireVariable
} from '../../platform/config'
import type { LogLevel } from '../../platform/logger'
import {
  loadBehavior
  , REQUEST_MODES
  , type RequestBehavior
} from '../shared/control'
import { DELIVERIES, type Delivery } from '../shared/notifier'
import { type Outcome, OUTCOMES } from './ledger'

export interface PaymentsSimulatorConfig {
  port: number
  logLevel: LogLevel
  privateKeyPem: string
  issuer: string
  audience: string
  noticeTtlSeconds: number
  noticeRetries: number
  noticeRetryDelayMs: number
  behavior: RequestBehavior
  delivery: Delivery
  outcome: Outcome
}

export function loadPaymentsSimulatorConfig (
  env: NodeJS.ProcessEnv
): PaymentsSimulatorConfig {
  return {
    port: readVariable(env, 'PAYMENTS_SIMULATOR_PORT', PORT)
    , logLevel: readVariable(env, 'LOG_LEVEL', LOG_LEVEL)
    , privateKeyPem: requirePemVariable(env, 'PAYMENTS_PRIVATE_KEY')
    , issuer: requireVariable(env, 'PAYMENTS_ISSUER')
    , audience: requireVariable(env, 'PAYMENTS_AUDIENCE')
    , noticeTtlSeconds: readVariable(env, 'PAYMENTS_NOTICE_TTL_SECONDS'
      , integer(1))
    , noticeRetries: readVariable(env, 'PAYMENTS_SIMULATOR_NOTICE_RETRIES'
      , integer(0))
    , noticeRetryDelayMs: readVariable(env
      , 'PAYMENTS_SIMULATOR_NOTICE_RETRY_DELAY_MS', integer(0))
    , behavior: loadBehavior(REQUEST_MODES, env, 'PAYMENTS_SIMULATOR')
    , delivery: readVariable(env, 'PAYMENTS_SIMULATOR_DELIVERY'
      , z.enum(DELIVERIES))
    , outcome: readVariable(env, 'PAYMENTS_SIMULATOR_OUTCOME'
      , z.enum(OUTCOMES))
  }
}
