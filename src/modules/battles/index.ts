import type { Router } from 'express'
import type { Database } from '../../platform/database/connection'
import type { AccessControl } from '../../platform/http/access-control'
import type { LockEnabledFarmers } from '../farmers/index'
import { createBattleRulesAccess } from '../rules/index'
import { createBattlesRouter } from './adapters/http/battles-router'
import {
  createBattleParticipation
  , createPostgresBattleRepository
} from './adapters/persistence/postgres-battles'
import {
  createChangeBattleStatus
  , createCreateBattle
} from './application/manage-battles'
import type {
  BattleParticipation
  , BattleScoring
} from './application/ports'

export type { BattleParticipation, BattleScoring }

export interface BattlesModuleOptions {
  database: Database
  access: AccessControl
  lockEnabledFarmers: LockEnabledFarmers
  scoring: BattleScoring
}

export interface BattlesModule {
  router: Router
  // F6 checks it inside the transaction that saves the roll (ADR-0008), and
  // F17 keeps a Moderator off their own battles.
  participation: BattleParticipation
}

// The battles of F4 and F5 (ADR-0008), and their query (F12, ADR-0014).
export function createBattlesModule (
  options: BattlesModuleOptions
): BattlesModule {
  const battles = createPostgresBattleRepository(options.database
    , options.lockEnabledFarmers, createBattleRulesAccess(options.database))
  const router = createBattlesRouter({
    createBattle: createCreateBattle(battles)
    , changeBattleStatus: createChangeBattleStatus(battles)
    , findBattle: battles.findById
    , scoring: options.scoring
    , access: options.access
  })
  return {
    router
    , participation: createBattleParticipation(options.database)
  }
}
