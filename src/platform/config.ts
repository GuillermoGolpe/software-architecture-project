import { z } from 'zod'
import { type ExternalServicePolicy, maxCallMs } from './external-service'
import { LOG_LEVELS, type LogLevel } from './logger'

export interface Config {
  port: number
  // The base port of /metrics; each PM2 instance adds its number (ADR-0009).
  metricsPort: number
  databaseUrl: string
  databasePoolMax: number
  logLevel: LogLevel
  authServiceUrl: string
  authPublicKeyPem: string
  authIssuer: string
  authAudience: string
  cnaServiceUrl: string
  cnaCallbackUrl: string
  cnaPublicKeyPem: string
  cnaIssuer: string
  cnaAudience: string
  payments: PaymentsConfig
}

// Where the payment gateway is (ADR-0012).
export interface PaymentGatewayConfig {
  serviceUrl: string
  callbackUrl: string
}

// And how its notices are verified, which only the API needs.
export interface PaymentsConfig extends PaymentGatewayConfig {
  publicKeyPem: string
  issuer: string
  audience: string
}

const MAX_PORT = 65535

// Fails fast at startup so a missing variable never surfaces later as a
// confusing runtime error.
export function loadConfig (env: NodeJS.ProcessEnv): Config {
  return {
    port: readVariable(env, 'PORT', PORT)
    , metricsPort: readVariable(env, 'API_METRICS_PORT', PORT)
    , databaseUrl: requireVariable(env, 'DATABASE_URL')
    , databasePoolMax: readVariable(env, 'DATABASE_POOL_MAX', POSITIVE_INTEGER)
    , logLevel: readVariable(env, 'LOG_LEVEL', LOG_LEVEL)
    , authServiceUrl: requireVariable(env, 'AUTH_SERVICE_URL')
    , authPublicKeyPem: requirePemVariable(env, 'AUTH_PUBLIC_KEY')
    , authIssuer: requireVariable(env, 'AUTH_ISSUER')
    , authAudience: requireVariable(env, 'AUTH_AUDIENCE')
    , cnaServiceUrl: requireVariable(env, 'CNA_SERVICE_URL')
    , cnaCallbackUrl: requireVariable(env, 'CNA_CALLBACK_URL')
    , cnaPublicKeyPem: requirePemVariable(env, 'CNA_PUBLIC_KEY')
    , cnaIssuer: requireVariable(env, 'CNA_ISSUER')
    , cnaAudience: requireVariable(env, 'CNA_AUDIENCE')
    , payments: loadPaymentsConfig(env)
  }
}

function loadPaymentGatewayConfig (
  env: NodeJS.ProcessEnv
): PaymentGatewayConfig {
  return {
    serviceUrl: requireVariable(env, 'PAYMENTS_SERVICE_URL')
    , callbackUrl: requireVariable(env, 'PAYMENTS_CALLBACK_URL')
  }
}

function loadPaymentsConfig (env: NodeJS.ProcessEnv): PaymentsConfig {
  return {
    ...loadPaymentGatewayConfig(env)
    , publicKeyPem: requirePemVariable(env, 'PAYMENTS_PUBLIC_KEY')
    , issuer: requireVariable(env, 'PAYMENTS_ISSUER')
    , audience: requireVariable(env, 'PAYMENTS_AUDIENCE')
  }
}

// What the check of the pending purchases needs (ADR-0012). It runs in its
// own process, like the outbox relay.
export interface PurchasesCheckerConfig {
  metricsPort: number
  databaseUrl: string
  databasePoolMax: number
  logLevel: LogLevel
  payments: PaymentGatewayConfig
  intervalMs: number
  // A purchase pending for longer than this lost its notice.
  checkAfterMs: number
}

export function loadPurchasesCheckerConfig (
  env: NodeJS.ProcessEnv
): PurchasesCheckerConfig {
  return {
    metricsPort: readVariable(env, 'PURCHASES_METRICS_PORT', PORT)
    , databaseUrl: requireVariable(env, 'DATABASE_URL')
    , databasePoolMax: readVariable(env, 'DATABASE_POOL_MAX', POSITIVE_INTEGER)
    , logLevel: readVariable(env, 'LOG_LEVEL', LOG_LEVEL)
    , payments: loadPaymentGatewayConfig(env)
    , intervalMs: readVariable(env, 'PURCHASES_CHECK_INTERVAL_MS'
      , POSITIVE_INTEGER)
    , checkAfterMs: readVariable(env, 'PURCHASES_CHECK_AFTER_MS'
      , POSITIVE_INTEGER)
  }
}

// What the outbox relay needs (ADR-0005). It runs in its own process, so it
// does not ask for the variables of the API.
export interface RelayConfig {
  metricsPort: number
  databaseUrl: string
  databasePoolMax: number
  logLevel: LogLevel
  redisUrl: string
  pollIntervalMs: number
  batchSize: number
  resendAfterMs: number
  // How long an add to Redis may take before the relay gives up on it.
  queueTimeoutMs: number
  job: JobRetries
}

// How many times BullMQ tries a job and the first wait between tries, which
// doubles each time (ADR-0006).
export interface JobRetries {
  attempts: number
  backoffMs: number
}

export function loadRelayConfig (env: NodeJS.ProcessEnv): RelayConfig {
  const config = {
    metricsPort: readVariable(env, 'RELAY_METRICS_PORT', PORT)
    , databaseUrl: requireVariable(env, 'DATABASE_URL')
    , databasePoolMax: readVariable(env, 'DATABASE_POOL_MAX', POSITIVE_INTEGER)
    , logLevel: readVariable(env, 'LOG_LEVEL', LOG_LEVEL)
    , redisUrl: requireVariable(env, 'REDIS_URL')
    , pollIntervalMs: readVariable(env, 'OUTBOX_POLL_INTERVAL_MS'
      , POSITIVE_INTEGER)
    , batchSize: readVariable(env, 'OUTBOX_BATCH_SIZE', POSITIVE_INTEGER)
    , resendAfterMs: readVariable(env, 'OUTBOX_RESEND_AFTER_MS'
      , POSITIVE_INTEGER)
    , queueTimeoutMs: readVariable(env, 'QUEUE_TIMEOUT_MS', POSITIVE_INTEGER)
    , job: readJobRetries(env)
  }
  requireLongerResend(config.resendAfterMs, jobRetriesSpanMs(config.job))
  return config
}

function readJobRetries (env: NodeJS.ProcessEnv): JobRetries {
  return {
    attempts: readVariable(env, 'QUEUE_JOB_ATTEMPTS', POSITIVE_INTEGER)
    , backoffMs: readVariable(env, 'QUEUE_JOB_BACKOFF_MS', POSITIVE_INTEGER)
  }
}

// A resend while BullMQ still retries would waste the job: it is still in
// Redis, so BullMQ ignores it (ADR-0006).
function requireLongerResend (resendAfterMs: number, cycleMs: number): void {
  if (resendAfterMs <= cycleMs) {
    throw new Error('OUTBOX_RESEND_AFTER_MS must be longer than all the '
      + `retries of BullMQ, ${cycleMs} ms`)
  }
}

// Ollama evaluates the rolls; the simulator plays the AI to show its failures.
// Both sit behind the same port of evaluation (ADR-0006).
const AI_PROVIDERS = ['ollama', 'simulator'] as const

export type AiProvider = typeof AI_PROVIDERS[number]

// What the AI evaluation needs (ADR-0006). The call goes through the
// component of ADR-0003, with its times in .env.
export interface AiConfig {
  provider: AiProvider
  ollamaUrl: string
  ollamaModel: string
  simulatorUrl: string
  policy: ExternalServicePolicy
}

export function loadAiConfig (env: NodeJS.ProcessEnv): AiConfig {
  return {
    provider: readVariable(env, 'AI_PROVIDER', z.enum(AI_PROVIDERS))
    , ollamaUrl: requireVariable(env, 'OLLAMA_URL')
    , ollamaModel: requireVariable(env, 'OLLAMA_MODEL')
    , simulatorUrl: requireVariable(env, 'AI_SIMULATOR_URL')
    , policy: {
      timeoutMs: readVariable(env, 'AI_TIMEOUT_MS', POSITIVE_INTEGER)
      , retries: readVariable(env, 'AI_RETRIES', POSITIVE_INTEGER)
      , retryDelayMs: readVariable(env, 'AI_RETRY_DELAY_MS', POSITIVE_INTEGER)
      , failureThreshold: readVariable(env, 'AI_FAILURE_THRESHOLD'
        , POSITIVE_INTEGER)
      , openMs: readVariable(env, 'AI_OPEN_MS', POSITIVE_INTEGER)
    }
  }
}

// What the evaluation worker needs (ADR-0005, ADR-0006).
export interface WorkerConfig {
  metricsPort: number
  databaseUrl: string
  databasePoolMax: number
  logLevel: LogLevel
  redisUrl: string
  // How many rolls a worker evaluates at once.
  concurrency: number
  // After this many invalid answers, a roll goes to a moderator.
  maxInvalidAnswers: number
  ai: AiConfig
}

export function loadWorkerConfig (env: NodeJS.ProcessEnv): WorkerConfig {
  const ai = loadAiConfig(env)
  const job = readJobRetries(env)
  // The worker knows how long a try may wait for the AI, so it checks the
  // whole cycle of BullMQ: the waits between tries and the tries themselves.
  requireLongerResend(
    readVariable(env, 'OUTBOX_RESEND_AFTER_MS', POSITIVE_INTEGER)
    , jobRetriesSpanMs(job) + job.attempts * maxCallMs(ai.policy))
  return {
    metricsPort: readVariable(env, 'WORKER_METRICS_PORT', PORT)
    , databaseUrl: requireVariable(env, 'DATABASE_URL')
    , databasePoolMax: readVariable(env, 'DATABASE_POOL_MAX', POSITIVE_INTEGER)
    , logLevel: readVariable(env, 'LOG_LEVEL', LOG_LEVEL)
    , redisUrl: requireVariable(env, 'REDIS_URL')
    , concurrency: readVariable(env, 'EVALUATION_CONCURRENCY', POSITIVE_INTEGER)
    , maxInvalidAnswers: readVariable(env, 'AI_MAX_INVALID_ANSWERS'
      , POSITIVE_INTEGER)
    , ai
  }
}

// What the scoring worker needs (ADR-0005, ADR-0013). It does not call the
// AI, so it asks for none of its variables.
export interface ScoringWorkerConfig {
  metricsPort: number
  databaseUrl: string
  databasePoolMax: number
  logLevel: LogLevel
  redisUrl: string
  // How many evaluated rolls a worker processes at once.
  concurrency: number
}

export function loadScoringWorkerConfig (
  env: NodeJS.ProcessEnv
): ScoringWorkerConfig {
  return {
    metricsPort: readVariable(env, 'SCORING_METRICS_PORT', PORT)
    , databaseUrl: requireVariable(env, 'DATABASE_URL')
    , databasePoolMax: readVariable(env, 'DATABASE_POOL_MAX', POSITIVE_INTEGER)
    , logLevel: readVariable(env, 'LOG_LEVEL', LOG_LEVEL)
    , redisUrl: requireVariable(env, 'REDIS_URL')
    , concurrency: readVariable(env, 'SCORING_CONCURRENCY', POSITIVE_INTEGER)
  }
}

// The waits of an exponential backoff add up to backoff * (2^(n-1) - 1).
export function jobRetriesSpanMs (job: JobRetries): number {
  return job.backoffMs * (2 ** (job.attempts - 1) - 1)
}

export function requireVariable (
  env: NodeJS.ProcessEnv
  , name: string
): string {
  const value = env[name]
  if (value === undefined || value.trim() === '') {
    throw new Error(`Missing environment variable ${name}`)
  }
  return value
}

// A PEM key spans several lines, so .env holds it in base64.
export function requirePemVariable (
  env: NodeJS.ProcessEnv
  , name: string
): string {
  return Buffer.from(requireVariable(env, name), 'base64').toString('utf8')
}

// A whole number from minimum up; .env holds it as text.
export function integer (minimum: number): z.ZodCoercedNumber {
  return z.coerce.number().int().min(minimum)
}

const POSITIVE_INTEGER = integer(1)

export const PORT = integer(1).max(MAX_PORT)

export const LOG_LEVEL = z.enum(LOG_LEVELS)

// A variable read with its schema. A wrong value fails at startup and names
// the variable.
export function readVariable<Schema extends z.ZodType> (
  env: NodeJS.ProcessEnv
  , name: string
  , schema: Schema
): z.output<Schema> {
  const value = requireVariable(env, name)
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    throw new Error(`Invalid ${name}: ${value}`)
  }
  return parsed.data
}
