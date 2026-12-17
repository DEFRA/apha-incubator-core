// Checks the agent left the repo as the harness expects, whichever agent it was.
// Before a run: snapshot the protected files. After each agent session: stop if the
// agent committed or switched branch, and put back any protected file it changed.

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { currentBranch, git, head, tryGit } from './git.ts'

// The lint, hook and CI setup. A service can replace this list, see options.ts
export const defaultProtectedPaths = [
  'eslint.config.js',
  'stylelint.config.js',
  '.prettierrc.js',
  '.prettierignore',
  '.shellcheckrc',
  'sonar-project.properties',
  '.claude/settings.json',
  '.claude/hooks',
  '.husky/pre-commit',
  '.husky/commit-msg',
  'scripts',
  '.github/workflows'
]

// Parts of package.json the agent must not change
const PACKAGE_FIELDS = ['scripts', 'harness']

export interface Snapshot {
  head: string
  branch: string
  paths: string[]
  files: Map<string, Buffer>
  packageFields: string
  hooksPath: string
}

export interface GuardResult {
  stop?: string
  reverted: string[]
}

function listFiles(cwd: string, paths: string[]): string[] {
  return paths.flatMap((path) => {
    const full = join(cwd, path)
    if (!existsSync(full)) {
      return []
    }
    if (!statSync(full).isDirectory()) {
      return [path]
    }
    return readdirSync(full).flatMap((name) => listFiles(cwd, [join(path, name)]))
  })
}

function readPackage(cwd: string): Record<string, unknown> | undefined {
  const file = join(cwd, 'package.json')
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
}

function packageFields(cwd: string): string {
  const pkg = readPackage(cwd) ?? {}
  return JSON.stringify(PACKAGE_FIELDS.map((field) => pkg[field]))
}

function restorePackageFields(cwd: string, saved: string): void {
  const pkg = readPackage(cwd)
  if (!pkg) {
    return
  }
  const values = JSON.parse(saved) as unknown[]
  PACKAGE_FIELDS.forEach((field, index) => {
    if (values[index] === undefined || values[index] === null) {
      delete pkg[field]
    } else {
      pkg[field] = values[index]
    }
  })
  writeFileSync(join(cwd, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`)
}

export function takeSnapshot(cwd: string, paths: string[]): Snapshot {
  return {
    head: head(cwd),
    branch: currentBranch(cwd),
    paths,
    files: new Map(listFiles(cwd, paths).map((file) => [file, readFileSync(join(cwd, file))])),
    packageFields: packageFields(cwd),
    hooksPath: tryGit(cwd, 'config', 'core.hooksPath') ?? ''
  }
}

function restoreFiles(cwd: string, snapshot: Snapshot): string[] {
  const reverted: string[] = []
  for (const [file, content] of snapshot.files) {
    const full = join(cwd, file)
    if (!existsSync(full) || !readFileSync(full).equals(content)) {
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, content)
      reverted.push(file)
    }
  }
  for (const file of listFiles(cwd, snapshot.paths)) {
    if (!snapshot.files.has(file)) {
      rmSync(join(cwd, file))
      reverted.push(`${file} (new file removed)`)
    }
  }
  return reverted
}

export function enforceGuards(cwd: string, snapshot: Snapshot): GuardResult {
  if (currentBranch(cwd) !== snapshot.branch || head(cwd) !== snapshot.head) {
    return {
      stop: 'The agent committed or switched branch. Stopping so a person can look.',
      reverted: []
    }
  }

  const reverted = restoreFiles(cwd, snapshot)

  if (packageFields(cwd) !== snapshot.packageFields) {
    restorePackageFields(cwd, snapshot.packageFields)
    reverted.push(`package.json ${PACKAGE_FIELDS.join(' and ')}`)
  }

  if ((tryGit(cwd, 'config', 'core.hooksPath') ?? '') !== snapshot.hooksPath) {
    if (snapshot.hooksPath) {
      git(cwd, 'config', 'core.hooksPath', snapshot.hooksPath)
    } else {
      git(cwd, 'config', '--unset', 'core.hooksPath')
    }
    reverted.push('git config core.hooksPath')
  }

  return { reverted }
}
