// Reads the command line, and finds the service and its harness settings.

import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { defaultChecks, type Check } from './checks.ts'
import { defaultProtectedPaths } from './guards.ts'

const CORE_DIR = resolve(import.meta.dirname, '..')

export const USAGE = `Usage: npm run harness -- --service <name> --prompt <file> [options]

  --service <name|path>  A service in SERVICES_DIR, or a path to a repo
  --prompt <file>        The feature to build
  --context <path>       A file or folder to attach. Repeat for more
  --agent <name>         claude (default), codex, or echo for a dry run
  --branch <name>        Switch to, or create, this branch first
  --roles <list>         Role agents to run after the build, comma separated.
                         Default: review,refactor,accessibility,qa. Empty for none
  --fix-attempts <n>     Times the agent may fix failing checks. Default 3`

export interface Options {
  serviceDir: string
  prompt: string
  context: string[]
  agent: string
  branch?: string
  roles: string[]
  fixAttempts: number
}

export interface ServiceConfig {
  checks: Check[]
  protected: string[]
}

// npm runs scripts from this repo, so relative paths are resolved from where npm was run
function callerPath(path: string): string {
  return resolve(process.env.INIT_CWD ?? process.cwd(), path)
}

function servicesDir(): string {
  try {
    process.loadEnvFile(join(CORE_DIR, '.env'))
  } catch {
    // No .env, so use the defaults
  }
  return resolve(CORE_DIR, process.env.SERVICES_DIR ?? '..')
}

function fixAttempts(value: string): number {
  const attempts = Number(value)
  if (!Number.isInteger(attempts) || attempts < 0) {
    throw new Error(`--fix-attempts must be a whole number, got "${value}"`)
  }
  return attempts
}

export function parseOptions(argv: string[]): Options {
  const { values } = parseArgs({
    args: argv,
    options: {
      service: { type: 'string' },
      prompt: { type: 'string' },
      context: { type: 'string', multiple: true, default: [] },
      agent: { type: 'string', default: 'claude' },
      branch: { type: 'string' },
      roles: { type: 'string', default: 'review,refactor,accessibility,qa' },
      'fix-attempts': { type: 'string', default: '3' },
      help: { type: 'boolean', default: false }
    }
  })

  if (values.help) {
    console.log(USAGE)
    process.exit(0)
  }
  if (!values.service || !values.prompt) {
    throw new Error(`--service and --prompt are required\n\n${USAGE}`)
  }

  const service = values.service
  return {
    serviceDir: service.includes('/')
      ? callerPath(service)
      : join(servicesDir(), service),
    prompt: callerPath(values.prompt),
    context: values.context.map(callerPath),
    agent: values.agent,
    branch: values.branch,
    roles: values.roles.split(',').map((role) => role.trim()).filter(Boolean),
    fixAttempts: fixAttempts(values['fix-attempts'])
  }
}

// A service can replace the default checks or protected paths with a "harness" key in its package.json
export function loadServiceConfig(serviceDir: string): ServiceConfig {
  const packageFile = join(serviceDir, 'package.json')
  const harness = existsSync(packageFile)
    ? JSON.parse(readFileSync(packageFile, 'utf8')).harness
    : undefined
  return {
    checks: harness?.checks ?? defaultChecks,
    protected: harness?.protected ?? defaultProtectedPaths
  }
}
