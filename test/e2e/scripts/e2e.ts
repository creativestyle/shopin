/**
 * `npm run e2e -- [playwright args]`, e.g. `npm run e2e -- --project desktop`
 *
 * Runs on the integrations the shop config installed (npm run setup); see stack/integration-choice.ts.
 *
 * Runs in two passes with one run id: every project but `faults` (and
 * `phone-webkit`, unless asked for), then the fault specs alone
 * (E2E_FAULT_RUN=1), so their global fault rules never reach another test and a
 * failure elsewhere does not hide them. Exits non-zero when either pass fails.
 * A filtered run skips a pass it leaves without tests, and fails when neither
 * has any. `--ui` runs a single pass with the fault specs included.
 */

import { spawnSync } from 'node:child_process'
import { resolveIntegrations } from '../stack/integration-choice'

const FAULTS_PROJECT = 'faults'

const args = process.argv.slice(2)

// `npm run e2e:demo`, on the demo config only: the whole platform project (its variant specs need switchable
// variants, so they run only here), the provider switch, and every journey project on the demo's mock data
const isDemoRun = args.includes('--demo')
if (isDemoRun && !resolveIntegrations().demo) {
  console.error(
    '[e2e] e2e:demo needs the demo config: npm run use demo && npm run setup (repo root), then npm run build here'
  )
  process.exit(1)
}
const rest = isDemoRun
  ? [
      ...args.filter((arg) => arg !== '--demo'),
      '--project=platform',
      '--project=demo',
      '--project=desktop',
      '--project=phone',
      '--project=faults',
    ]
  : args
const env: NodeJS.ProcessEnv = { ...process.env }

env.E2E_RUN_ID ??= `${new Date()
  .toISOString()
  .replace(/\D/g, '')
  .slice(0, 12)}-${Math.random().toString(36).slice(2, 6)}`

/** Splits `--project x` / `--project=x` from the other Playwright args. */
function splitProjects(args: string[]) {
  const projects: string[] = []
  const others: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--project' && args[i + 1]) {
      projects.push(args[++i])
    } else if (arg.startsWith('--project=')) {
      projects.push(arg.slice('--project='.length))
    } else {
      others.push(arg)
    }
  }
  return { projects, others }
}

const cli = require.resolve('@playwright/test/cli')
const playwright = (args: string[], extraEnv: NodeJS.ProcessEnv = {}) =>
  spawnSync(process.execPath, [cli, 'test', ...args], {
    stdio: 'inherit',
    env: { ...env, ...extraEnv },
  }).status ?? 1

if (rest.includes('--ui')) {
  process.exit(playwright(rest, { E2E_FAULT_RUN: '1' }))
}

const { projects, others } = splitProjects(rest)
const mainProjects = projects.filter((name) => name !== FAULTS_PROJECT)
const runsMain = projects.length === 0 || mainProjects.length > 0
const runsFaults = projects.length === 0 || projects.includes(FAULTS_PROJECT)

// One token each: `--project` takes several values, so `--project x file` would read file as a project
const projectArgs = (names: string[]) =>
  names.map((name) => `--project=${name}`)

// Flags whose next argument is their value, not a file filter
const FLAGS_WITH_VALUE = new Set([
  '-c',
  '--config',
  '-g',
  '--grep',
  '--grep-invert',
  '-j',
  '--workers',
  '--reporter',
  '--retries',
  '--repeat-each',
  '--max-failures',
  '--timeout',
  '--output',
  '--shard',
  '--trace',
  '--tsconfig',
])
const FILTER_FLAGS = [
  '-g',
  '--grep',
  '--grep-invert',
  '--last-failed',
  '--only-changed',
]

/** A file, line or grep filter, which may leave a pass, or both, without tests. */
function isFiltered(args: string[]) {
  return args.some((arg, i) => {
    const flag = arg.split('=')[0]
    if (FILTER_FLAGS.includes(flag)) {
      return true
    }
    const isValue = i > 0 && FLAGS_WITH_VALUE.has(args[i - 1])
    return !arg.startsWith('-') && !isValue
  })
}

/** How many tests a pass would run; listing starts no stack. */
function countTests(args: string[], extraEnv: NodeJS.ProcessEnv = {}) {
  const list = spawnSync(
    process.execPath,
    [cli, 'test', '--list', ...args, '--pass-with-no-tests', '--reporter=list'],
    { encoding: 'utf8', env: { ...env, ...extraEnv } }
  )
  if (list.status !== 0) {
    // A bad argument: show Playwright's own error, not "no tests"
    process.stderr.write(list.stdout + list.stderr)
    process.exit(list.status ?? 1)
  }
  return Number(/Total: (\d+) tests?/.exec(list.stdout)?.[1] ?? 0)
}

const mainArgs = [...projectArgs(mainProjects), ...others]
const faultArgs = [...projectArgs([FAULTS_PROJECT]), ...others]
const FAULT_ENV = { E2E_FAULT_RUN: '1' }

// A plain run runs both passes, strict about finding tests; a filtered one skips a pass it leaves empty
let runMainPass = runsMain
let runFaultPass = runsFaults
if (isFiltered(others)) {
  runMainPass &&= countTests(mainArgs) > 0
  runFaultPass &&= countTests(faultArgs, FAULT_ENV) > 0
  if (!runMainPass && !runFaultPass) {
    console.error('[e2e] No tests match the filter.')
    process.exit(1)
  }
}

let status = 0
if (runMainPass) {
  status = playwright(mainArgs)
}
if (runFaultPass) {
  const faultStatus = playwright(faultArgs, FAULT_ENV)
  status ||= faultStatus
}
process.exit(status)
