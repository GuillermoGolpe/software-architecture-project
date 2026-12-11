import { type Express, Router } from 'express'
import { HttpError } from '../../platform/http/http-error'
import type { Logger } from '../../platform/logger'
import { createSimulatorApp } from '../shared/app'
import { createBehaviorMiddleware } from '../shared/behavior'
import { type Control, MODES } from './control'
import { evaluate, parseEvaluationRequest } from './evaluation'

export interface AiSimulatorOptions {
  logger: Logger
  control: Control
}

const CONFIDENCE = 0.9
// Below any sensible minimum, so the roll goes to review (F7).
const LOW_CONFIDENCE = 0.1

export function createAiSimulatorApp (options: AiSimulatorOptions): Express {
  return createSimulatorApp({
    logger: options.logger
    , modes: MODES
    , control: options.control
    , routers: [createEvaluationRouter(options.control)]
  })
}

function createEvaluationRouter (control: Control): Router {
  const router = Router()
  // A rejection is not retried, so the backend counts it as an invalid
  // answer (ADR-0006).
  const simulate = createBehaviorMiddleware(control, {
    status: 422
    , code: 'AI_REJECTED'
    , message: 'The AI service rejected the request'
  })
  router.post('/evaluations', simulate, function evaluateRoll (
    request
    , response
  ) {
    const evaluationRequest = parseEvaluationRequest(request.body)
    if (evaluationRequest === null) {
      throw new HttpError(400, 'INVALID_EVALUATION_REQUEST'
        , 'Send a non-empty text and at least one category with a name '
          + 'and a description')
    }
    const confidence = control.behavior.mode === 'low-confidence'
      ? LOW_CONFIDENCE
      : CONFIDENCE
    response.json(evaluate(evaluationRequest, confidence))
  })
  return router
}
