import type { Router } from 'express'
import type { Database } from '../../platform/database/connection'
import {
  createExternalServiceClient
  , type ExternalCallMeasures
} from '../../platform/external-service'
import type { AccessControl } from '../../platform/http/access-control'
import type { Logger } from '../../platform/logger'
import type { Metrics } from '../../platform/metrics/metrics'
import { createCategoryList } from '../rules/index'
import { createPurchasesRouter } from './adapters/http/purchases-router'
import { createSkillsRouter } from './adapters/http/skills-router'
import {
  createHttpPaymentGateway
  , PAYMENTS_SERVICE_POLICY
} from './adapters/payments/http-payment-gateway'
import {
  createPaymentNoticeVerifier
} from './adapters/payments/notice-verifier'
import {
  createPendingPurchasesReading
} from './adapters/persistence/postgres-pending-purchases'
import {
  createPostgresPurchaseRepository
} from './adapters/persistence/postgres-purchases'
import {
  createPostgresReservationStore
} from './adapters/persistence/postgres-reservations'
import {
  createPostgresSkillRepository
} from './adapters/persistence/postgres-skills'
import { createManageSkills } from './application/manage-skills'
import type { FindCategory, PaymentGateway } from './application/ports'
import {
  type CheckPending
  , createCheckPending
  , createPurchases
} from './application/purchases'
import {
  createSkillReservations
  , type SkillReservations
} from './application/reservations'

export type { SkillReservations } from './application/reservations'
export type { Effect, SkillConditions } from './domain/skill'

// Where the payment gateway is (ADR-0012).
export interface PaymentGatewayOptions {
  serviceUrl: string
  callbackUrl: string
}

// And how its notices are verified.
export interface PaymentsOptions extends PaymentGatewayOptions {
  publicKeyPem: string
  issuer: string
  audience: string
}

export interface SkillsModuleOptions {
  database: Database
  // From the users module, which knows who each request comes from.
  access: AccessControl
  logger: Logger
  payments: PaymentsOptions
  // The calls to the gateway count in the errors by external service (R7).
  externalCalls: ExternalCallMeasures
}

export interface SkillsModule {
  router: Router
}

// The Skills of F13 and their purchase with the gateway of F14 and F15
// (ADR-0001, ADR-0011, ADR-0012).
export async function createSkillsModule (
  options: SkillsModuleOptions
): Promise<SkillsModule> {
  const { database, access, logger, payments, externalCalls } = options
  const skills = createPostgresSkillRepository(database)
  const purchases = createPostgresPurchaseRepository(database)
  const skillsRouter = createSkillsRouter({
    manageSkills: createManageSkills(skills, createFindCategory(database))
    , access
  })
  const purchasesRouter = createPurchasesRouter({
    purchases: createPurchases({
      purchases
      , skills
      , gateway: createGateway(payments, logger, externalCalls)
      , verifyNotice: await createPaymentNoticeVerifier({
        publicKeyPem: payments.publicKeyPem
        , issuer: payments.issuer
        , audience: payments.audience
      })
      , logger
    })
    , findPurchase: purchases.findById
    , inventoryOf: purchases.inventoryOf
    , access
  })
  return { router: skillsRouter.use(purchasesRouter) }
}

// The Skill armed in a roll, always in the transaction of the caller (F16,
// F9, F18, ADR-0001 rule 6, ADR-0011): aura-rolls reserves it, scoring
// applies it, evaluation releases it and disputes gives it back. The entry
// points pass it to each one.
export function createRollSkills (database: Database): SkillReservations {
  return createSkillReservations(createPostgresSkillRepository(database)
    , createPostgresReservationStore(database))
}

export interface PendingPurchasesCheckOptions {
  database: Database
  logger: Logger
  payments: PaymentGatewayOptions
  externalCalls: ExternalCallMeasures
}

// The check of the pending purchases, which its own process runs every so
// often (ADR-0012). It only calls the gateway: it receives no notices.
export function createPendingPurchasesCheck (
  options: PendingPurchasesCheckOptions
): CheckPending {
  return createCheckPending({
    purchases: createPostgresPurchaseRepository(options.database)
    , gateway: createGateway(options.payments, options.logger
      , options.externalCalls)
    , logger: options.logger
  })
}

// The pending payments of R7 (ADR-0009). Only the outbox relay registers
// it, which runs a single instance.
export function registerPurchaseStates (metrics: Metrics, database: Database)
  : void {
  metrics.state({
    name: 'purchases_pending'
    , help: 'Purchases that wait for the confirmation of the payment'
    , labelNames: []
    , read: createPendingPurchasesReading(database)
  })
}

function createGateway (
  payments: PaymentGatewayOptions
  , logger: Logger
  , externalCalls: ExternalCallMeasures
): PaymentGateway {
  return createHttpPaymentGateway(payments.serviceUrl, payments.callbackUrl
    , createExternalServiceClient('payments', PAYMENTS_SERVICE_POLICY
      , logger, externalCalls))
}

// The condition of a Skill names a category of rules, so it is looked up
// there, without case, and kept as rules has it (ADR-0010).
function createFindCategory (database: Database): FindCategory {
  const listCategories = createCategoryList(database)
  return async function findCategory (name) {
    const wanted = name.toLowerCase()
    const found = (await listCategories())
      .find((category) => category.name.toLowerCase() === wanted)
    return found?.name ?? null
  }
}
