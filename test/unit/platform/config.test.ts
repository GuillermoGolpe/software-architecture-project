import {
  jobRetriesSpanMs
  , loadAiConfig
  , loadConfig
  , loadPurchasesCheckerConfig
  , loadScoringWorkerConfig
  , loadRelayConfig
  , loadWorkerConfig
} from '../../../src/platform/config'

const VALID_ENV = {
  PORT: '3000'
  , API_METRICS_PORT: '9101'
  , DATABASE_URL: 'postgres://user:secret@localhost:5432/auramax'
  , DATABASE_POOL_MAX: '10'
  , LOG_LEVEL: 'info'
  , AUTH_SERVICE_URL: 'http://localhost:3001'
  , AUTH_PUBLIC_KEY: Buffer.from('public-pem').toString('base64')
  , AUTH_ISSUER: 'issuer'
  , AUTH_AUDIENCE: 'audience'
  , CNA_SERVICE_URL: 'http://localhost:3002'
  , CNA_CALLBACK_URL: 'http://localhost:3000/cna/notifications'
  , CNA_PUBLIC_KEY: Buffer.from('cna-public-pem').toString('base64')
  , CNA_ISSUER: 'cna-issuer'
  , CNA_AUDIENCE: 'cna-audience'
  , PAYMENTS_SERVICE_URL: 'http://localhost:3004'
  , PAYMENTS_CALLBACK_URL: 'http://localhost:3000/payments/notifications'
  , PAYMENTS_PUBLIC_KEY: Buffer.from('payments-public-pem').toString('base64')
  , PAYMENTS_ISSUER: 'payments-issuer'
  , PAYMENTS_AUDIENCE: 'payments-audience'
}

const REQUIRED = Object.keys(VALID_ENV)

const PAYMENTS = {
  serviceUrl: VALID_ENV.PAYMENTS_SERVICE_URL
  , callbackUrl: VALID_ENV.PAYMENTS_CALLBACK_URL
  , publicKeyPem: 'payments-public-pem'
  , issuer: 'payments-issuer'
  , audience: 'payments-audience'
}

describe('loadConfig', function describeLoadConfig () {
  it('reads every variable', function readsValues () {
    expect(loadConfig(VALID_ENV)).toEqual({
      port: 3000
      , metricsPort: 9101
      , databaseUrl: VALID_ENV.DATABASE_URL
      , databasePoolMax: 10
      , logLevel: 'info'
      , authServiceUrl: VALID_ENV.AUTH_SERVICE_URL
      , authPublicKeyPem: 'public-pem'
      , authIssuer: 'issuer'
      , authAudience: 'audience'
      , cnaServiceUrl: VALID_ENV.CNA_SERVICE_URL
      , cnaCallbackUrl: VALID_ENV.CNA_CALLBACK_URL
      , cnaPublicKeyPem: 'cna-public-pem'
      , cnaIssuer: 'cna-issuer'
      , cnaAudience: 'cna-audience'
      , payments: PAYMENTS
    })
  })

  it.each(REQUIRED)(
    'fails when %s is missing'
    , function failsWhenMissing (name) {
      const env: Record<string, string> = { ...VALID_ENV }
      delete env[name]
      expect(function load () {
        return loadConfig(env)
      }).toThrow(`Missing environment variable ${name}`)
    }
  )

  it.each(REQUIRED)(
    'fails when %s is empty'
    , function failsWhenEmpty (name) {
      const env = { ...VALID_ENV, [name]: '' }
      expect(function load () {
        return loadConfig(env)
      }).toThrow(`Missing environment variable ${name}`)
    }
  )

  it.each(['abc', '0', '70000', '3000.5'])(
    'fails when PORT is %s'
    , function failsOnInvalidPort (port) {
      const env = { ...VALID_ENV, PORT: port }
      expect(function load () {
        return loadConfig(env)
      }).toThrow(`Invalid PORT: ${port}`)
    }
  )

  it.each(['abc', '0', '-1', '2.5'])(
    'fails when DATABASE_POOL_MAX is %s'
    , function failsOnInvalidPoolMax (poolMax) {
      const env = { ...VALID_ENV, DATABASE_POOL_MAX: poolMax }
      expect(function load () {
        return loadConfig(env)
      }).toThrow(`Invalid DATABASE_POOL_MAX: ${poolMax}`)
    }
  )

  it.each(['verbose', 'INFO'])(
    'fails when LOG_LEVEL is %s'
    , function failsOnInvalidLogLevel (logLevel) {
      const env = { ...VALID_ENV, LOG_LEVEL: logLevel }
      expect(function load () {
        return loadConfig(env)
      }).toThrow(`Invalid LOG_LEVEL: ${logLevel}`)
    }
  )
})

const VALID_RELAY_ENV = {
  RELAY_METRICS_PORT: '9301'
  , DATABASE_URL: 'postgres://user:secret@localhost:5432/auramax'
  , DATABASE_POOL_MAX: '5'
  , LOG_LEVEL: 'info'
  , REDIS_URL: 'redis://localhost:6379'
  , OUTBOX_POLL_INTERVAL_MS: '1000'
  , OUTBOX_BATCH_SIZE: '100'
  , OUTBOX_RESEND_AFTER_MS: '600000'
  , QUEUE_TIMEOUT_MS: '5000'
  , QUEUE_JOB_ATTEMPTS: '5'
  , QUEUE_JOB_BACKOFF_MS: '2000'
}

describe('loadRelayConfig', function describeLoadRelayConfig () {
  it('reads every variable', function readsVariables () {
    expect(loadRelayConfig(VALID_RELAY_ENV)).toEqual({
      metricsPort: 9301
      , databaseUrl: VALID_RELAY_ENV.DATABASE_URL
      , databasePoolMax: 5
      , logLevel: 'info'
      , redisUrl: VALID_RELAY_ENV.REDIS_URL
      , pollIntervalMs: 1000
      , batchSize: 100
      , resendAfterMs: 600000
      , queueTimeoutMs: 5000
      , job: { attempts: 5, backoffMs: 2000 }
    })
  })

  it.each(['OUTBOX_BATCH_SIZE', 'QUEUE_JOB_ATTEMPTS', 'QUEUE_TIMEOUT_MS'])(
    'fails with an invalid %s'
    , function failsWithInvalid (name) {
      expect(function load () {
        return loadRelayConfig({ ...VALID_RELAY_ENV, [name]: '0' })
      }).toThrow(`Invalid ${name}: 0`)
    }
  )

  it('fails without REDIS_URL', function failsWithoutRedis () {
    expect(function load () {
      return loadRelayConfig({ ...VALID_RELAY_ENV, REDIS_URL: '' })
    }).toThrow('Missing environment variable REDIS_URL')
  })

  it('fails when a resend could come while BullMQ still retries'
    , function failsOnShortResend () {
      // 2000 + 4000 + 8000 + 16000 ms of waits between five attempts.
      expect(function load () {
        return loadRelayConfig(
          { ...VALID_RELAY_ENV, OUTBOX_RESEND_AFTER_MS: '30000' })
      }).toThrow('longer than all the retries of BullMQ, 30000 ms')
    })
})

describe('jobRetriesSpanMs', function describeJobRetriesSpan () {
  it.each([
    [1, 0]
    , [2, 2000]
    , [5, 30000]
  ])('adds the waits of %i attempts', function addsWaits (attempts, span) {
    expect(jobRetriesSpanMs({ attempts, backoffMs: 2000 })).toBe(span)
  })
})

const VALID_AI_ENV = {
  AI_PROVIDER: 'ollama'
  , OLLAMA_URL: 'http://localhost:11434'
  , OLLAMA_MODEL: 'qwen2.5:7b'
  , AI_SIMULATOR_URL: 'http://localhost:3002'
  , AI_TIMEOUT_MS: '60000'
  , AI_RETRIES: '1'
  , AI_RETRY_DELAY_MS: '500'
  , AI_FAILURE_THRESHOLD: '3'
  , AI_OPEN_MS: '30000'
}

describe('loadAiConfig', function describeLoadAiConfig () {
  it('reads every variable', function readsVariables () {
    expect(loadAiConfig(VALID_AI_ENV)).toEqual({
      provider: 'ollama'
      , ollamaUrl: VALID_AI_ENV.OLLAMA_URL
      , ollamaModel: 'qwen2.5:7b'
      , simulatorUrl: VALID_AI_ENV.AI_SIMULATOR_URL
      , policy: {
        timeoutMs: 60000
        , retries: 1
        , retryDelayMs: 500
        , failureThreshold: 3
        , openMs: 30000
      }
    })
  })

  it('accepts the simulator as provider', function acceptsSimulator () {
    expect(loadAiConfig({ ...VALID_AI_ENV, AI_PROVIDER: 'simulator' }))
      .toMatchObject({ provider: 'simulator' })
  })

  it('fails with an unknown provider', function failsWithProvider () {
    expect(function load () {
      return loadAiConfig({ ...VALID_AI_ENV, AI_PROVIDER: 'openai' })
    }).toThrow('Invalid AI_PROVIDER: openai')
  })

  it('fails with an invalid time', function failsWithTime () {
    expect(function load () {
      return loadAiConfig({ ...VALID_AI_ENV, AI_TIMEOUT_MS: '0' })
    }).toThrow('Invalid AI_TIMEOUT_MS: 0')
  })
})

const VALID_WORKER_ENV = {
  ...VALID_AI_ENV
  , DATABASE_URL: VALID_RELAY_ENV.DATABASE_URL
  , DATABASE_POOL_MAX: '5'
  , LOG_LEVEL: 'info'
  , REDIS_URL: VALID_RELAY_ENV.REDIS_URL
  , OUTBOX_RESEND_AFTER_MS: '900000'
  , QUEUE_JOB_ATTEMPTS: '5'
  , QUEUE_JOB_BACKOFF_MS: '2000'
  , EVALUATION_CONCURRENCY: '1'
  , AI_MAX_INVALID_ANSWERS: '2'
  , WORKER_METRICS_PORT: '9201'
}

describe('loadWorkerConfig', function describeLoadWorkerConfig () {
  it('reads every variable', function readsVariables () {
    expect(loadWorkerConfig(VALID_WORKER_ENV)).toEqual({
      metricsPort: 9201
      , databaseUrl: VALID_RELAY_ENV.DATABASE_URL
      , databasePoolMax: 5
      , logLevel: 'info'
      , redisUrl: VALID_RELAY_ENV.REDIS_URL
      , concurrency: 1
      , maxInvalidAnswers: 2
      , ai: loadAiConfig(VALID_AI_ENV)
    })
  })

  it.each(['EVALUATION_CONCURRENCY', 'AI_MAX_INVALID_ANSWERS'])(
    'fails with an invalid %s'
    , function failsWithInvalid (name) {
      expect(function load () {
        return loadWorkerConfig({ ...VALID_WORKER_ENV, [name]: '0' })
      }).toThrow(`Invalid ${name}: 0`)
    }
  )

  it('fails when a resend could come while a try still waits for the AI'
    , function failsOnShortResend () {
      // 30000 ms of waits plus five tries of 120500 ms each. The relay alone
      // would accept it.
      expect(function load () {
        return loadWorkerConfig(
          { ...VALID_WORKER_ENV, OUTBOX_RESEND_AFTER_MS: '600000' })
      }).toThrow('longer than all the retries of BullMQ, 632500 ms')
    })
})

describe('loadPurchasesCheckerConfig', function describeChecker () {
  const CHECKER_ENV = {
    ...VALID_ENV
    , PURCHASES_CHECK_INTERVAL_MS: '300000'
    , PURCHASES_CHECK_AFTER_MS: '900000'
    , PURCHASES_METRICS_PORT: '9501'
  }

  it('reads the times of the check and the gateway', function reads () {
    expect(loadPurchasesCheckerConfig(CHECKER_ENV)).toEqual({
      metricsPort: 9501
      , databaseUrl: VALID_ENV.DATABASE_URL
      , databasePoolMax: 10
      , logLevel: 'info'
      , payments: { serviceUrl: PAYMENTS.serviceUrl
        , callbackUrl: PAYMENTS.callbackUrl }
      , intervalMs: 300000
      , checkAfterMs: 900000
    })
  })

  it('fails without the time after which a purchase is checked'
    , function failsWithoutTime () {
      const env: Record<string, string> = { ...CHECKER_ENV }
      delete env.PURCHASES_CHECK_AFTER_MS
      expect(() => loadPurchasesCheckerConfig(env))
        .toThrow('PURCHASES_CHECK_AFTER_MS')
    })
})

describe('loadScoringWorkerConfig', function describeScoringWorker () {
  const SCORING_ENV = {
    DATABASE_URL: VALID_ENV.DATABASE_URL
    , DATABASE_POOL_MAX: '10'
    , LOG_LEVEL: 'info'
    , REDIS_URL: 'redis://localhost:6379'
    , SCORING_CONCURRENCY: '4'
    , SCORING_METRICS_PORT: '9401'
  }

  it('reads only what the scoring worker needs', function reads () {
    expect(loadScoringWorkerConfig(SCORING_ENV)).toEqual({
      metricsPort: 9401
      , databaseUrl: VALID_ENV.DATABASE_URL
      , databasePoolMax: 10
      , logLevel: 'info'
      , redisUrl: 'redis://localhost:6379'
      , concurrency: 4
    })
  })

  it.each(Object.keys(SCORING_ENV))('fails when %s is missing'
    , function failsWhenMissing (name) {
      const env: Record<string, string> = { ...SCORING_ENV }
      delete env[name]
      expect(() => loadScoringWorkerConfig(env)).toThrow(name)
    })
})
