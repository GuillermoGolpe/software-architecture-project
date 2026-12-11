import type { Server } from 'node:http'
import { loadConfig } from './platform/config'
import { createDatabase } from './platform/database/connection'
import { createApp } from './platform/http/app'
import { createExternalCallMeasures } from './platform/external-service'
import { createLogger } from './platform/logger'
import { createPrometheusMetrics } from './platform/metrics/prometheus'
import { metricsPort, startMetricsServer } from './platform/metrics/server'
import { createProcessExit, stopOnSignals } from './platform/shutdown'
import {
  createAuraRollsModule
  , createRollsReading
  , createSecondChancesReading
} from './modules/aura-rolls/index'
import { createBattlesModule } from './modules/battles/index'
import {
  createDisputesClosing
  , createDisputesModule
  , createDisputesReading
} from './modules/disputes/index'
import {
  createEvaluationModule
  , createEvaluationsReading
} from './modules/evaluation/index'
import { createFarmersModule } from './modules/farmers/index'
import {
  createRulesModule
  , createRulesReading
} from './modules/rules/index'
import {
  createEventCorrections
  , createScoringModule
} from './modules/scoring/index'
import {
  createRollSkills
  , createSkillsModule
} from './modules/skills/index'
import { createUsersModule } from './modules/users/index'

const config = loadConfig(process.env)
const logger = createLogger(config.logLevel)
const database = createDatabase(config.databaseUrl, config.databasePoolMax)
// The metrics of this process, which /metrics exposes (ADR-0009).
const metrics = createPrometheusMetrics({ processMetrics: true, logger })
const externalCalls = createExternalCallMeasures(metrics)
const METRICS_HOST = '127.0.0.1'

// Without Postgres nothing works, so the process does not start and PM2
// retries it (ADR-0002).
async function start (): Promise<void> {
  await database.authenticate()
  const users = await createUsersModule({
    database
    , logger
    , authServiceUrl: config.authServiceUrl
    , authPublicKeyPem: config.authPublicKeyPem
    , authIssuer: config.authIssuer
    , authAudience: config.authAudience
    , externalCalls
  })
  // Before farmers and battles, which read its scores (ADR-0014).
  const scoring = createScoringModule({ database, access: users.access })
  const farmers = await createFarmersModule({
    database
    , logger
    , access: users.access
    , setFarmerRole: users.setFarmerRole
    , cnaServiceUrl: config.cnaServiceUrl
    , cnaCallbackUrl: config.cnaCallbackUrl
    , cnaPublicKeyPem: config.cnaPublicKeyPem
    , cnaIssuer: config.cnaIssuer
    , cnaAudience: config.cnaAudience
    , externalCalls
    , scoring: scoring.reads
    , history: {
      findRolls: createRollsReading(database)
      , findEvaluations: createEvaluationsReading(database)
      , findRules: createRulesReading(database)
      , findDisputes: createDisputesReading(database)
      , findSecondChances: createSecondChancesReading(database)
    }
  })
  const battles = createBattlesModule({
    database
    , access: users.access
    , lockEnabledFarmers: farmers.lockEnabledFarmers
    , scoring: scoring.reads
  })
  const rollSkills = createRollSkills(database)
  const corrections = createEventCorrections(database, rollSkills.giveBack)
  const auraRolls = createAuraRollsModule({
    database
    , access: users.access
    , battles: battles.participation
    , skills: rollSkills
    , events: {
      findOfRoll: corrections.findOfRoll
      , invalidate: corrections.invalidate
      , compensate: corrections.compensate
    }
    , closeDisputes: createDisputesClosing(database)
    , metrics
    , logger
  })
  const evaluation = createEvaluationModule({
    database
    , access: users.access
    , logger
    , battles: battles.participation
    , releaseSkill: rollSkills.release
    , metrics
  })
  const rules = createRulesModule({ database, access: users.access })
  const skills = await createSkillsModule({
    database
    , access: users.access
    , logger
    , payments: config.payments
    , externalCalls
  })
  const disputes = createDisputesModule({
    database
    , access: users.access
    , logger
    , lockEvent: corrections.lock
    , compensate: corrections.compensate
    , battlesOf: battles.participation.battlesOf
  })
  const app = createApp({
    logger
    , metrics
    , checkReady: async function checkDatabase () {
      await database.query('SELECT 1')
    }
    , routers: [users.router, farmers.router, battles.router
      , auraRolls.router, evaluation.router, rules.router, skills.router
      , scoring.router, disputes.router]
  })
  const metricsServer = startMetricsServer({
    metrics
    , port: metricsPort(config.metricsPort, process.env)
    , host: METRICS_HOST
    , logger
  })
  const server = app.listen(config.port, function onListen (error?: Error) {
    if (error) {
      fail(error)
      return
    }
    logger.info({ port: config.port }, 'Server listening')
  })

  // Finishes the requests in progress before closing the database.
  stopOnSignals('API', logger, async function stop () {
    metricsServer.close()
    await closeServer(server)
    await close()
  }, fail)
}

function closeServer (server: Server): Promise<void> {
  return new Promise(function waitForClose (resolve, reject) {
    server.close(function onClose (error) {
      if (error) {
        reject(error)
        return
      }
      resolve()
    })
  })
}

const { close, fail } = createProcessExit('API', logger
  , async function closeParts () {
    await database.close()
  })

start().catch(fail)
