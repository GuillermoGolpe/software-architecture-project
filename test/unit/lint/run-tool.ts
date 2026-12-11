import { spawnSync } from 'node:child_process'
import path from 'node:path'

export const ROOT = path.join(__dirname, '../../..')

// Each tool runs from its package's own script, not node_modules/.bin: on
// Windows .bin holds shell shims that cannot be spawned directly.
const TOOL_SCRIPTS = {
  eslint: 'eslint/bin/eslint.js'
  , depcruise: 'dependency-cruiser/bin/dependency-cruise.mjs'
}

type Tool = keyof typeof TOOL_SCRIPTS

// The tools exit with an error code when they find violations, so the output
// is read from stdout instead of treating the exit code as a failure.
export function runTool (tool: Tool, args: string[], cwd: string): string {
  const script = path.join(ROOT, 'node_modules', TOOL_SCRIPTS[tool])
  const result = spawnSync(process.execPath, [script, ...args]
    , { cwd, encoding: 'utf8' })
  if (result.error !== undefined) {
    throw result.error
  }
  if (result.stdout.trim() === '') {
    throw new Error(`${tool} produced no output: ${result.stderr}`)
  }
  return result.stdout
}
