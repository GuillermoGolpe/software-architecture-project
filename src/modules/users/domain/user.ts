import { z } from 'zod'

// Usuario is not stored: every registered user is one (ADR-0004).
export const ROLES = ['FARMER', 'ORGANIZER', 'MODERATOR', 'ADMIN'] as const

export type Role = typeof ROLES[number]

// The Farmer role comes only from the CNA licence, which the farmers module
// writes (F2, F3, ADR-0004), so an Admin cannot assign or remove it.
export const ADMIN_MANAGED_ROLES: readonly Role[] = ['ORGANIZER', 'MODERATOR'
  , 'ADMIN']

const ROLE = z.enum(ROLES)

export function parseRole (value: string): Role | null {
  return ROLE.safeParse(value).data ?? null
}

export interface User {
  id: string
  email: string
  roles: Role[]
}

// Ana@x.com and ana@x.com are the same person, so they cannot be two users.
export function normalizeEmail (email: string): string {
  return email.trim().toLowerCase()
}

// The first registered user is the Admin (criteria.md, ADR-0004).
export function rolesForNewUser (isFirstUser: boolean): Role[] {
  return isFirstUser ? ['ADMIN'] : []
}
