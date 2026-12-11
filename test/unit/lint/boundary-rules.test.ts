import path from 'node:path'
import { ROOT, runTool } from './run-tool'

interface Violation {
  from: string
  rule: { name: string }
}

interface CruiseResult {
  summary: { violations: Violation[] }
}

const FIXTURE = path.join(ROOT, 'test/fixtures/boundaries')

const CASES: Array<[string, string]> = [
  ['module-public-interface', 'src/modules/scoring/application/score.ts']
  , ['no-circular', 'src/modules/rules/index.ts']
  , ['platform-independent', 'src/platform/config.ts']
  , ['orm-in-adapters', 'src/modules/rules/domain/rule.ts']
  , ['queue-in-platform', 'src/modules/rules/domain/uses-queue.ts']
  , ['queue-in-platform', 'src/modules/rules/domain/uses-redis.ts']
  , ['metrics-in-platform', 'src/modules/rules/domain/uses-metrics.ts']
  , ['src-not-test','src/modules/battles/domain/uses-test.ts']
  , ['simulators-independent', 'src/simulators/auth/uses-module.ts']
  , ['backend-not-simulators', 'src/modules/battles/domain/uses-simulator.ts']
]

function cruiseFixture (): Violation[] {
  const config = path.join(ROOT, '.dependency-cruiser.cjs')
  const output = runTool('depcruise'
    , ['--config', config, '--output-type', 'json', 'src', 'test'], FIXTURE)
  const result = JSON.parse(output) as CruiseResult
  return result.summary.violations
}

describe('module boundary rules', function describeBoundaryRules () {
  const violations = cruiseFixture()

  it.each(CASES)('%s rejects %s', function rejects (rule, from) {
    const found = violations.some(function matches (violation) {
      return violation.rule.name === rule && violation.from === from
    })
    expect(found).toBe(true)
  })

  it('accepts importing another module through its index.ts'
    , function acceptsPublicInterface () {
      const fromRankings = violations.some(function matches (violation) {
        return violation.from === 'src/modules/rankings/index.ts'
      })
      expect(fromRankings).toBe(false)
    })
})
