import {
  createBattlesRouter
} from '../../../../src/modules/battles/adapters/http/battles-router'
import {
  createChangeBattleStatus
  , createCreateBattle
} from '../../../../src/modules/battles/application/manage-battles'
import {
  createAccessControl
} from '../../../../src/platform/http/access-control'
import { createApp } from '../../../../src/platform/http/app'
import { createLogger } from '../../../../src/platform/logger'
import { captureLogs } from '../../platform/log-capture'
import {
  createInMemoryBattleRepository
  , createInMemoryBattleScoring
  , type InMemoryBattleRepository
  , type InMemoryBattleScoring
} from './in-memory-adapters'

export interface BattlesApp {
  app: ReturnType<typeof createApp>
  battles: InMemoryBattleRepository
  scoring: InMemoryBattleScoring
}

// The battles routes wired like in src/modules/battles/index.ts, with the
// in-memory adapters. The token "organizer" logs in as an Organizer, and any
// other token as a user without roles.
export function createBattlesApp (): BattlesApp {
  const battles = createInMemoryBattleRepository()
  const scoring = createInMemoryBattleScoring()
  const access = createAccessControl(function authenticate (token) {
    return Promise.resolve({
      status: 'authenticated'
      , user: { id: token, roles: token === 'organizer' ? ['ORGANIZER'] : []
        , tokenId: token, tokenExpiresAt: new Date() }
    })
  })
  const router = createBattlesRouter({
    createBattle: createCreateBattle(battles)
    , changeBattleStatus: createChangeBattleStatus(battles)
    , findBattle: battles.findById
    , scoring
    , access
  })
  return {
    app: createApp({
      metrics: null
      , checkReady: null
      , logger: createLogger('silent', captureLogs().destination)
      , routers: [router] })
    , battles
    , scoring
  }
}
