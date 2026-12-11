// Module boundaries from ADR-0001 and ADR-0002. Each rule has an example in
// test/fixtures/boundaries/ and a test that proves it fires.
module.exports = {
  forbidden: [
    {
      name: 'no-circular'
      , severity: 'error'
      , comment: 'ADR-0001: modules must not depend on each other in a cycle.'
      , from: {}
      , to: { circular: true }
    }
    , {
      name: 'module-public-interface'
      , severity: 'error'
      , comment: 'ADR-0001 rule 1: import another module only through its '
        + 'index.ts.'
      , from: { path: '^src/modules/([^/]+)/' }
      , to: {
        path: '^src/modules/[^/]+/'
        , pathNot: ['^src/modules/$1/', '^src/modules/[^/]+/index\\.ts$']
      }
    }
    , {
      name: 'platform-independent'
      , severity: 'error'
      , comment: 'ADR-0001 rule 2: platform/ does not depend on any module.'
      , from: { path: '^src/platform/' }
      , to: { path: '^src/modules/' }
    }
    , {
      name: 'src-not-test'
      , severity: 'error'
      , comment: 'Production code never imports test code.'
      , from: { path: '^src/' }
      , to: { path: '^test/' }
    }
    , {
      name: 'orm-in-adapters'
      , severity: 'error'
      , comment: 'ADR-0002 rule 4: the ORM and its driver live only in '
        + 'adapters/persistence/ and platform/.'
      , from: {
        path: '^src/'
        , pathNot: ['^src/platform/', '^src/modules/[^/]+/adapters/persistence/']
      }
      // Matches the installed package wherever node_modules is, and the bare
      // name when it is not installed.
      , to: { path: '(^|/)node_modules/(sequelize|pg)/|^(sequelize|pg)$' }
    }
    , {
      name: 'queue-in-platform'
      , severity: 'error'
      , comment: 'ADR-0005: modules publish and consume notices through '
        + 'platform/queue/, so only it imports BullMQ and its Redis client.'
      // Tests may read the queue to check what the relay sent.
      , from: { path: '^src/', pathNot: '^src/platform/queue/' }
      , to: { path: '(^|/)node_modules/(bullmq|ioredis)/|^(bullmq|ioredis)$' }
    }
    , {
      name: 'metrics-in-platform'
      , severity: 'error'
      , comment: 'ADR-0009: modules and processes measure through '
        + 'platform/metrics/, so only it imports prom-client.'
      , from: { path: '^src/', pathNot: '^src/platform/metrics/' }
      , to: { path: '(^|/)node_modules/prom-client/|^prom-client$' }
    }
    , {
      name: 'simulators-independent'
      , severity: 'error'
      , comment: 'ADR-0003: a simulator plays an external service, so it '
        + 'never imports a module. It may reuse platform/.'
      , from: { path: '^src/simulators/' }
      , to: { path: '^src/modules/' }
    }
    , {
      name: 'backend-not-simulators'
      , severity: 'error'
      , comment: 'ADR-0003: the backend talks to a simulator only over HTTP.'
      , from: { path: '^src/', pathNot: '^src/simulators/' }
      , to: { path: '^src/simulators/' }
    }
  ]
  , options: {
    doNotFollow: { path: 'node_modules' }
    , exclude: { path: '^test/fixtures/' }
    , tsPreCompilationDeps: true
  }
}
