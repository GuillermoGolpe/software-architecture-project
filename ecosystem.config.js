// Processes of the backend under PM2 (ADR-0005). Each one has its own entry
// point and its own Postgres pool (DATABASE_POOL_MAX in .env).
// Build first: PM2 runs the compiled code in dist/.
module.exports = {
  apps: [
    {
      name: 'api'
      , script: 'dist/index.js'
      , node_args: '--env-file=.env'
      // Cluster mode shares the HTTP port among instances, so raising
      // instances scales the API without touching the code.
      , exec_mode: 'cluster'
      , instances: 1
    }
    , {
      name: 'outbox-relay'
      , script: 'dist/outbox-relay.js'
      , node_args: '--env-file=.env'
    }
    , {
      // Asks the payment gateway about the purchases whose notice was lost
      // (ADR-0012). One instance: two would ask twice.
      name: 'purchases-checker'
      , script: 'dist/purchases-checker.js'
      , node_args: '--env-file=.env'
    }
    , {
      // Turns the evaluated rolls into Aura Events and scores (ADR-0013),
      // apart from the AI: if the evaluation worker is down, it goes on.
      name: 'scoring-worker'
      , script: 'dist/scoring-worker.js'
      , node_args: '--env-file=.env'
    }
    , {
      // Raising instances adds workers, which share the queue (ADR-0005).
      name: 'evaluation-worker'
      , script: 'dist/evaluation-worker.js'
      , node_args: '--env-file=.env'
      , exec_mode: 'fork'
      , instances: 1
      // On stop, the worker waits for the rolls in progress, and a call to
      // the AI may take AI_TIMEOUT_MS twice. Past this, PM2 kills it and
      // BullMQ gives the roll to another worker.
      , kill_timeout: 130000
      // The demo switches the AI of the worker with npm run pm2:ai-simulator
      // and pm2:ai-ollama (feature stage-4-register-roll, D8). A variable of
      // the process wins over the same one in .env, so after either one the
      // AI_PROVIDER of .env is ignored until npm run pm2:stop.
      , env_simulator: { AI_PROVIDER: 'simulator' }
      , env_ollama: { AI_PROVIDER: 'ollama' }
    }
  ]
}
