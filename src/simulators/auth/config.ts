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

export interface AuthSimulatorConfig {
  port: number
  logLevel: LogLevel
  privateKeyPem: string
  issuer: string
  audience: string
  tokenTtlSeconds: number
  accountsFile: string
  behavior: RequestBehavior
}

export function loadAuthSimulatorConfig (
  env: NodeJS.ProcessEnv
): AuthSimulatorConfig {
  return {
    port: readVariable(env, 'AUTH_SIMULATOR_PORT', PORT)
    , logLevel: readVariable(env, 'LOG_LEVEL', LOG_LEVEL)
    , privateKeyPem: requirePemVariable(env, 'AUTH_PRIVATE_KEY')
    , issuer: requireVariable(env, 'AUTH_ISSUER')
    , audience: requireVariable(env, 'AUTH_AUDIENCE')
    , tokenTtlSeconds: readVariable(env, 'AUTH_TOKEN_TTL_SECONDS', integer(1))
    , accountsFile: requireVariable(env, 'AUTH_SIMULATOR_ACCOUNTS_FILE')
    , behavior: loadBehavior(REQUEST_MODES, env, 'AUTH_SIMULATOR')
  }
}
