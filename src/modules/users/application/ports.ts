import type { Role, User } from '../domain/user'

// The answer of the authentication service to a registration (ADR-0004).
// When the service fails or does not answer, the adapter throws
// ExternalServiceUnavailableError instead.
export type AccountCreation =
  | { status: 'created', sub: string }
  | { status: 'conflict' }
  | { status: 'rejected' }

// The answer of the authentication service to a login. A wrong password is
// an answer, not a failure, so it is never retried (ADR-0003).
export type SessionCreation =
  | { status: 'created', token: string }
  | { status: 'invalid-credentials' }
  | { status: 'rejected' }

export interface AuthService {
  createAccount: (email: string, password: string) => Promise<AccountCreation>
  createSession: (email: string, password: string) => Promise<SessionCreation>
}

// What the token says once its signature and claims are checked locally,
// without calling the service (ADR-0003).
export type TokenVerification =
  | { status: 'valid', subject: string, tokenId: string, expiresAt: Date }
  | { status: 'invalid' | 'expired' }

export type VerifyToken = (token: string) => Promise<TokenVerification>

export interface NewUser {
  email: string
  authSubject: string
}

export type UserCreation =
  | { status: 'created', user: User }
  | { status: 'email-taken' }

export interface UserRepository {
  existsWithEmail: (email: string) => Promise<boolean>
  // Creates the user, gives the first one the Admin role and records the
  // operation, all in one transaction.
  create: (user: NewUser, requestId: string | null) => Promise<UserCreation>
  findById: (id: string) => Promise<User | null>
  // The user of a token and whether the token was revoked, in the single
  // query that every authenticated request makes (ADR-0003).
  findSession: (authSubject: string, tokenId: string) => Promise<Session | null>
  // Idempotent: revoking a revoked token changes nothing and records no
  // operation (R4).
  revokeToken: (token: RevokedToken, requestId: string | null) => Promise<void>
  // Both record an operation only when the role actually changed (R4).
  assignRole: (change: RoleChange) => Promise<RoleAssignment>
  removeRole: (change: RoleChange) => Promise<RoleRemoval>
}

export interface RoleChange {
  userId: string
  role: Role
  actorId: string
  requestId: string | null
}

export type RoleAssignment = 'assigned' | 'unchanged' | 'user-not-found'

// last-admin: removing it would leave the system without Admins (ADR-0004).
export type RoleRemoval =
  | 'removed'
  | 'unchanged'
  | 'user-not-found'
  | 'last-admin'

export interface Session {
  user: User
  revoked: boolean
}

export interface RevokedToken {
  userId: string
  tokenId: string
  expiresAt: Date
}
