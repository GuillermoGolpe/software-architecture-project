import type { Router } from 'express'
import type { Database } from '../../platform/database/connection'
import type { AccessControl } from '../../platform/http/access-control'
import type { Logger } from '../../platform/logger'
import type { Metrics } from '../../platform/metrics/metrics'
import { createAuraRollsRouter } from './adapters/http/aura-rolls-router'
import {
  createRegistrationCounter
} from './adapters/metrics/registration-counter'
import {
  createPostgresAuraRollRepository
  , createRollsReading
  , createSecondChancesReading
} from './adapters/persistence/postgres-aura-rolls'
import {
  createPendingRollsReading
} from './adapters/persistence/postgres-pending-rolls'
import type {
  AuraRollRepository
  , BattleParticipation
  , CloseEventDisputes
  , RollEvents
  , RollSkills
} from './application/ports'
import {
  countRegistrations
  , createRegisterRoll
} from './application/register-roll'
import { createReviewRolls, type ReviewRolls } from './application/review-rolls'
import { createUseSecondChance } from './application/second-chance'

export type {
  BattleParticipation
  , CloseEventDisputes
  , FindRolls
  , FindSecondChances
  , RollEvents
  , RollSkills
  , UsedSecondChance
} from './application/ports'
export type { AuraRoll, RollStatus } from './domain/aura-roll'
// The history of F19 reads the rolls of each change and the Second Chances
// of their events (ADR-0014).
export { createRollsReading, createSecondChancesReading }
export type { ReviewRolls } from './application/review-rolls'
export { ROLL_REGISTERED_NOTICE } from './domain/aura-roll'

export interface AuraRollsModuleOptions {
  database: Database
  // From the users module, which knows who each request comes from.
  access: AccessControl
  // From the battles module (ADR-0008).
  battles: BattleParticipation
  // From the skills module (ADR-0011).
  skills: RollSkills
  // From scoring and disputes, for Second Chance (ADR-0016).
  events: RollEvents
  closeDisputes: CloseEventDisputes
  // The metrics of the API process (ADR-0009).
  metrics: Metrics
  logger: Logger
}

export interface AuraRollsModule {
  router: Router
}

export function createAuraRollsModule (
  options: AuraRollsModuleOptions
): AuraRollsModule {
  const rolls = createPostgresAuraRollRepository(options.database)
  const router = createAuraRollsRouter({
    registerRoll: countRegistrations(createRegisterRoll(rolls, options.battles
      , options.skills), createRegistrationCounter(options.metrics))
    , findRoll: rolls.findById
    , useSecondChance: createUseSecondChance({
      rolls
      , battles: options.battles
      , skills: options.skills
      , events: options.events
      , closeDisputes: options.closeDisputes
      , logger: options.logger
    })
    , access: options.access
  })
  return { router }
}

// What the evaluation needs from a roll: read it, and take it out of pending
// in the transaction of the evaluation (ADR-0001 rule 6, ADR-0005). The state
// changes only here, in the module that owns the roll.
export function createRollStates (
  database: Database
): Pick<AuraRollRepository, 'findById' | 'leavePending'> {
  const rolls = createPostgresAuraRollRepository(database)
  return { findById: rolls.findById, leavePending: rolls.leavePending }
}

// What the moderation needs: the rolls in review that a moderator may see,
// and taking one out of review in the transaction of the decision (F17,
// ADR-0006).
export function createModerationRolls (
  database: Database
  , battles: BattleParticipation
): ReviewRolls {
  return createReviewRolls(createPostgresAuraRollRepository(database)
    , battles)
}

// The pending rolls of R7, separated by who they wait for (ADR-0009). Only
// the outbox relay registers it, which runs a single instance.
export function registerRollStates (metrics: Metrics, database: Database)
  : void {
  metrics.state({
    name: 'rolls_pending'
    , help: 'Rolls that wait for the AI or for a Moderator'
    , labelNames: ['waiting']
    , read: createPendingRollsReading(database)
  })
}
