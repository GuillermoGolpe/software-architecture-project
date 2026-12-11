import { z } from 'zod'
import { parseId } from '../schemas'
import { HttpError } from './http-error'

// Reading the query of a request the same way in every module (AGENTS.md,
// rule 5). Each reader returns null for a value it rejects.

// A whole number from 1 to max, or the default when it is not sent. Anything
// else is rejected, so a wrong limit is not silently replaced.
export function readLimit (
  value: unknown
  , defaultLimit: number
  , max: number
): number | null {
  return z.string().regex(/^\d+$/).transform(Number)
    .pipe(z.int().min(1).max(max))
    .default(defaultLimit)
    .safeParse(value).data ?? null
}

// The lists of score changes show 10 unless asked, and 50 at most.
const DEFAULT_CHANGES = 10
const MAX_CHANGES = 50

// The limit of a list of score changes, or 400 INVALID_LIMIT, so every list
// asks for it the same way (F12, F19).
export function requireChangesLimit (value: unknown): number {
  const limit = readLimit(value, DEFAULT_CHANGES, MAX_CHANGES)
  if (limit === null) {
    throw new HttpError(400, 'INVALID_LIMIT'
      , `Send a limit from 1 to ${MAX_CHANGES}`)
  }
  return limit
}

// Where a list of score changes goes on: the id of the last change of the
// page before, which that page gave as next, or null for the first page
// (F19). Anything else is 400 INVALID_CURSOR.
export function requireChangesCursor (value: unknown): string | null {
  if (value === undefined) {
    return null
  }
  const cursor = parseId(value)
  if (cursor === null) {
    throw new HttpError(400, 'INVALID_CURSOR'
      , 'Send as before the next of an earlier page')
  }
  return cursor
}
