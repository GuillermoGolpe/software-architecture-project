import { type Request, Router } from 'express'
import {
  ExternalServiceUnavailableError
} from '../../../../platform/external-service'
import {
  type AccessControl
  , currentUser
} from '../../../../platform/http/access-control'
import { HttpError } from '../../../../platform/http/http-error'
import {
  createNoticeHandlers
  , type NoticeRejections
} from '../../../../platform/http/notices'
import {
  requireChangesCursor
  , requireChangesLimit
} from '../../../../platform/http/query'
import { parseId } from '../../../../platform/schemas'
import { rankingOf } from '../../../scoring/index'
import type { GetFarmerHistory } from '../../application/farmer-history'
import type { FarmerScoring } from '../../application/ports'
import type {
  NoticeOutcome
  , ReceiveNotice
} from '../../application/receive-notice'
import {
  type RegistrationRequestFailure
  , RegistrationRequestError
  , type RequestRegistration
} from '../../application/request-registration'
import type { RegistrationRequest } from '../../domain/registration-request'

export interface FarmersRouterOptions {
  requestRegistration: RequestRegistration
  findLatest: (userId: string) => Promise<RegistrationRequest | null>
  receiveNotice: ReceiveNotice
  scoring: FarmerScoring
  getHistory: GetFarmerHistory
  access: AccessControl
}

export function createFarmersRouter (options: FarmersRouterOptions): Router {
  const router = Router()

  // The global ranking of F12, with the same places as the ranking of a
  // battle: only the Farmers with a score change, the tied ones sharing the
  // place (criteria.md).
  router.get('/farmers/ranking', options.access.authenticated
    , async function getRanking (request, response) {
      response.json(rankingOf(await options.scoring.globalRanking()))
    })

  // The history of F19: the changes of the Farmer in every battle, each with
  // what explains it, a page at a time with before. Who the users are is of
  // the users module, so a Farmer without changes has an empty history.
  router.get('/farmers/:id/history', options.access.authenticated
    , async function getHistory (
      request: Request<{ id: string }>
      , response
    ) {
      const farmerId = parseId(request.params.id)
      if (farmerId === null) {
        throw new HttpError(404, 'FARMER_NOT_FOUND'
          , 'The farmer does not exist')
      }
      const limit = requireChangesLimit(request.query.limit)
      const before = requireChangesCursor(request.query.before)
      response.json(await options.getHistory(farmerId, limit, before))
    })

  router.post('/farmers/registration-requests', options.access.authenticated
    , async function requestRegistration (request, response) {
      try {
        const created = await options.requestRegistration(
          currentUser(response.locals).id
          , request.body
          , response.locals.requestId ?? null)
        response.status(201).json(toView(created))
      } catch (error) {
        throw toHttpError(error)
      }
    })

  router.get('/farmers/registration-requests/current'
    , options.access.authenticated
    , async function getCurrentRequest (request, response) {
      const latest = await options.findLatest(currentUser(response.locals).id)
      if (latest === null) {
        throw new HttpError(404, 'REGISTRATION_REQUEST_NOT_FOUND'
          , 'The user has not requested a licence')
      }
      response.json(toView(latest))
    })

  // The CNA calls it without a user: the signed notice is its credential
  // (ADR-0003, ADR-0007).
  router.post('/cna/notifications'
    , ...createNoticeHandlers(options.receiveNotice, NOTICE_REJECTIONS))

  return router
}

// What the CNA reads from each outcome. A discarded notice is still a 2xx,
// so the CNA stops retrying it (ADR-0007).
const NOTICE_REJECTIONS: NoticeRejections<NoticeOutcome> = {
  applied: null
  , stale: null
  , 'invalid-signature': [401, 'INVALID_NOTICE_SIGNATURE'
    , 'The notice is not signed by the CNA']
  , malformed: [400, 'INVALID_NOTICE', 'The notice content is not valid']
  , 'not-found': [404, 'REGISTRATION_REQUEST_NOT_FOUND'
    , 'There is no request with this id']
  , 'national-farmer-number-taken': [409, 'NATIONAL_FARMER_NUMBER_TAKEN'
    , 'Another user already has this national farmer number']
  , 'another-request-blocks': [409, 'REGISTRATION_ALREADY_EXISTS'
    , 'The user already has another pending, approved, suspended or revoked '
      + 'request']
}

function toView (request: RegistrationRequest): object {
  return {
    id: request.id
    , status: request.status
    , specialties: request.specialties
    , nationalFarmerNumber: request.nationalFarmerNumber
  }
}

// Typed by the failures, so a new reason without its answer does not compile.
const DOMAIN_ERRORS: Record<
  RegistrationRequestFailure
  , readonly [number, string]
> = {
  INVALID_REGISTRATION_REQUEST: [400
    , 'Send a fullName and at least one non-empty specialty']
  , REGISTRATION_ALREADY_EXISTS: [409
    , 'The user already has a pending, approved or suspended licence']
  , REGISTRATION_REVOKED: [409
    , 'The CNA revoked the licence of this user, who cannot ask again']
  , CNA_REJECTED: [502, 'The CNA rejected the request']
}

function toHttpError (error: unknown): unknown {
  if (error instanceof RegistrationRequestError) {
    const [status, message] = DOMAIN_ERRORS[error.reason]
    return new HttpError(status, error.reason, message)
  }
  if (error instanceof ExternalServiceUnavailableError) {
    return new HttpError(503, 'CNA_SERVICE_UNAVAILABLE'
      , 'The CNA is unavailable, try again later')
  }
  return error
}
