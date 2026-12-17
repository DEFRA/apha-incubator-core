// Reads the prompt and any attached files into the brief every agent is given.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const MAX_FILE_BYTES = 100_000
const SKIP_DIRS = new Set(['.git', 'node_modules', 'coverage', '.agent-runs'])

function filesIn(path: string): string[] {
  if (!statSync(path).isDirectory()) {
    return [path]
  }
  return readdirSync(path)
    .filter((name) => !SKIP_DIRS.has(name))
    .sort()
    .flatMap((name) => filesIn(join(path, name)))
}

function readText(file: string): string | undefined {
  const content = readFileSync(file)
  if (content.length > MAX_FILE_BYTES || content.subarray(0, 8000).includes(0)) {
    return undefined
  }
  return content.toString('utf8')
}

export function readContext(paths: string[]): string {
  const sections = paths.flatMap(filesIn).map((file) => {
    const text = readText(file)
    return text === undefined
      ? `### ${file}\n\n(Skipped: binary or over ${MAX_FILE_BYTES} bytes.)`
      : `### ${file}\n\n\`\`\`\`\n${text.trimEnd()}\n\`\`\`\``
  })
  return sections.join('\n\n')
}

export function brief(promptFile: string, contextPaths: string[]): string {
  const feature = readFileSync(promptFile, 'utf8').trim()
  const context = readContext(contextPaths)
  return context
    ? `## Feature\n\n${feature}\n\n## Attached context\n\n${context}`
    : `## Feature\n\n${feature}`
}
