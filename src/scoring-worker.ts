import { ROLL_EVALUATED_NOTICE } from './modules/evaluation/index'
import { createRollEvaluatedHandler } from './modules/scoring/index'
import { createRollSkills } from './modules/skills/index'
import { loadScoringWorkerConfig } from './platform/config'
import { createDatabase } from './platform/database/connection'
import { createLogger } from './platform/logger'
import { startProcessMetrics } from './platform/metrics/server'
import {
  type QueueConsumer
  , startQueueConsumer
} from './platform/queue/consumer'
import { createProcessExit, stopOnSignals } from './platform/shutdown'

// The scoring worker, its own process under PM2 (ADR-0013). If it stops,
// rolls are still evaluated, and their notices wait to be resent.
const config = loadScoringWorkerConfig(process.env)
const logger = createLogger(config.logLevel)
const database = createDatabase(config.databaseUrl, config.databasePoolMax)
let consumer: QueueConsumer | null = null
// The metrics of this process (ADR-0009).
const { metrics, metricsServer } = startProcessMetrics(config.metricsPort
  , logger)

async function start (): Promise<void> {
  await database.authenticate()
  consumer = startQueueConsumer({
    redisUrl: config.redisUrl
    , handlers: {
      [ROLL_EVALUATED_NOTICE]: createRollEvaluatedHandler({
        database
        , metrics
        , logger
        , applySkill: createRollSkills(database).apply
      })
    }
    , concurrency: config.concurrency
    , logger
  })
  logger.info({ concurrency: config.concurrency }, 'Scoring worker started')

  // close waits for the notices in progress.
  stopOnSignals('Scoring worker', logger, close, fail)
}

const { close, fail } = createProcessExit('Scoring worker', logger
  , async function closeParts () {
    metricsServer.close()
    await consumer?.close()
    await database.close()
  })

start().catch(fail)
