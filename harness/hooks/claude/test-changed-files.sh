#!/usr/bin/env bash
# Claude Code Stop and SubagentStop hook: when Claude finishes, runs the tests related to the
# uncommitted changes (vitest --changed). Exit code 2 sends failures back so Claude fixes them
# before it reports back. The harness runs the full suite afterwards.

input=$(cat)
active=$(printf '%s' "$input" | node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => process.stdout.write(String(JSON.parse(s).stop_hook_active ?? false)))')

# Claude is already fixing after this hook stopped it once. Do not loop: the harness catches the rest
[[ "$active" == "true" ]] && exit 0

cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
[[ -x node_modules/.bin/vitest ]] || exit 0

changed=$({ git diff --name-only HEAD; git ls-files --others --exclude-standard; } | grep -E '\.(c|m)?(j|t)s$')
[[ -n "$changed" ]] || exit 0

output=$(TZ=UTC AWS_EMF_ENVIRONMENT=Local node_modules/.bin/vitest run --changed 2>&1) && exit 0

echo "Tests related to your changes fail. Fix them before you finish:" >&2
echo "$output" | tail -n 150 >&2
exit 2
