import {
  createFarmersRouter
} from '../../../../src/modules/farmers/adapters/http/farmers-router'
import type {
  CnaService
  , VerifyNotice
} from '../../../../src/modules/farmers/application/ports'
import {
  createGetFarmerHistory
} from '../../../../src/modules/farmers/application/farmer-history'
import {
  createReceiveNotice
} from '../../../../src/modules/farmers/application/receive-notice'
import {
  createRequestRegistration
} from '../../../../src/modules/farmers/application/request-registration'
import {
  createAccessControl
} from '../../../../src/platform/http/access-control'
import { createApp } from '../../../../src/platform/http/app'
import { createLogger } from '../../../../src/platform/logger'
import { captureLogs } from '../../platform/log-capture'
import {
  createInMemoryFarmerScoring
  , createInMemoryHistoryReads
  , createInMemoryRegistrationRepository
  , type InMemoryFarmerScoring
  , type InMemoryHistoryReads
  , type InMemoryRegistrationRepository
} from './in-memory-adapters'

export interface FarmersApp {
  app: ReturnType<typeof createApp>
  requests: InMemoryRegistrationRepository
  scoring: InMemoryFarmerScoring
  history: InMemoryHistoryReads
}

// The farmers routes wired like in src/modules/farmers/index.ts, with the
// in-memory repository. The token "user-1" logs in as user-1.
export function createFarmersApp (
  cna: CnaService
  , verifyNotice: VerifyNotice
): FarmersApp {
  const requests = createInMemoryRegistrationRepository()
  const scoring = createInMemoryFarmerScoring()
  const history = createInMemoryHistoryReads()
  const logger = createLogger('silent', captureLogs().destination)
  const access = createAccessControl(function authenticate (token) {
    return Promise.resolve({
      status: 'authenticated'
      , user: { id: token, roles: [], tokenId: token
        , tokenExpiresAt: new Date() }
    })
  })
  const router = createFarmersRouter({
    requestRegistration: createRequestRegistration(requests, cna)
    , findLatest: requests.findLatest
    , receiveNotice: createReceiveNotice(verifyNotice, requests, logger)
    , scoring
    , getHistory: createGetFarmerHistory(scoring, history)
    , access
  })
  return { app: createApp({
    metrics: null
    , checkReady: null
    , logger, routers: [router] }), requests, scoring, history }
}
