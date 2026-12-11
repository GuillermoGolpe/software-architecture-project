import {
  LOG_LEVEL
  , PORT
  , readVariable
} from '../../platform/config'
import type { LogLevel } from '../../platform/logger'
import { loadBehavior } from '../shared/control'
import { type Behavior, MODES } from './control'

export interface AiSimulatorConfig {
  port: number
  logLevel: LogLevel
  behavior: Behavior
}

export function loadAiSimulatorConfig (
  env: NodeJS.ProcessEnv
): AiSimulatorConfig {
  return {
    port: readVariable(env, 'AI_SIMULATOR_PORT', PORT)
    , logLevel: readVariable(env, 'LOG_LEVEL', LOG_LEVEL)
    , behavior: loadBehavior(MODES, env, 'AI_SIMULATOR')
  }
}
