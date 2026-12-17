// Makes a throwaway git repo that looks enough like a service for the harness.

import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

export function makeService(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'harness-service-'))
  const all: Record<string, string> = {
    'package.json': `${JSON.stringify({ name: 'service', scripts: { test: 'true' } }, null, 2)}\n`,
    'eslint.config.js': 'export default []\n',
    'scripts/lint.sh': 'echo lint\n',
    'src/index.js': 'export const a = 1\n',
    ...files
  }
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), content)
  }
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' })
  git('init', '--quiet', '--initial-branch', 'main')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'Test')
  git('add', '.')
  git('commit', '--quiet', '-m', 'initial')
  return dir
}

export function servicePackage(harness: unknown): string {
  return `${JSON.stringify({ name: 'service', scripts: { test: 'true' }, harness }, null, 2)}\n`
}
