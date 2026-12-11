import type { Router } from 'express'
import type { Database } from '../../platform/database/connection'
import type { AccessControl } from '../../platform/http/access-control'
import type { Logger } from '../../platform/logger'
import { createDisputesRouter } from './adapters/http/disputes-router'
import {
  createDisputesReading
  , createPostgresDisputeStore
} from './adapters/persistence/postgres-disputes'
import {
  type CloseDisputes
  , createCloseDisputes
  , createDisputes
} from './application/disputes'
import type {
  BattlesOf
  , CompensateEvent
  , LockEvent
} from './application/ports'

export type { CloseDisputes, DisputesClosing } from './application/disputes'
export type { FindDisputesOfEvents } from './application/ports'
export type { DisputeOfEvent } from './domain/dispute'
// The history of F19 reads the disputes of each event (ADR-0014).
export { createDisputesReading }

export interface DisputesModuleOptions {
  database: Database
  access: AccessControl
  logger: Logger
  // From scoring, which owns the events and their compensations (ADR-0014).
  lockEvent: LockEvent
  compensate: CompensateEvent
  // From battles (ADR-0008).
  battlesOf: BattlesOf
}

export interface DisputesModule {
  router: Router
}

// The disputes of F18 (ADR-0015). The other modules come from src/index.ts,
// and run in the transaction of the resolution.
export function createDisputesModule (
  options: DisputesModuleOptions
): DisputesModule {
  const disputes = createDisputes({
    store: createPostgresDisputeStore(options.database)
    , lockEvent: options.lockEvent
    , compensate: options.compensate
    , battlesOf: options.battlesOf
    , logger: options.logger
  })
  return {
    router: createDisputesRouter({ disputes, access: options.access })
  }
}

// What a Second Chance does with the disputes of the event it invalidates,
// always in its transaction (ADR-0016). src/index.ts passes it to aura-rolls.
export function createDisputesClosing (database: Database): CloseDisputes {
  return createCloseDisputes(createPostgresDisputeStore(database))
}
