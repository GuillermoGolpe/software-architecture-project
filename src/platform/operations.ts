import type { Sequelize } from 'sequelize'
import { createQueryRows, type Transaction } from './database/query'
import type { ExternalServiceName } from './external-service'

// Who did the operation: a user, or an external service when nobody asked
// for it, like a CNA notification (ADR-0004).
export type Actor =
  | { type: 'user', id: string }
  | { type: 'service', id: ExternalServiceName }

export interface Operation {
  actor: Actor
  // A fixed CAPS_SNAKE_CASE text that each module defines.
  action: string
  entityType: string
  entityId: string
  requestId: string | null
}

// Written in the transaction of the operation itself, so there is never an
// operation without its entry or an entry without its operation (ADR-0004).
export async function recordOperation (
  database: Sequelize
  , transaction: Transaction
  , operation: Operation
): Promise<void> {
  await createQueryRows(database)(`
    INSERT INTO operations
      (actor_type, actor_id, action, entity_type, entity_id, request_id)
    VALUES ($1, $2, $3, $4, $5, $6)
  `, [operation.actor.type, operation.actor.id, operation.action
    , operation.entityType, operation.entityId, operation.requestId]
  , transaction)
}
