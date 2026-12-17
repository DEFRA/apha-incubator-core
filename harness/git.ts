// The few git commands the harness needs.

import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim()
}

export function tryGit(cwd: string, ...args: string[]): string | undefined {
  try {
    return git(cwd, ...args)
  } catch {
    return undefined
  }
}

export function head(cwd: string): string {
  return git(cwd, 'rev-parse', 'HEAD')
}

export function currentBranch(cwd: string): string {
  return git(cwd, 'branch', '--show-current')
}

export function hasTrackedChanges(cwd: string): boolean {
  return git(cwd, 'status', '--porcelain', '--untracked-files=no') !== ''
}

export function shortStatus(cwd: string): string {
  return git(cwd, 'status', '--short')
}

export function switchToBranch(cwd: string, branch: string): void {
  if (tryGit(cwd, 'show-ref', '--verify', '--quiet', `refs/heads/${branch}`) === undefined) {
    git(cwd, 'switch', '-c', branch)
  } else {
    git(cwd, 'switch', branch)
  }
}

// Keeps a path out of git status without changing .gitignore
export function excludeLocally(cwd: string, pattern: string): void {
  const excludeFile = resolve(cwd, git(cwd, 'rev-parse', '--git-path', 'info/exclude'))
  const lines = existsSync(excludeFile) ? readFileSync(excludeFile, 'utf8').split('\n') : []
  if (!lines.includes(pattern)) {
    appendFileSync(excludeFile, `${pattern}\n`)
  }
}
