// Runs one agent session. Each agent is a function that turns a call into a command line,
// so adding an agent means adding one entry to `agents`.
// The agent's own hooks (in the service repo) still run inside its session.

import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'

// 'edit' may change files. 'review' may only read them and reports back
export type AgentMode = 'edit' | 'review'

export interface AgentCall {
  prompt: string
  cwd: string
  mode: AgentMode
  logFile: string
}

export interface AgentResult {
  ok: boolean
  output: string
}

interface Invocation {
  command: string
  args: string[]
  stdin?: string
}

const CLAUDE_TOOLS = {
  edit: 'Read,Edit,Write,Glob,Grep,Bash(npm run:*),Bash(npm test:*),Bash(npx:*),Bash(git status:*),Bash(git diff:*),Bash(git log:*)',
  review: 'Read,Glob,Grep,Bash(git status:*),Bash(git diff:*),Bash(git log:*)'
}
const CLAUDE_DENIED =
  'Bash(git commit:*),Bash(git push:*),Bash(git checkout:*),Bash(git switch:*),Bash(git reset:*),Bash(git stash:*),Bash(git rebase:*),Bash(git merge:*)'

export const agents: Record<string, (call: AgentCall) => Invocation> = {
  claude: (call) => ({
    command: 'claude',
    args: [
      '-p',
      '--permission-mode',
      call.mode === 'edit' ? 'acceptEdits' : 'default',
      '--allowedTools',
      CLAUDE_TOOLS[call.mode],
      '--disallowedTools',
      CLAUDE_DENIED,
      '--output-format',
      'text'
    ],
    stdin: call.prompt
  }),

  // Not yet tried: check these flags against your Codex CLI version
  codex: (call) => ({
    command: 'codex',
    args: [
      'exec',
      '--sandbox',
      call.mode === 'edit' ? 'workspace-write' : 'read-only',
      call.prompt
    ]
  }),

  // Prints each prompt and changes nothing, to see what an agent would be asked
  echo: (call) => ({ command: 'cat', args: [], stdin: call.prompt })
}

export function runAgent(name: string, call: AgentCall): Promise<AgentResult> {
  const agent = agents[name]
  if (!agent) {
    throw new Error(`Unknown agent "${name}". Known agents: ${Object.keys(agents).join(', ')}`)
  }
  const { command, args, stdin } = agent(call)
  const log = createWriteStream(call.logFile)

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: call.cwd, stdio: ['pipe', 'pipe', 'inherit'] })
    let output = ''

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      output += chunk
      process.stdout.write(chunk)
      log.write(chunk)
    })
    child.on('error', (error: NodeJS.ErrnoException) => {
      log.end()
      reject(error.code === 'ENOENT' ? new Error(`${command} is not on PATH`) : error)
    })
    child.on('close', (code) => {
      log.end()
      resolve({ ok: code === 0, output })
    })
    // An agent that exits without reading its input is not an error
    child.stdin.on('error', () => {})
    child.stdin.end(stdin ?? '')
  })
}
