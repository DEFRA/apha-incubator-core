// The deterministic checks, run outside the agent after it finishes.
// Each check is a shell command, normally one of the service's own npm scripts,
// so the harness, the git hooks and CI all run the same thing.

import { spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface Check {
  name: string
  command: string
}

export interface CheckResult extends Check {
  ok: boolean
  output: string
}

export const defaultChecks: Check[] = [
  { name: 'format', command: 'npm run format:check' },
  { name: 'lint', command: 'npm run lint' },
  { name: 'test', command: 'npm test' },
  { name: 'audit', command: 'npm run security-audit' }
]

export function runCheck(cwd: string, check: Check): CheckResult {
  const result = spawnSync(`${check.command} 2>&1`, {
    cwd,
    shell: true,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  })
  return { ...check, ok: result.status === 0, output: result.stdout ?? '' }
}

// Runs every check, even after one fails, so the agent hears about all of them at once
export function runChecks(cwd: string, checks: Check[], logDir: string): CheckResult[] {
  return checks.map((check) => {
    process.stdout.write(`    ${check.name} ... `)
    const result = runCheck(cwd, check)
    console.log(result.ok ? 'pass' : 'FAIL')
    writeFileSync(join(logDir, `check-${check.name}.log`), result.output)
    return result
  })
}
