import { ROLL_REGISTERED_NOTICE } from './modules/aura-rolls/index'
import {
  checkAiModel
  , createAiEvaluation
  , createRulesCategories
  , createEvaluationMeasures
  , createRollRegisteredHandler
} from './modules/evaluation/index'
import { createRollSkills } from './modules/skills/index'
import { loadWorkerConfig } from './platform/config'
import { createDatabase } from './platform/database/connection'
import { createExternalCallMeasures } from './platform/external-service'
import { createLogger } from './platform/logger'
import { startProcessMetrics } from './platform/metrics/server'
import {
  type QueueConsumer
  , startQueueConsumer
} from './platform/queue/consumer'
import { createProcessExit, stopOnSignals } from './platform/shutdown'

// The evaluation worker, its own process under PM2 (ADR-0005). If it stops,
// the API keeps accepting rolls and their notices wait to be resent.
const config = loadWorkerConfig(process.env)
const logger = createLogger(config.logLevel)
const database = createDatabase(config.databaseUrl, config.databasePoolMax)
let consumer: QueueConsumer | null = null
// The metrics of this process (ADR-0009).
const { metrics, metricsServer } = startProcessMetrics(config.metricsPort
  , logger)
const externalCalls = createExternalCallMeasures(metrics)

async function start (): Promise<void> {
  await database.authenticate()
  await checkAiModel(config.ai, logger, externalCalls)
  const handleRollRegistered = createRollRegisteredHandler({
    database
    , askAi: createAiEvaluation(config.ai, logger
      , createRulesCategories(database), externalCalls)
    , maxInvalidAnswers: config.maxInvalidAnswers
    , releaseSkill: createRollSkills(database).release
    , logger
    , measures: createEvaluationMeasures(metrics)
  })
  consumer = startQueueConsumer({
    redisUrl: config.redisUrl
    , handlers: { [ROLL_REGISTERED_NOTICE]: handleRollRegistered }
    , concurrency: config.concurrency
    , logger
  })
  logger.info({ concurrency: config.concurrency, provider: config.ai.provider }
    , 'Evaluation worker started')

  // close waits for the rolls in progress.
  stopOnSignals('Evaluation worker', logger, close, fail)
}

const { close, fail } = createProcessExit('Evaluation worker', logger
  , async function closeParts () {
    metricsServer.close()
    await consumer?.close()
    await database.close()
  })

start().catch(fail)
