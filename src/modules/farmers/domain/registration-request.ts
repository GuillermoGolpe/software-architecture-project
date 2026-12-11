import { z } from 'zod'
import { INTEGER } from '../../../platform/schemas'

// The licence states the CNA decides (F2, F3, ADR-0007).
export const STATUSES = ['PENDING', 'APPROVED', 'OBSERVED', 'REJECTED'
  , 'SUSPENDED', 'REVOKED'] as const

export type Status = typeof STATUSES[number]

// A user has at most one request in these statuses: observed and rejected
// close a request, and a revoked one blocks asking again (ADR-0007).
export const BLOCKING_STATUSES: readonly Status[] = ['PENDING', 'APPROVED'
  , 'SUSPENDED', 'REVOKED']

export interface RegistrationRequest {
  id: string
  userId: string
  fullName: string
  specialties: string[]
  status: Status
  nationalFarmerNumber: string | null
  version: number
}

// The full state the CNA notifies, never a change (ADR-0007). An approved
// licence always carries its national farmer number.
export const NOTICE = z.object({
  sub: z.string()
  , status: z.enum(STATUSES)
  , nationalFarmerNumber: z.string().nullable()
  , version: INTEGER.min(1)
}).refine(({ status, nationalFarmerNumber }) => status !== 'APPROVED'
  || nationalFarmerNumber !== null)
  .transform(({ sub, ...notice }) => ({ registrationRequestId: sub
    , ...notice }))

export type Notice = z.infer<typeof NOTICE>

// The Farmer role holds only while the licence is approved, so a suspension
// blocks what needs the licence from that moment (F3).
export function grantsFarmerRole (status: Status): boolean {
  return status === 'APPROVED'
}

// What the user sends to ask for a licence. The specialties are free text,
// at least one, none empty (ADR-0007).
const REGISTRATION = z.object({
  fullName: z.string().trim().min(1)
  , specialties: z.array(z.string().trim().min(1)).min(1)
})

export type Registration = z.infer<typeof REGISTRATION>

export function parseRegistration (input: unknown): Registration | null {
  return REGISTRATION.safeParse(input).data ?? null
}
