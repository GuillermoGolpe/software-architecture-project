import { z } from 'zod'

// The pieces of the input schemas that every module reads the same way
// (AGENTS.md, "Herramientas"). Each module builds its schemas with Zod in the
// place that validates them, and these keep the shared rules in one place.

// A UUID in any version, as Postgres takes it, and in lower case, as Postgres
// returns it.
export const ID = z.guid().toLowerCase()

// The id in lower case, or null when the value is not one: such a value
// cannot belong to any row, and Postgres would reject it in a UUID column.
export function parseId (value: unknown): string | null {
  return ID.safeParse(value).data ?? null
}

// A whole number that fits a Postgres INTEGER, the type of the columns that
// keep it: a bigger one would reach the database and fail there.
export const INTEGER = z.int().min(-2_147_483_648).max(2_147_483_647)

// A date as a client sends it, in any format Date reads.
export const DATE = z.string().transform((value) => new Date(value))
  .pipe(z.date())

// A URL the server can call, like the callback of a notice.
export const URL_TEXT = z.string().refine((value) => URL.canParse(value))

const FIELDS = z.record(z.string(), z.unknown())

// One field of a body, read with its schema: null when it is missing or
// wrong.
export function readField<Schema extends z.ZodType> (
  body: unknown
  , name: string
  , schema: Schema
): z.output<Schema> | null {
  const field = schema.safeParse(FIELDS.safeParse(body).data?.[name])
  return field.success ? field.data : null
}

// Trimmed text of 1 to maxLength characters.
export function text (maxLength: number): z.ZodString {
  return z.string().trim().min(1).max(maxLength)
}
