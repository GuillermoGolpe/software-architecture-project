import { type Request, type Response, Router } from 'express'
import {
  type AccessControl
  , currentUser
} from '../../../../platform/http/access-control'
import { HttpError } from '../../../../platform/http/http-error'
import { parseId } from '../../../../platform/schemas'
import type {
  ConfidenceThreshold
} from '../../application/confidence-threshold'
import {
  type Moderation
  , ModerationError
  , type ModerationFailure
} from '../../application/moderation'
import type { ModerationOutcome } from '../../application/ports'
import { parseConfidenceThreshold } from '../../domain/ai-evaluation'
import {
  MAX_REASON_LENGTH
  , parseClassification
  , parseRejectionReason
} from '../../domain/moderation'

export interface EvaluationRouterOptions {
  confidenceThreshold: ConfidenceThreshold
  moderation: Moderation
  access: AccessControl
}

const THRESHOLD_PATH = '/evaluation/confidence-threshold'

type RollRequest = Request<{ rollId: string }>

export function createEvaluationRouter (
  options: EvaluationRouterOptions
): Router {
  const router = Router()
  const onlyAdmins = options.access.requireRole('ADMIN')
  const onlyModerators = options.access.requireRole('MODERATOR')

  // The Administrator configures the minimum (F7, ADR-0006, D13).
  router.get(THRESHOLD_PATH, onlyAdmins
    , async function getThreshold (request, response) {
      const confidenceThreshold = await options.confidenceThreshold.find()
      response.json({ confidenceThreshold })
    })

  router.put(THRESHOLD_PATH, onlyAdmins
    , async function changeThreshold (request, response) {
      const value = parseConfidenceThreshold(request.body)
      if (value === null) {
        throw new HttpError(400, 'INVALID_CONFIDENCE_THRESHOLD'
          , 'Send confidenceThreshold as a number from 0 to 1')
      }
      const confidenceThreshold = await options.confidenceThreshold.change({
        value
        , adminId: currentUser(response.locals).id
        , requestId: response.locals.requestId ?? null
      })
      response.json({ confidenceThreshold })
    })

  // The Moderator classifies or rejects the rolls in review (F17, ADR-0006).
  router.get('/moderation/rolls', onlyModerators
    , async function listRolls (request, response) {
      response.json(
        await options.moderation.listRolls(currentUser(response.locals).id))
    })

  router.post('/moderation/rolls/:rollId/classification', onlyModerators
    , async function classify (request: RollRequest, response) {
      const classification = parseClassification(request.body)
      if (classification === null) {
        throw new HttpError(400, 'INVALID_CLASSIFICATION', 'Send a category, '
          + 'an impact (positive or negative) and a magnitude (minor, medium, '
          + 'high or epic)')
      }
      await moderate(request, response
        , { decision: 'CLASSIFIED', classification })
    })

  router.post('/moderation/rolls/:rollId/rejection', onlyModerators
    , async function reject (request: RollRequest, response) {
      const reason = parseRejectionReason(request.body)
      if (reason === null) {
        throw new HttpError(400, 'INVALID_REJECTION'
          , `Send a reason of 1 to ${MAX_REASON_LENGTH} characters`)
      }
      await moderate(request, response, { decision: 'REJECTED', reason })
    })

  async function moderate (
    request: RollRequest
    , response: Response
    , outcome: ModerationOutcome
  ): Promise<void> {
    const rollId = parseId(request.params.rollId)
    if (rollId === null) {
      throw toHttpError(new ModerationError('ROLL_NOT_FOUND'))
    }
    try {
      const decision = await options.moderation.moderate({
        rollId
        , moderatorId: currentUser(response.locals).id
        , requestId: response.locals.requestId ?? null
        , outcome
      })
      response.status(201).json(decision)
    } catch (error) {
      throw toHttpError(error)
    }
  }

  return router
}

// Typed by the failures, so a new reason without its answer does not compile.
const DOMAIN_ERRORS: Record<ModerationFailure
  , readonly [number, string]> = {
  ROLL_NOT_FOUND: [404, 'The roll does not exist']
  , MODERATOR_IN_BATTLE: [403
    , 'You take part in the battle of this roll, so you cannot moderate it']
  , UNKNOWN_CATEGORY: [400, 'The category is not in the catalog']
  , ROLL_NOT_IN_REVIEW: [409
    , 'The roll is not in review: another moderator may have decided first']
}

function toHttpError (error: unknown): unknown {
  if (error instanceof ModerationError) {
    const [status, message] = DOMAIN_ERRORS[error.reason]
    return new HttpError(status, error.reason, message)
  }
  return error
}
