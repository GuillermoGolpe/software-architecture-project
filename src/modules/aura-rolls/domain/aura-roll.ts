import { z } from 'zod'
import { text } from '../../../platform/schemas'

// The states of a roll. It starts pending, and the evaluation takes it out of
// pending only once (ADR-0005).
export const ROLL_STATUSES = ['PENDING', 'EVALUATED', 'IN_REVIEW'
  , 'REJECTED'] as const

export type RollStatus = typeof ROLL_STATUSES[number]

// Where a roll goes when it leaves pending.
export type RollOutcome = Exclude<RollStatus, 'PENDING'>

// Where a moderator sends a roll in review (F17).
export type ReviewOutcome = Exclude<RollOutcome, 'IN_REVIEW'>

// What the farmer writes. The evidence is optional text, so a link fits in
// it and the AI reads it like the description (ADR-0006).
export interface RollContent {
  description: string
  evidence: string | null
}

export interface AuraRoll extends RollContent {
  id: string
  battleId: string
  farmerId: string
  status: RollStatus
  registeredAt: Date
  // When it went to review, or null if it never did (ADR-0009).
  inReviewSince: Date | null
}

export const MAX_TEXT_LENGTH = 2000

// The notice of a new roll carries only its id: the text stays in one place
// and never reaches Redis (feature stage-4-register-roll, D5).
export const ROLL_REGISTERED_NOTICE = 'roll-registered'

// The evidence is optional: absent, null or empty mean none.
const ROLL_CONTENT = z.object({
  description: text(MAX_TEXT_LENGTH)
  , evidence: z.string().trim().max(MAX_TEXT_LENGTH).nullish()
    .transform((evidence) => evidence === undefined || evidence === ''
      ? null
      : evidence)
})

export function parseRollContent (body: unknown): RollContent | null {
  return ROLL_CONTENT.safeParse(body).data ?? null
}
