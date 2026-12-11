import { type Request, Router } from 'express'
import {
  type AccessControl
  , currentUser
} from '../../../../platform/http/access-control'
import { HttpError } from '../../../../platform/http/http-error'
import { parseId } from '../../../../platform/schemas'
import {
  DisputeError
  , type DisputeFailure
  , type Disputes
} from '../../application/disputes'
import {
  MAX_REASON_LENGTH
  , parseDecision
  , parseDisputeContent
} from '../../domain/dispute'

export interface DisputesRouterOptions {
  disputes: Disputes
  access: AccessControl
}

export function createDisputesRouter (options: DisputesRouterOptions): Router {
  const router = Router()
  const onlyModerators = options.access.requireRole('MODERATOR')

  // A suspended farmer loses the role, so cannot dispute either (F3).
  router.post('/disputes', options.access.requireRole('FARMER')
    , async function dispute (request, response) {
      const content = parseDisputeContent(request.body)
      if (content === null) {
        throw new HttpError(400, 'INVALID_DISPUTE', 'Send the id of an event '
          + `and a reason of 1 to ${MAX_REASON_LENGTH} characters`)
      }
      try {
        response.status(201).json(await options.disputes.dispute({ ...content
          , farmerId: currentUser(response.locals).id
          , requestId: response.locals.requestId ?? null }))
      } catch (error) {
        throw toHttpError(error)
      }
    })

  router.get('/disputes', onlyModerators
    , async function listPending (request, response) {
      response.json(await options.disputes.listPending(
        currentUser(response.locals).id))
    })

  router.post('/disputes/:disputeId/resolution', onlyModerators
    , async function resolve (
      request: Request<{ disputeId: string }>
      , response
    ) {
      const decision = parseDecision(request.body)
      if (decision === null) {
        throw new HttpError(400, 'INVALID_RESOLUTION'
          , 'Send a decision: CONFIRMED or ANNULLED')
      }
      const disputeId = parseId(request.params.disputeId)
      try {
        if (disputeId === null) {
          throw new DisputeError('DISPUTE_NOT_FOUND')
        }
        response.status(201).json(await options.disputes.resolve({
          disputeId
          , moderatorId: currentUser(response.locals).id
          , decision
          , requestId: response.locals.requestId ?? null
        }))
      } catch (error) {
        throw toHttpError(error)
      }
    })

  return router
}

// Typed by the failures, so a new reason without its answer does not compile.
const DOMAIN_ERRORS: Record<DisputeFailure, readonly [number, string]> = {
  EVENT_NOT_FOUND: [404, 'The event does not exist']
  , EVENT_INVALIDATED: [409
    , 'The event was replaced by a Second Chance, so it cannot be disputed']
  , NOT_A_PARTICIPANT: [403
    , 'Only a participant of the battle of the event can dispute it']
  , EVENT_ALREADY_DISPUTED: [409, 'You already disputed this event']
  , EVENT_ALREADY_ANNULLED: [409
    , 'The event was already annulled, so it admits no more disputes']
  , DISPUTE_NOT_FOUND: [404, 'The dispute does not exist']
  , MODERATOR_IN_BATTLE: [403
    , 'You take part in the battle of this event, so you cannot resolve it']
  , DISPUTE_ALREADY_RESOLVED: [409
    , 'The dispute is already closed: another moderator resolved it, or a '
      + 'Second Chance voided it']
}

function toHttpError (error: unknown): unknown {
  if (error instanceof DisputeError) {
    const [status, message] = DOMAIN_ERRORS[error.reason]
    return new HttpError(status, error.reason, message)
  }
  return error
}
