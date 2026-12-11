import pino, { type DestinationStream, type Logger } from 'pino'

export type { Logger }

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace'
  , 'silent'] as const

export type LogLevel = typeof LOG_LEVELS[number]

// Secrets and tokens never reach the logs (AGENTS.md, R6).
const REDACTED_PATHS = ['authorization', 'cookie', 'password', 'token'
  , '*.authorization', '*.cookie', '*.password', '*.token']

// The destination is a parameter so tests can read what gets logged.
export function createLogger (
  level: LogLevel
  , destination: DestinationStream = pino.destination(1)
): Logger {
  return pino({
    level
    , errorKey: 'error'
    , formatters: {
      level: function formatLevel (label) {
        return { level: label }
      }
    }
    , timestamp: pino.stdTimeFunctions.isoTime
    , redact: { paths: REDACTED_PATHS, censor: '[REDACTED]' }
  }, destination)
}
