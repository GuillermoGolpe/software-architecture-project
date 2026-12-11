import type { Express, Router } from 'express'
import { createApp } from '../../platform/http/app'
import type { Logger } from '../../platform/logger'
import { type Control, createControlRouter } from './control'

export interface SimulatorAppOptions<Mode extends string> {
  logger: Logger
  modes: readonly Mode[]
  control: Control<Mode>
  routers: Router[]
}

// Every simulator serves its mode control next to its own routes.
export function createSimulatorApp<Mode extends string> (
  options: SimulatorAppOptions<Mode>
): Express {
  return createApp({
    metrics: null
    , checkReady: null
    , logger: options.logger
    , routers: [
      createControlRouter(options.modes, options.control, options.logger)
      , ...options.routers
    ]
  })
}
