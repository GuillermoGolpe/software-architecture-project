import { createLogger } from '../../platform/logger'
import { listenSimulator } from '../shared/server'
import { createAiSimulatorApp } from './app'
import { loadAiSimulatorConfig } from './config'

// Plays the AI in its own process, so the demo can stop it for real and show
// its failures without breaking Ollama (ADR-0006, R8).
const config = loadAiSimulatorConfig(process.env)
const logger = createLogger(config.logLevel)
const control = { behavior: config.behavior }

listenSimulator({
  name: 'AI simulator'
  , app: createAiSimulatorApp({ logger, control })
  , port: config.port
  , logger
  , state: control.behavior
})
