import { setTimeout as wait } from 'node:timers/promises'

// Gives up waiting on work that may never end, as a Redis paused or a
// Postgres that does not answer. The work itself is not stopped: it may still
// finish later.
export async function withTimeout<T> (
  work: Promise<T>
  , ms: number
  , what: string
): Promise<T> {
  const timer = new AbortController()
  const timeout = wait(ms, undefined, { signal: timer.signal })
    .then(function giveUp () {
      throw new Error(`${what} did not answer within ${ms} ms`)
    })
  try {
    return await Promise.race([work, timeout])
  } finally {
    timer.abort()
  }
}
