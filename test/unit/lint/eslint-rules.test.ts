import path from 'node:path'
import { ROOT, runTool } from './run-tool'

interface LintMessage {
  ruleId: string | null
}

interface LintResult {
  filePath: string
  messages: LintMessage[]
}

const FIXTURES = path.join(ROOT, 'test/fixtures/lint')

const CASES: Array<[string, string]> = [
  ['semicolon.ts', '@stylistic/semi']
  , ['double-quotes.ts', '@stylistic/quotes']
  , ['comma-last.ts', '@stylistic/comma-style']
  , ['long-line.ts', '@stylistic/max-len']
  , ['snake-case-variable.ts', '@typescript-eslint/naming-convention']
  , ['BadFileName.ts', 'check-file/filename-naming-convention']
  , ['anonymous-function.ts', 'func-names']
  , ['undefined-assignment.ts', 'no-restricted-syntax']
  , ['throw-literal.ts', '@typescript-eslint/only-throw-error']
  , ['explicit-any.ts', '@typescript-eslint/no-explicit-any']
  , ['floating-promise.ts', '@typescript-eslint/no-floating-promises']
  , ['orm-sync.ts', 'no-restricted-properties']
  , ['four-space-indent.ts', '@stylistic/indent']
  , ['brace-next-line.ts', '@stylistic/brace-style']
  , ['trailing-comma.ts', '@stylistic/comma-dangle']
  , ['undefined-init.ts', 'no-undef-init']
  , ['unused-variable.ts', '@typescript-eslint/no-unused-vars']
  , ['BadFolder/value.ts', 'check-file/folder-naming-convention']
]

// A line starting with ( or [ keeps its semicolon (npm coding style).
const VALID_FIXTURE = 'leading-semicolon.ts'

function getFile ([file]: [string, string]): string {
  return file
}

function lintFixtures (): Map<string, string[]> {
  const fixtures = [...CASES.map(getFile), VALID_FIXTURE]
  const files = fixtures.map(function toPath (file) {
    return path.join(FIXTURES, file)
  })
  const output = runTool('eslint'
    , ['--no-ignore', '--format', 'json', ...files], ROOT)
  const results = JSON.parse(output) as LintResult[]
  return new Map(results.map(function toEntry (result) {
    const ruleIds = result.messages.map(function toRuleId (message) {
      return message.ruleId ?? ''
    })
    // CASES name files with /, and Windows paths use \.
    const file = path.relative(FIXTURES, result.filePath)
      .split(path.sep).join('/')
    return [file, ruleIds]
  }))
}

describe('eslint rules', function describeEslintRules () {
  const ruleIdsByFile = lintFixtures()

  it.each(CASES)('%s is rejected by %s', function rejects (file, rule) {
    expect(ruleIdsByFile.get(file)).toContain(rule)
  })

  it('accepts a semicolon at the start of a line', function accepts () {
    expect(ruleIdsByFile.get(VALID_FIXTURE)).toEqual([])
  })
})
