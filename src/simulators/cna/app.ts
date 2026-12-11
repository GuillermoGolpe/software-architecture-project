import { type Express, Router } from 'express'
import { z } from 'zod'
import { HttpError } from '../../platform/http/http-error'
import type { Logger } from '../../platform/logger'
import { readField, URL_TEXT } from '../../platform/schemas'
import { createSimulatorApp } from '../shared/app'
import { createBehaviorMiddleware } from '../shared/behavior'
import { type RequestControl, REQUEST_MODES } from '../shared/control'
import { createDeliveryRouter } from '../shared/notifier'
import {
  DELIVERIES
  , type DeliveryControl
  , type Notifier
} from './notifier'
import {
  type RegistrationRequest
  , type Registry
  , STATUSES
  , type Submission
} from './registry'

export type CnaControl = RequestControl & DeliveryControl

export interface CnaSimulatorOptions {
  logger: Logger
  registry: Registry
  notifier: Notifier
  control: CnaControl
}

export function createCnaSimulatorApp (options: CnaSimulatorOptions): Express {
  return createSimulatorApp({
    logger: options.logger
    , modes: REQUEST_MODES
    , control: options.control
    , routers: [createDecisionRouter(options), createCnaRouter(options)]
  })
}

// The demo plays the CNA: it chooses how notices are delivered and decides
// each request, which sends the notice to the backend.
function createDecisionRouter (options: CnaSimulatorOptions): Router {
  const { control, logger, registry, notifier } = options
  const router = Router()

  router.use(createDeliveryRouter(DELIVERIES, control, logger, 'CNA'))

  router.get('/control/registration-requests/:id', function getRequest (
    request
    , response
  ) {
    const found = registry.find(request.params.id)
    if (found === null) {
      throw notFound()
    }
    response.json(toView(found))
  })

  router.put('/control/registration-requests/:id/status', function decide (
    request
    , response
  ) {
    const status = readField(request.body, 'status', z.enum(STATUSES))
    if (status === null) {
      throw new HttpError(400, 'INVALID_STATUS', 'Send a valid status')
    }
    const change = registry.changeStatus(request.params.id, status)
    if (change.status === 'not-found') {
      throw notFound()
    }
    if (change.status === 'invalid-transition') {
      throw new HttpError(409, 'INVALID_TRANSITION'
        , `The request cannot go to ${status} from its current status`)
    }
    notifier.notify(change.request)
    response.json(toView(change.request))
  })

  return router
}

function createCnaRouter (options: CnaSimulatorOptions): Router {
  const router = Router()
  const simulate = createBehaviorMiddleware(options.control, {
    status: 422
    , code: 'CNA_REJECTED'
    , message: 'The CNA refused to take the request'
  })

  router.post('/registration-requests', simulate, function submit (
    request
    , response
  ) {
    const { request: submitted, created } = options.registry
      .submit(readSubmission(request.body))
    response.status(created ? 202 : 200).json(toView(submitted))
  })

  return router
}

const FILLED_TEXT = z.string().trim().min(1)

const SUBMISSION = z.object({
  id: z.string().min(1)
  , fullName: FILLED_TEXT
  , specialties: z.array(FILLED_TEXT).min(1)
  , callbackUrl: URL_TEXT
})

function readSubmission (body: unknown): Submission {
  const submission = SUBMISSION.safeParse(body).data
  if (submission === undefined) {
    throw new HttpError(400, 'INVALID_REGISTRATION_REQUEST'
      , 'Send an id, a fullName, at least one specialty and a callbackUrl')
  }
  return submission
}

// What the backend reads from the CNA. The callback URL and the applicant
// data are the backend's own.
export type RegistrationRequestView = Pick<RegistrationRequest
  , 'id' | 'status' | 'nationalFarmerNumber' | 'version'>

function toView (request: RegistrationRequest): RegistrationRequestView {
  return {
    id: request.id
    , status: request.status
    , nationalFarmerNumber: request.nationalFarmerNumber
    , version: request.version
  }
}

function notFound (): HttpError {
  return new HttpError(404, 'REGISTRATION_REQUEST_NOT_FOUND'
    , 'The CNA has no request with this id')
}
