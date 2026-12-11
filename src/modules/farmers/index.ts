import type { Router } from 'express'
import type { Database } from '../../platform/database/connection'
import {
  createExternalServiceClient
  , type ExternalCallMeasures
} from '../../platform/external-service'
import type { AccessControl } from '../../platform/http/access-control'
import type { Logger } from '../../platform/logger'
import type { SetFarmerRole } from '../users/index'
import {
  CNA_SERVICE_POLICY
  , createHttpCnaService
} from './adapters/cna/http-cna-service'
import { createNoticeVerifier } from './adapters/cna/notice-verifier'
import { createFarmersRouter } from './adapters/http/farmers-router'
import {
  createLockEnabledFarmers
  , type LockEnabledFarmers
} from './adapters/persistence/postgres-licences'
import {
  createPostgresRegistrationRepository
} from './adapters/persistence/postgres-registrations'
import { createGetFarmerHistory } from './application/farmer-history'
import type { FarmerScoring, HistoryReads } from './application/ports'
import { createReceiveNotice } from './application/receive-notice'
import { createRequestRegistration } from './application/request-registration'

export type { LockEnabledFarmers }

export interface FarmersModuleOptions {
  database: Database
  logger: Logger
  access: AccessControl
  setFarmerRole: SetFarmerRole
  cnaServiceUrl: string
  cnaCallbackUrl: string
  cnaPublicKeyPem: string
  cnaIssuer: string
  cnaAudience: string
  // Shared by every client of the process (ADR-0009).
  externalCalls: ExternalCallMeasures
  // From the scoring module, for the global ranking and the history (F12,
  // F19, ADR-0014).
  scoring: FarmerScoring
  // From the modules that own each part of an event (F19, ADR-0014).
  history: HistoryReads
}

export interface FarmersModule {
  router: Router
  // battles checks its participants with it (F4, ADR-0008).
  lockEnabledFarmers: LockEnabledFarmers
}

// The CNA licence of F2 and F3 (ADR-0007).
export async function createFarmersModule (
  options: FarmersModuleOptions
): Promise<FarmersModule> {
  const requests = createPostgresRegistrationRepository(options.database
    , options.setFarmerRole)
  const cna = createHttpCnaService(options.cnaServiceUrl
    , options.cnaCallbackUrl
    , createExternalServiceClient('cna', CNA_SERVICE_POLICY, options.logger
      , options.externalCalls))
  const verifyNotice = await createNoticeVerifier({
    publicKeyPem: options.cnaPublicKeyPem
    , issuer: options.cnaIssuer
    , audience: options.cnaAudience
  })
  const router = createFarmersRouter({
    requestRegistration: createRequestRegistration(requests, cna)
    , findLatest: requests.findLatest
    , receiveNotice: createReceiveNotice(verifyNotice, requests
      , options.logger)
    , scoring: options.scoring
    , getHistory: createGetFarmerHistory(options.scoring, options.history)
    , access: options.access
  })
  return { router
    , lockEnabledFarmers: createLockEnabledFarmers(options.database) }
}
