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
import { DELIVERIES, type Delivery } from './notifier'

export interface CnaSimulatorConfig {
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
}

export function loadCnaSimulatorConfig (
  env: NodeJS.ProcessEnv
): CnaSimulatorConfig {
  return {
    port: readVariable(env, 'CNA_SIMULATOR_PORT', PORT)
    , logLevel: readVariable(env, 'LOG_LEVEL', LOG_LEVEL)
    , privateKeyPem: requirePemVariable(env, 'CNA_PRIVATE_KEY')
    , issuer: requireVariable(env, 'CNA_ISSUER')
    , audience: requireVariable(env, 'CNA_AUDIENCE')
    , noticeTtlSeconds: readVariable(env, 'CNA_NOTICE_TTL_SECONDS', integer(1))
    , noticeRetries: readVariable(env, 'CNA_SIMULATOR_NOTICE_RETRIES'
      , integer(0))
    , noticeRetryDelayMs: readVariable(env
      , 'CNA_SIMULATOR_NOTICE_RETRY_DELAY_MS', integer(0))
    , behavior: loadBehavior(REQUEST_MODES, env, 'CNA_SIMULATOR')
    , delivery: readVariable(env, 'CNA_SIMULATOR_DELIVERY'
      , z.enum(DELIVERIES))
  }
}
