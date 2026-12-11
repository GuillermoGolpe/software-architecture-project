import { z } from 'zod'
import { readField, text } from '../../../platform/schemas'
import { IMPACTS, MAGNITUDES } from '../../rules/index'

// The same limit as the description of a roll (feature stage-4-moderation,
// D2).
export const MAX_REASON_LENGTH = 2000

const REASON = text(MAX_REASON_LENGTH)

// What a moderator gives a roll in review: the same fields the AI classifies
// (F17, ADR-0006). The shape only: whether the category is in the catalog is
// checked by the moderation, which has the catalog.
const CLASSIFICATION = z.object({
  category: z.string().trim().min(1)
  , impact: z.enum(IMPACTS)
  , magnitude: z.enum(MAGNITUDES)
})

export type Classification = z.infer<typeof CLASSIFICATION>

// Null when the body does not carry one.
export function parseClassification (body: unknown): Classification | null {
  return CLASSIFICATION.safeParse(body).data ?? null
}

// A rejection gives no event, so its reason is what explains it later (F19,
// D2). Null when it is missing, empty or too long.
export function parseRejectionReason (body: unknown): string | null {
  return readField(body, 'reason', REASON)
}
