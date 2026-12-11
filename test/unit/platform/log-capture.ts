import type { DestinationStream } from 'pino'

export type LogLine = Record<string, unknown>

export interface LogCapture {
  destination: DestinationStream
  lines: LogLine[]
}

// Collects what the logger writes, one parsed JSON object per line.
export function captureLogs (): LogCapture {
  const lines: LogLine[] = []
  const destination = {
    write: function write (line: string) {
      lines.push(JSON.parse(line) as LogLine)
    }
  }
  return { destination, lines }
}
