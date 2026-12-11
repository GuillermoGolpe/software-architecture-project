import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const ROOT = path.join(__dirname, '..', '..', '..')
const DASHBOARD = path.join(ROOT, 'monitoring', 'grafana', 'dashboards'
  , 'auramax.json')

// Metrics that prom-client measures by itself or that k6 sends: the code
// does not define them.
const EXTERNAL = /^(auramax_(process|nodejs)_|k6_)/
// The series Prometheus derives from a histogram.
const HISTOGRAM_SUFFIX = /_(bucket|sum|count)$/

interface Panel {
  targets?: Array<{ expr: string }>
  // A folded row keeps its panels inside it.
  panels?: Panel[]
}

interface Dashboard {
  panels: Panel[]
  annotations: { list: Array<{ expr?: string }> }
}

function sourceFiles (folder: string): string[] {
  return readdirSync(folder).flatMap(function walk (name) {
    const file = path.join(folder, name)
    return statSync(file).isDirectory() ? sourceFiles(file) : [file]
  })
}

function definedMetrics (): Set<string> {
  const names = sourceFiles(path.join(ROOT, 'src')).flatMap(function read (
    file
  ) {
    const text = readFileSync(file, 'utf8')
    // A metric definition: its name followed by its help.
    return [...text.matchAll(/name: '([a-z_]+)'\s*,?\s*help:/g)]
      .map(([, name]) => `auramax_${name}`)
  })
  return new Set(names)
}

function dashboardMetrics (): string[] {
  const dashboard = JSON.parse(readFileSync(DASHBOARD, 'utf8')) as Dashboard
  const panels = dashboard.panels.flatMap((panel) => [panel
    , ...panel.panels ?? []])
  const exprs = [
    ...panels.flatMap(({ targets }) => targets ?? []).map(({ expr }) => expr)
    , ...dashboard.annotations.list.flatMap(({ expr }) => expr ?? [])
  ]
  const names = exprs.flatMap((expr) => expr.match(/[a-z0-9_]+_[a-z_]+/g) ?? [])
    .filter((name) => name.startsWith('auramax_') || name.startsWith('k6_'))
    .map((name) => name.replace(HISTOGRAM_SUFFIX, ''))
  return [...new Set(names)]
}

// The dashboard and the code name the metrics apart; this keeps them in
// step (ADR-0009, R8).
describe('the Grafana dashboard', function describeDashboard () {
  it('only uses metrics the code defines', function usesDefined () {
    const defined = definedMetrics()
    const missing = dashboardMetrics()
      .filter((name) => !EXTERNAL.test(name) && !defined.has(name))

    expect(missing).toEqual([])
  })
})
