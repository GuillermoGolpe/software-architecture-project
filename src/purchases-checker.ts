import { setTimeout as wait } from 'node:timers/promises'
import { createPendingPurchasesCheck } from './modules/skills/index'
import { loadPurchasesCheckerConfig } from './platform/config'
import { createDatabase } from './platform/database/connection'
import { createExternalCallMeasures } from './platform/external-service'
import { createLogger } from './platform/logger'
import { startProcessMetrics } from './platform/metrics/server'
import { createProcessExit, stopOnSignals } from './platform/shutdown'

// The check of the pending purchases, its own process under PM2 (ADR-0012).
// If it stops, purchases still start and notices still arrive; only the
// ones whose notice was lost wait for it.
const config = loadPurchasesCheckerConfig(process.env)
const logger = createLogger(config.logLevel)
const database = createDatabase(config.databaseUrl, config.databasePoolMax)
// The metrics of this process (ADR-0009): the calls to the gateway that
// check the pending purchases count in the errors by external service (R7).
const { metrics, metricsServer } = startProcessMetrics(config.metricsPort
  , logger)

async function start (): Promise<void> {
  await database.authenticate()
  const checkPending = createPendingPurchasesCheck({
    database
    , logger
    , payments: config.payments
    , externalCalls: createExternalCallMeasures(metrics)
  })
  const stopping = new AbortController()

  async function run (): Promise<void> {
    while (!stopping.signal.aborted) {
      try {
        await checkPending(new Date(Date.now() - config.checkAfterMs))
      } catch (error) {
        logger.error({ error }, 'Purchases check failed')
      }
      await wait(config.intervalMs, null, { signal: stopping.signal })
        .catch(function stopWaiting () {
          // The wait ends early when the process stops.
        })
    }
  }

  const running = run()
  // Finishes the round in progress before closing the database.
  stopOnSignals('Purchases checker', logger, async function stop () {
    stopping.abort()
    await running
    await close()
  }, fail)
  logger.info({ intervalMs: config.intervalMs
    , checkAfterMs: config.checkAfterMs }, 'Purchases checker started')
}

const { close, fail } = createProcessExit('Purchases checker', logger
  , async function closeParts () {
    metricsServer.close()
    await database.close()
  })

start().catch(fail)
