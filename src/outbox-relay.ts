import {
  registerRollStates
  , ROLL_REGISTERED_NOTICE
} from './modules/aura-rolls/index'
import { ROLL_EVALUATED_NOTICE } from './modules/evaluation/index'
import { registerPurchaseStates } from './modules/skills/index'
import { loadRelayConfig } from './platform/config'
import { createDatabase } from './platform/database/connection'
import { createLogger } from './platform/logger'
import { startProcessMetrics } from './platform/metrics/server'
import {
  registerOutboxStates
  , registerQueueStates
} from './platform/queue/metrics'
import { createQueueProducer } from './platform/queue/producer'
import { startRelay } from './platform/queue/relay'
import { createProcessExit, stopOnSignals } from './platform/shutdown'

// The outbox relay, its own process under PM2 (ADR-0005). If it stops, the
// API keeps accepting rolls and their notices wait in the outbox.
const config = loadRelayConfig(process.env)
const logger = createLogger(config.logLevel)
const database = createDatabase(config.databaseUrl, config.databasePoolMax)
// The metrics of this process (ADR-0009). The states of R7 are added here,
// because the relay runs a single instance.
const { metrics, metricsServer } = startProcessMetrics(config.metricsPort
  , logger)
const producer = createQueueProducer({
  redisUrl: config.redisUrl
  , job: config.job
  , timeoutMs: config.queueTimeoutMs
  , logger
})
registerRollStates(metrics, database)
registerPurchaseStates(metrics, database)
const NOTICE_TYPES = [ROLL_REGISTERED_NOTICE, ROLL_EVALUATED_NOTICE]
registerQueueStates(metrics, producer, NOTICE_TYPES)
registerOutboxStates(metrics, database, NOTICE_TYPES)

async function start (): Promise<void> {
  await database.authenticate()
  const relay = startRelay({
    database
    , producer
    , batchSize: config.batchSize
    , resendAfterMs: config.resendAfterMs
    , pollIntervalMs: config.pollIntervalMs
    , logger
  })
  logger.info({ pollIntervalMs: config.pollIntervalMs }, 'Outbox relay started')

  // Finishes the round in progress before closing the connections.
  stopOnSignals('Outbox relay', logger, async function stop () {
    await relay.stop()
    await close()
  }, fail)
}

const { close, fail } = createProcessExit('Outbox relay', logger
  , async function closeParts () {
    metricsServer.close()
    await producer.close()
    await database.close()
  })

start().catch(fail)
