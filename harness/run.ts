// Builds a feature in one service with an agent, then checks the work outside the agent:
//   1. read the prompt and attached context
//   2. the build agent works, with its own hooks for quick feedback
//   3. the harness runs the checks and sends failures back, up to --fix-attempts times
//   4. role agents report on the changes, and their reports go back to the build agent
//   5. checks again, then stop. Changes stay uncommitted for a person to review
// See harness/README.md.

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { runAgent, type AgentMode } from './agent.ts'
import { runChecks, type CheckResult } from './checks.ts'
import { brief as readBrief } from './context.ts'
import { buildPrompt, fixChecksPrompt, guardNote, roleFeedbackPrompt, rolePrompt, type RoleReport } from './feedback.ts'
import { excludeLocally, hasTrackedChanges, shortStatus, switchToBranch } from './git.ts'
import { enforceGuards, takeSnapshot, type Snapshot } from './guards.ts'
import { loadServiceConfig, parseOptions, type Options, type ServiceConfig } from './options.ts'

const RUNS_DIR = '.agent-runs'

interface Run {
  options: Options
  config: ServiceConfig
  cwd: string
  dir: string
  brief: string
  snapshot: Snapshot
  summary: string[]
  step: number
  pendingNote: string
}

function start(argv: string[]): Run {
  const options = parseOptions(argv)
  const cwd = options.serviceDir
  if (hasTrackedChanges(cwd)) {
    throw new Error(`${cwd} has uncommitted changes. Commit or stash them first.`)
  }
  if (options.branch) {
    switchToBranch(cwd, options.branch)
  }

  const dir = join(cwd, RUNS_DIR, new Date().toISOString().replaceAll(/[:.]/g, '-'))
  mkdirSync(dir, { recursive: true })
  excludeLocally(cwd, `${RUNS_DIR}/`)

  const brief = readBrief(options.prompt, options.context)
  writeFileSync(join(dir, 'brief.md'), brief)

  const config = loadServiceConfig(cwd)
  return {
    options,
    config,
    cwd,
    dir,
    brief,
    snapshot: takeSnapshot(cwd, config.protected),
    summary: [],
    step: 0,
    pendingNote: ''
  }
}

function nextStep(run: Run, label: string): string {
  run.step += 1
  const name = `${String(run.step).padStart(2, '0')}-${label}`
  console.log(`\n==> ${name}`)
  run.summary.push(`- ${name}`)
  return name
}

async function agentSession(run: Run, label: string, mode: AgentMode, prompt: string): Promise<string> {
  const name = nextStep(run, label)
  const fullPrompt = [run.pendingNote, prompt].filter(Boolean).join('\n\n')
  const logFile = join(run.dir, `${name}.log`)
  writeFileSync(join(run.dir, `${name}.prompt.md`), fullPrompt)

  const result = await runAgent(run.options.agent, { prompt: fullPrompt, cwd: run.cwd, mode, logFile })
  if (!result.ok) {
    throw new Error(`The ${label} session failed. See ${logFile}`)
  }

  const guard = enforceGuards(run.cwd, run.snapshot)
  if (guard.stop) {
    throw new Error(guard.stop)
  }
  run.pendingNote = guardNote(guard.reverted)
  if (guard.reverted.length > 0) {
    run.summary.push(`  - Put back: ${guard.reverted.join(', ')}`)
  }
  return result.output
}

function checks(run: Run): CheckResult[] {
  const logDir = join(run.dir, nextStep(run, 'checks'))
  mkdirSync(logDir)
  const results = runChecks(run.cwd, run.config.checks, logDir)
  run.summary.push(...results.map((result) => `  - ${result.name}: ${result.ok ? 'pass' : 'FAIL'}`))
  return results
}

// The build agent works, then the checks run. Failures go back to it until they pass or attempts run out
async function buildUntilChecksPass(run: Run, firstPrompt: string): Promise<CheckResult[]> {
  let prompt = firstPrompt
  for (let attempt = 0; ; attempt += 1) {
    await agentSession(run, attempt === 0 ? 'build' : 'fix', 'edit', prompt)
    const results = checks(run)
    const failed = results.filter((result) => !result.ok)
    if (failed.length === 0 || attempt >= run.options.fixAttempts) {
      return results
    }
    prompt = fixChecksPrompt(run.brief, failed)
  }
}

async function reviewByRoles(run: Run): Promise<RoleReport[]> {
  const reports: RoleReport[] = []
  for (const role of run.options.roles) {
    const report = await agentSession(run, role, 'review', rolePrompt(role, run.brief))
    reports.push({ role, report })
  }
  return reports
}

function finish(run: Run, results: CheckResult[]): void {
  const passed = results.every((result) => result.ok)
  const header = `# Harness run\n\nService: ${run.cwd}\nAgent: ${run.options.agent}\nResult: ${passed ? 'all checks pass' : 'checks failing'}\n`
  writeFileSync(join(run.dir, 'summary.md'), `${header}\n${run.summary.join('\n')}\n`)

  console.log(`\n${passed ? 'All checks pass.' : 'Some checks still fail.'} Changes are uncommitted.`)
  console.log(`Run folder: ${run.dir}`)
  console.log(shortStatus(run.cwd))
  process.exitCode = passed ? 0 : 1
}

async function main(): Promise<void> {
  const run = start(process.argv.slice(2))
  let results = await buildUntilChecksPass(run, buildPrompt(run.brief))
  if (run.options.roles.length > 0) {
    const reports = await reviewByRoles(run)
    results = await buildUntilChecksPass(run, roleFeedbackPrompt(run.brief, reports))
  }
  finish(run, results)
}

try {
  await main()
} catch (error) {
  console.error(`\nharness: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
