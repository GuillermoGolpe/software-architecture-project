import type { Router } from 'express'
import type { AiConfig } from '../../platform/config'
import type { Database } from '../../platform/database/connection'
import {
  createExternalServiceClient
  , type ExternalCallMeasures
  , ExternalServiceUnavailableError
} from '../../platform/external-service'
import type { AccessControl } from '../../platform/http/access-control'
import type { Logger } from '../../platform/logger'
import type { Metrics } from '../../platform/metrics/metrics'
import type { QueuedNotice } from '../../platform/queue/producer'
import {
  type BattleParticipation
  , createModerationRolls
  , createRollStates
} from '../aura-rolls/index'
import {
  checkOllamaModel
  , createOllamaEvaluator
  , missingModelError
} from './adapters/ai/ollama'
import { createSimulatorEvaluator } from './adapters/ai/simulator'
import { createRulesCategories } from './adapters/categories/rules'
import { createEvaluationRouter } from './adapters/http/evaluation-router'
import {
  createEvaluationMeasures
} from './adapters/metrics/evaluation-measures'
import {
  createEvaluationsReading
  , createPostgresEvaluationStore
} from './adapters/persistence/postgres-evaluations'
import { type AskAi, createAskAi } from './application/ask-ai'
import {
  createConfidenceThreshold
} from './application/confidence-threshold'
import { createEvaluateRoll } from './application/evaluate-roll'
import { createModeration } from './application/moderation'
import type {
  AiEvaluator
  , CategoryCatalog
  , EvaluationMeasures
  , ReleaseSkill
} from './application/ports'

export type { AiOutcome, AskAi } from './application/ask-ai'
export type {
  CategoryCatalog
  , EvaluationMeasures
  , FindEvaluations
  , RecordedEvaluation
  , ReleaseSkill
} from './application/ports'
// The history of F19 reads the evaluation of each event (ADR-0014).
export { createEvaluationsReading }
// The worker asks rules for the categories, as the API does (ADR-0006).
export { createRulesCategories }
export { createEvaluationMeasures }
export { ROLL_EVALUATED_NOTICE } from './domain/ai-evaluation'

export interface EvaluationModuleOptions {
  database: Database
  // From the users module, which knows who each request comes from.
  access: AccessControl
  logger: Logger
  // From the battles module, so a Moderator never moderates their own
  // battles (F17).
  battles: BattleParticipation
  // From the skills module (F16, ADR-0011).
  releaseSkill: ReleaseSkill
  // The metrics of the API process (ADR-0009).
  metrics: Metrics
}

export interface EvaluationModule {
  router: Router
}

// The routes of the API. The evaluation itself runs in the worker.
export function createEvaluationModule (
  options: EvaluationModuleOptions
): EvaluationModule {
  const store = createPostgresEvaluationStore(options.database)
  return {
    router: createEvaluationRouter({
      confidenceThreshold: createConfidenceThreshold(store)
      , moderation: createModeration({
        rolls: createModerationRolls(options.database, options.battles)
        , store
        , releaseSkill: options.releaseSkill
        , categories: createRulesCategories(options.database)
        , logger: options.logger
        , measures: createEvaluationMeasures(options.metrics)
      })
      , access: options.access
    })
  }
}

// The AI that evaluates the rolls, chosen by configuration (ADR-0006):
// Ollama, or the simulator to show its failures.
export function createAiEvaluation (
  ai: AiConfig
  , logger: Logger
  , categories: CategoryCatalog
  , externalCalls: ExternalCallMeasures | null = null
): AskAi {
  return createAskAi(createAiEvaluator(ai, logger, externalCalls), categories)
}

function createAiEvaluator (
  ai: AiConfig
  , logger: Logger
  , externalCalls: ExternalCallMeasures | null
): AiEvaluator {
  const client = createExternalServiceClient('ai', ai.policy, logger
    , externalCalls)
  if (ai.provider === 'ollama') {
    return createOllamaEvaluator(
      { url: ai.ollamaUrl, model: ai.ollamaModel }, client)
  }
  return createSimulatorEvaluator(ai.simulatorUrl, client)
}

// Without the model the worker does not start. Ollama down is only logged:
// the rolls wait in the queue for it, as with any fall of the AI.
export async function checkAiModel (
  ai: AiConfig
  , logger: Logger
  , externalCalls: ExternalCallMeasures | null = null
): Promise<void> {
  if (ai.provider !== 'ollama') {
    return
  }
  const client = createExternalServiceClient('ai', ai.policy, logger
    , externalCalls)
  let check
  try {
    check = await checkOllamaModel(
      { url: ai.ollamaUrl, model: ai.ollamaModel }, client)
  } catch (error) {
    if (!(error instanceof ExternalServiceUnavailableError)) {
      throw error
    }
    logger.warn({ service: 'ai', error }
      , 'Ollama did not answer, the model was not checked')
    return
  }
  if (check === 'missing') {
    throw missingModelError(ai.ollamaModel)
  }
}

export interface RollRegisteredHandlerOptions {
  database: Database
  askAi: AskAi
  maxInvalidAnswers: number
  // From the skills module (F16, ADR-0011).
  releaseSkill: ReleaseSkill
  logger: Logger
  // Created once per process with createEvaluationMeasures (ADR-0009).
  measures: EvaluationMeasures
}

// Handles the notice of a registered roll (ADR-0005). The entry point of the
// worker registers it for that notice type.
export function createRollRegisteredHandler (
  options: RollRegisteredHandlerOptions
): (notice: QueuedNotice) => Promise<void> {
  const evaluateRoll = createEvaluateRoll({
    askAi: options.askAi
    , rolls: createRollStates(options.database)
    , store: createPostgresEvaluationStore(options.database)
    , releaseSkill: options.releaseSkill
    , maxInvalidAnswers: options.maxInvalidAnswers
    , measures: options.measures
    , logger: options.logger
  })
  return async function handleRollRegistered (notice) {
    await evaluateRoll({ noticeId: notice.id, rollId: notice.payload.rollId })
  }
}
