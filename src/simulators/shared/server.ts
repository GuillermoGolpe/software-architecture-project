import type { Express } from 'express'
import type { Logger } from '../../platform/logger'

export interface SimulatorServerOptions {
  name: string
  app: Express
  port: number
  logger: Logger
  // What the simulator starts with, such as its mode, logged once.
  state: object
}

// Every simulator runs in its own process (ADR-0003), so the demo can stop it
// for real. It listens the same way and closes cleanly on SIGTERM or SIGINT.
export function listenSimulator (options: SimulatorServerOptions): void {
  const { name, app, port, logger } = options
  const server = app.listen(port, function onListen (error?: Error) {
    if (error) {
      reportStartFailure(logger, name, error)
      return
    }
    logger.info({ port, ...options.state }, `${name} listening`)
  })

  function shutdown (signal: NodeJS.Signals): void {
    logger.info({ signal }, `${name} shutting down`)
    server.close(function onClose (error) {
      if (error) {
        logger.error({ error }, `${name} failed to close`)
        process.exitCode = 1
      }
    })
  }

  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
}

export function reportStartFailure (
  logger: Logger
  , name: string
  , error: unknown
): void {
  logger.fatal({ error }, `${name} failed to start`)
  process.exitCode = 1
}
