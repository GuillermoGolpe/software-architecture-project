import type { Router } from 'express'
import type { Database } from '../../platform/database/connection'
import type { AccessControl } from '../../platform/http/access-control'
import type { Logger } from '../../platform/logger'
import type { Metrics } from '../../platform/metrics/metrics'
import type { QueuedNotice } from '../../platform/queue/producer'
import { createBattleRulesAccess } from '../rules/index'
import { createScoringRouter } from './adapters/http/scoring-router'
import { createScoringMeasures } from './adapters/metrics/scoring-measures'
import {
  createPostgresEventStore
} from './adapters/persistence/postgres-events'
import {
  createPostgresScoringReads
} from './adapters/persistence/postgres-reads'
import {
  type CompensateEvent
  , createCompensateEvent
} from './application/compensate-event'
import { createGenerateEvent } from './application/generate-event'
import { detectAuraMoments } from './domain/aura-moment'
import type {
  ApplySkill
  , EventStore
  , GiveBackSkill
  , ScoringReads
} from './application/ports'

export type {
  CompensateEvent
  , Compensation
  , CompensationOutcome
} from './application/compensate-event'
export type {
  ApplySkill
  , GiveBackSkill
  , ScoringReads
} from './application/ports'
export type {
  AppliedSkill
  , AuraEvent
  , BattleScore
  , FarmerScore
} from './domain/aura-event'
export type { AuraMoment, AuraMomentKind } from './domain/aura-moment'
export { rankingOf } from './domain/ranking'
export type { Ranked } from './domain/ranking'
export type {
  BattleChange
  , CompensatingEntry
  , FarmerChange
  , ScoreChange
  , ScoreChangeKind
} from './domain/score-change'

export interface ScoringModuleOptions {
  database: Database
  // From the users module, which knows who each request comes from.
  access: AccessControl
}

export interface ScoringModule {
  router: Router
  // What battles and farmers read, passed to them by src/index.ts
  // (ADR-0014).
  reads: ScoringReads
}

// The Aura Events, the scores and the Aura Moments of F9, F10 and F11
// (ADR-0013, ADR-0014). The worker generates them; the API reads them and
// corrects them with createEventCorrections (F18).
export function createScoringModule (
  options: ScoringModuleOptions
): ScoringModule {
  const store = createPostgresEventStore(options.database)
  const reads = createPostgresScoringReads(options.database)
  return {
    router: createScoringRouter({
      findEventOfRoll: store.findEventOfRoll
      , access: options.access
    })
    , reads
  }
}

export interface EventCorrections {
  // The event to dispute, locked in the transaction of the caller until it
  // ends, so a Second Chance waits for it (ADR-0016, point 7).
  lock: EventStore['lockEvent']
  // The valid event of a roll, which Second Chance reprocesses.
  findOfRoll: EventStore['findEventOfRoll']
  compensate: CompensateEvent
  // Only Second Chance invalidates the event (ADR-0014).
  invalidate: EventStore['invalidateEvent']
}

// The corrections of F18 and Second Chance, always in the transaction of the
// caller (feature stage-8-compensations, ADR-0014, ADR-0016). The Skill
// comes back from the skills module (ADR-0015).
export function createEventCorrections (
  database: Database
  , giveBackSkill: GiveBackSkill
): EventCorrections {
  const store = createPostgresEventStore(database)
  // The rules of the battle, for the Aura Moments of a compensation (F11).
  const rules = createBattleRulesAccess(database)
  return {
    lock: store.lockEvent
    , findOfRoll: store.findEventOfRoll
    , compensate: createCompensateEvent(store, rules.rulesOf
      , detectAuraMoments, giveBackSkill)
    , invalidate: store.invalidateEvent
  }
}

export interface RollEvaluatedHandlerOptions {
  database: Database
  metrics: Metrics
  logger: Logger
  // From the skills module (F16, ADR-0011).
  applySkill: ApplySkill
}

// Handles the notice of an evaluated roll (ADR-0005, ADR-0013). The entry
// point of the scoring worker registers it for that notice type.
export function createRollEvaluatedHandler (
  options: RollEvaluatedHandlerOptions
): (notice: QueuedNotice) => Promise<void> {
  const rules = createBattleRulesAccess(options.database)
  const generateEvent = createGenerateEvent({
    store: createPostgresEventStore(options.database)
    , rulesOf: rules.rulesOf
    , applySkill: options.applySkill
    , measures: createScoringMeasures(options.metrics)
    , logger: options.logger
    , detectAuraMoments
  })
  return async function handleRollEvaluated (notice) {
    await generateEvent({ noticeId: notice.id, payload: notice.payload })
  }
}
