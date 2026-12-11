import type { Sequelize } from 'sequelize'
import {
  createQueryRows
  , type Transaction
} from '../../../../platform/database/query'
import { recordOperation } from '../../../../platform/operations'
import type { RoleChange, UserRepository } from '../../application/ports'
import { type Role, rolesForNewUser, type User } from '../../domain/user'

// One fixed key for every change that decides who is Admin. With an empty
// table there is no row to lock, so two registrations at once could both
// become the first user without it (ADR-0004).
const ADMIN_LOCK_KEY = 4_101_001

// The columns and the join that read a user with its roles, grouped by user.
const USER_COLUMNS = `u.id, u.email
  , coalesce(array_agg(r.role) FILTER (WHERE r.role IS NOT NULL), '{}')
    AS roles`
const USERS_WITH_ROLES = `users u
  LEFT JOIN user_roles r ON r.user_id = u.id`

export function createPostgresUserRepository (
  database: Sequelize
): UserRepository {
  const queryRows = createQueryRows(database)

  async function lockAdmins (transaction: Transaction): Promise<void> {
    await queryRows('SELECT pg_advisory_xact_lock($1)', [ADMIN_LOCK_KEY]
      , transaction)
  }

  async function userExists (
    userId: string
    , transaction: Transaction
  ): Promise<boolean> {
    const rows = await queryRows('SELECT 1 FROM users WHERE id = $1'
      , [userId], transaction)
    return rows.length > 0
  }

  // The role an operation changed, as the thing it affected.
  async function recordRoleChange (
    transaction: Transaction
    , change: RoleChange
    , action: 'ROLE_ASSIGNED' | 'ROLE_REMOVED'
  ): Promise<void> {
    await recordOperation(database, transaction, {
      actor: { type: 'user', id: change.actorId }
      , action
      , entityType: 'user-role'
      , entityId: `${change.userId}/${change.role}`
      , requestId: change.requestId
    })
  }

  return {
    existsWithEmail: async function existsWithEmail (email) {
      const rows = await queryRows('SELECT 1 FROM users WHERE email = $1'
        , [email])
      return rows.length > 0
    }
    , findById: async function findById (id) {
      const [user] = await queryRows<User>(
        `SELECT ${USER_COLUMNS} FROM ${USERS_WITH_ROLES}
        WHERE u.id = $1 GROUP BY u.id`, [id])
      return user ?? null
    }
    , findSession: async function findSession (authSubject, tokenId) {
      const [row] = await queryRows<User & { revoked: boolean }>(`
        SELECT ${USER_COLUMNS}
          , EXISTS (SELECT 1 FROM revoked_tokens WHERE token_id = $2)
            AS revoked
        FROM ${USERS_WITH_ROLES}
        WHERE u.auth_subject = $1 GROUP BY u.id
      `, [authSubject, tokenId])
      if (row === undefined) {
        return null
      }
      const { revoked, ...user } = row
      return { user, revoked }
    }
    , revokeToken: async function revokeToken (token, requestId) {
      await database.transaction(async function revoke (transaction) {
        // Expired tokens are rejected anyway, so their rows can go.
        await queryRows('DELETE FROM revoked_tokens WHERE expires_at < now()'
          , [], transaction)
        const inserted = await queryRows(`
          INSERT INTO revoked_tokens (token_id, user_id, expires_at)
          VALUES ($1, $2, $3)
          ON CONFLICT DO NOTHING
          RETURNING token_id
        `, [token.tokenId, token.userId, token.expiresAt], transaction)
        if (inserted.length === 0) {
          return
        }
        await recordOperation(database, transaction, {
          actor: { type: 'user', id: token.userId }
          , action: 'USER_LOGGED_OUT'
          , entityType: 'session'
          , entityId: token.tokenId
          , requestId
        })
      })
    }
    , create: async function create (user, requestId) {
      return await database.transaction(async function createUser (
        transaction
      ) {
        await lockAdmins(transaction)
        const [{ hasUsers }] = await queryRows<{ hasUsers: boolean }>(
          'SELECT EXISTS (SELECT 1 FROM users) AS "hasUsers"', [], transaction)
        const inserted = await queryRows<{ id: string }>(`
          INSERT INTO users (email, auth_subject) VALUES ($1, $2)
          ON CONFLICT DO NOTHING
          RETURNING id
        `, [user.email, user.authSubject], transaction)
        if (inserted.length === 0) {
          return { status: 'email-taken' } as const
        }
        const id = inserted[0].id
        const roles: Role[] = rolesForNewUser(!hasUsers)
        for (const role of roles) {
          await queryRows(
            'INSERT INTO user_roles (user_id, role) VALUES ($1, $2)'
            , [id, role], transaction)
        }
        await recordOperation(database, transaction, {
          actor: { type: 'user', id }
          , action: 'USER_REGISTERED'
          , entityType: 'user'
          , entityId: id
          , requestId
        })
        return {
          status: 'created'
          , user: { id, email: user.email, roles }
        } as const
      })
    }
    , assignRole: async function assignRole (change) {
      return await database.transaction(async function assign (transaction) {
        if (!await userExists(change.userId, transaction)) {
          return 'user-not-found'
        }
        const inserted = await queryRows(`
          INSERT INTO user_roles (user_id, role) VALUES ($1, $2)
          ON CONFLICT DO NOTHING
          RETURNING role
        `, [change.userId, change.role], transaction)
        if (inserted.length === 0) {
          return 'unchanged'
        }
        await recordRoleChange(transaction, change, 'ROLE_ASSIGNED')
        return 'assigned'
      })
    }
    , removeRole: async function removeRole (change) {
      return await database.transaction(async function remove (transaction) {
        // Two Admins removing each other at once must not leave none.
        if (change.role === 'ADMIN') {
          await lockAdmins(transaction)
        }
        if (!await userExists(change.userId, transaction)) {
          return 'user-not-found'
        }
        if (change.role === 'ADMIN') {
          const others = await queryRows(`
            SELECT 1 FROM user_roles WHERE role = 'ADMIN' AND user_id <> $1
          `, [change.userId], transaction)
          if (others.length === 0) {
            return 'last-admin'
          }
        }
        const deleted = await queryRows(`
          DELETE FROM user_roles WHERE user_id = $1 AND role = $2
          RETURNING role
        `, [change.userId, change.role], transaction)
        if (deleted.length === 0) {
          return 'unchanged'
        }
        await recordRoleChange(transaction, change, 'ROLE_REMOVED')
        return 'removed'
      })
    }
  }
}
