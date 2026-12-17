# Harness

Builds a feature in one service with a coding agent, then checks the work outside the agent. First draft.

```bash
npm run harness -- --service apha-insights-backoffice --prompt spec.md --context ../apha-insights-backoffice/adr
```

1. Reads the prompt and any `--context` files or folders into one brief
2. The build agent works on the feature. Its own hooks give it quick feedback: ESLint on each edit, related tests when it stops
3. The harness runs the checks. Failures go back to the agent, up to `--fix-attempts` times (default 3)
4. Role agents (review, refactor, accessibility, QA) read the changes and report. They change nothing. Their reports go to the build agent
5. Checks again, then stop. Changes stay uncommitted on the branch for a person to review

The service must have no uncommitted changes to tracked files. Each run writes the prompts, agent output, check logs and a `summary.md` to `.agent-runs/<time>/` in the service, which git ignores.

Run `npm run harness -- --help` for every option. `--agent echo` is a dry run: it prints each prompt and changes nothing.

## Hooks or harness

Hooks give the agent quick feedback while it works. The harness decides whether the work is acceptable.

| Where                    | What                                                                                                                                                                                         |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent hook, on each edit | ESLint on the edited file: [hooks/claude/eslint-edited-file.sh](hooks/claude/eslint-edited-file.sh)                                                                                          |
| Agent hook, on stop      | Tests related to the changes: [hooks/claude/test-changed-files.sh](hooks/claude/test-changed-files.sh)                                                                                       |
| Harness, after each agent session | Stop if the agent committed or switched branch. Put back any change to the lint, hook or CI setup, and tell the agent next time                                                      |
| Harness checks           | Format, full lint (ESLint, stylelint, ShellCheck, suppression comments), full tests with coverage, `npm audit`                                                                               |

The hooks live in each service's `.claude/`, because Claude Code runs them from there. Copy them from `hooks/claude/` and add them to the service's `.claude/settings.json`:

```json
{
  "hooks": {
    "PostToolUse": [
      { "matcher": "Edit|Write|MultiEdit", "hooks": [{ "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/eslint-edited-file.sh", "timeout": 60 }] }
    ],
    "Stop": [{ "hooks": [{ "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/test-changed-files.sh", "timeout": 300 }] }],
    "SubagentStop": [{ "hooks": [{ "type": "command", "command": "\"$CLAUDE_PROJECT_DIR\"/.claude/hooks/test-changed-files.sh", "timeout": 300 }] }]
  }
}
```

Other agents have no hooks here yet. They still get every check from the harness, just later.

## Files

| File          | What it does                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------ |
| `run.ts`      | The loop above                                                                                   |
| `options.ts`  | Reads the command line, finds the service and its harness settings                               |
| `context.ts`  | Reads the prompt and attached files into the brief                                               |
| `agent.ts`    | Runs one agent session. Each agent is one entry that turns a call into a command line            |
| `checks.ts`   | Runs the checks and collects their output                                                        |
| `guards.ts`   | Snapshots the protected files, then checks and restores them after each agent session            |
| `feedback.ts` | Writes the prompts: build, fix failing checks, role review, act on role reports                  |
| `git.ts`      | The few git commands the harness needs                                                           |
| `roles/`      | Instructions for each role. Any agent can use them                                               |
| `hooks/`      | Agent hooks for services to copy                                                                 |

## Adding an agent

Add an entry to `agents` in `agent.ts` that returns the command, its arguments and, if the agent reads it from stdin, the prompt. `mode` is `edit` for the build agent and `review` for role agents, which must not change files. The `codex` entry has not been tried yet.

## Service settings

By default the checks are the service's `format:check`, `lint`, `test` and `security-audit` npm scripts, and the protected paths are the back office's lint, hook and CI setup. A service can replace either with a `harness` key in its `package.json`:

```json
{
  "harness": {
    "checks": [
      { "name": "lint", "command": "npm run lint" },
      { "name": "test", "command": "npm run docker:test" }
    ],
    "protected": ["eslint.config.js", ".claude", "scripts"]
  }
}
```

The agent cannot change the `harness` key or `scripts`: the harness puts them back.

## Development

Node 24 runs the TypeScript directly, so there is no build step. Only syntax that Node can strip is allowed (no enums or namespaces).

```bash
npm install                 # TypeScript and Node types, for the type check only
npm run harness:typecheck
npm run harness:test
```
