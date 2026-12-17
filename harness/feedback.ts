// Writes the prompts that go to the agents. Each agent session starts fresh,
// so every prompt carries the brief again.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import type { CheckResult } from './checks.ts'

const ROLES_DIR = join(import.meta.dirname, 'roles')
const OUTPUT_TAIL_LINES = 150

export interface RoleReport {
  role: string
  report: string
}

const GROUND_RULES = `## Rules for this run

- Work only in this repository, on the current branch. Do not commit, push, stash or switch branch: a person will review the uncommitted changes.
- Follow CLAUDE.md and AGENTS.md.
- Do not change the lint, hook or CI setup. The harness puts back any change to it.`

export function roleInstructions(role: string): string {
  return readFileSync(join(ROLES_DIR, `${role}.md`), 'utf8').trim()
}

function tail(text: string): string {
  const lines = text.trimEnd().split('\n')
  return lines.length > OUTPUT_TAIL_LINES
    ? `(last ${OUTPUT_TAIL_LINES} of ${lines.length} lines)\n${lines.slice(-OUTPUT_TAIL_LINES).join('\n')}`
    : lines.join('\n')
}

function prompt(...sections: string[]): string {
  return sections.filter(Boolean).join('\n\n')
}

export function buildPrompt(brief: string): string {
  return prompt(roleInstructions('build'), brief, GROUND_RULES)
}

export function fixChecksPrompt(brief: string, failed: CheckResult[]): string {
  const outputs = failed.map(
    (check) => `### ${check.name} (\`${check.command}\`)\n\n\`\`\`\n${tail(check.output)}\n\`\`\``
  )
  return prompt(
    roleInstructions('build'),
    'You have started on the feature below. These checks failed on your changes. Fix the code so they pass. Do not suppress or skip them.',
    `## Failed checks\n\n${outputs.join('\n\n')}`,
    brief,
    GROUND_RULES
  )
}

export function rolePrompt(role: string, brief: string): string {
  return prompt(
    roleInstructions(role),
    'Look at the uncommitted changes on this branch (`git diff`, plus any new files) for the feature below. Do not change any files. Reply with your report only: it goes to the developer, who will act on it.',
    brief,
    GROUND_RULES
  )
}

export function roleFeedbackPrompt(brief: string, reports: RoleReport[]): string {
  const sections = reports.map(({ role, report }) => `### ${role}\n\n${report.trim()}`)
  return prompt(
    roleInstructions('build'),
    'You have built the feature below. Reviewers have reported on your changes. Act on every finding you agree with. For any you do not, say why in your summary.',
    `## Reports\n\n${sections.join('\n\n')}`,
    brief,
    GROUND_RULES
  )
}

export function guardNote(reverted: string[]): string {
  return reverted.length === 0
    ? ''
    : `Note: your last session changed files that set up linting, hooks or CI. The harness put them back:\n${reverted.map((file) => `- ${file}`).join('\n')}\nFix the code instead. If a rule is wrong, say so in your summary.`
}
