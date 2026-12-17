#!/usr/bin/env bash
# Claude Code PostToolUse hook for Edit|Write|MultiEdit: runs ESLint on the file Claude just edited.
# Exit code 2 sends the errors back to Claude so it fixes them straight away.
# Only ESLint runs here. Everything else is checked by the harness after the agent finishes.

input=$(cat)
file=$(printf '%s' "$input" | node -e 'let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => process.stdout.write(JSON.parse(s).tool_input?.file_path ?? ""))')

case "$file" in
  *.js | *.cjs | *.mjs | *.ts) ;;
  *) exit 0 ;;
esac

cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
[[ -x node_modules/.bin/eslint ]] || exit 0

output=$(node_modules/.bin/eslint --no-warn-ignored "$file" 2>&1) && exit 0

echo "ESLint found problems in $file. Fix them before moving on:" >&2
echo "$output" >&2
exit 2
