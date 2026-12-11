import type { Logger } from './logger'

// PM2 stops a process with these signals. The process finishes what it is
// doing in stop, and closes its connections, before it exits.
export function stopOnSignals (
  name: string
  , logger: Logger
  , stop: () => Promise<void>
  , fail: (error: unknown) => void
): void {
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, function onSignal () {
      logger.info({ signal }, `${name} shutting down`)
      stop().catch(fail)
    })
  }
}

export interface ProcessExit {
  close: () => Promise<void>
  // For an error the process cannot go on with: logs it, marks the exit as
  // failed and closes what it can.
  fail: (error: unknown) => void
}

// The IPC channel that PM2 opens with each process it runs, in fork and
// cluster mode.
export interface ParentChannel {
  connected?: boolean
  disconnect?: () => void
}

// How every process closes, the same way. closeParts closes what the process
// opened, in order: what takes work first. Then the process ends by itself.
export function createProcessExit (
  name: string
  , logger: Logger
  , closeParts: () => Promise<void>
  , parent: ParentChannel = process
): ProcessExit {
  async function close (): Promise<void> {
    try {
      await closeParts()
    } finally {
      // The channel of PM2 keeps the process alive after everything else is
      // closed, so PM2 would wait for kill_timeout and kill it. Also when a
      // part fails to close: the error still reaches the caller.
      if (parent.connected === true) {
        parent.disconnect?.()
      }
    }
  }

  function fail (error: unknown): void {
    logger.fatal({ error }, `${name} failed`)
    process.exitCode = 1
    close().catch(function onCloseFailure (closeError: unknown) {
      logger.error({ error: closeError }, `${name} failed to close`)
    })
  }
  return { close, fail }
}
