import { z } from 'zod'
import { ID, readField, text } from '../../../platform/schemas'

// The same limit as the description of a roll and the reason of a
// moderation.
export const MAX_REASON_LENGTH = 2000

export const DECISIONS = ['CONFIRMED', 'ANNULLED'] as const

// Confirmed keeps the event; annulled compensates it (ADR-0015, point 2).
export type Decision = typeof DECISIONS[number]

export interface Dispute {
  id: string
  eventId: string
  battleId: string
  farmerId: string
  reason: string
  createdAt: Date
}

export interface Resolution {
  id: string
  disputeId: string
  moderatorId: string
  decision: Decision
  resolvedAt: Date
}

// A Second Chance voids the pending disputes of the event it invalidates,
// with no Moderator (ADR-0016).
export interface VoidedResolution
  extends Omit<Resolution, 'moderatorId' | 'decision'> {
  moderatorId: null
  decision: 'VOIDED'
}

// A dispute with how it ended, or null while it waits for a Moderator: what
// the history of F19 shows of a disputed event.
export interface DisputeOfEvent extends Dispute {
  resolution: Resolution | VoidedResolution | null
}

const DISPUTE_CONTENT = z.object({
  eventId: ID
  , reason: text(MAX_REASON_LENGTH)
})

export type DisputeContent = z.infer<typeof DISPUTE_CONTENT>

// Null when the event is not an id or the reason is missing or too long.
export function parseDisputeContent (body: unknown): DisputeContent | null {
  return DISPUTE_CONTENT.safeParse(body).data ?? null
}

export function parseDecision (body: unknown): Decision | null {
  return readField(body, 'decision', z.enum(DECISIONS))
}
