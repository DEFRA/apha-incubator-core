#!/usr/bin/env bash
# Shared helpers for the toolkit scripts. Source it, don't run it.
# Written for macOS's bash 3.2, so no associative arrays or mapfile.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ -f "$ROOT_DIR/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$ROOT_DIR/.env"
  set +a
fi

# Every service the toolkit manages. Add new services here and in compose.yaml
SERVICES=(
  apha-risk-insights-backend
  apha-risk-insights-frontend
  apha-insights-ingestion
  apha-insights-backoffice
)

GITHUB_ORG="${GITHUB_ORG:-DEFRA}"
GIT_PROTOCOL="${GIT_PROTOCOL:-ssh}"
DEFAULT_BRANCH="${DEFAULT_BRANCH:-main}"

# Relative SERVICES_DIR is relative to this repo, matching how compose resolves it
SERVICES_DIR="${SERVICES_DIR:-..}"
case "$SERVICES_DIR" in
  /*) ;;
  *) SERVICES_DIR="$ROOT_DIR/$SERVICES_DIR" ;;
esac
SERVICES_DIR="$(cd "$SERVICES_DIR" 2>/dev/null && pwd || echo "$SERVICES_DIR")"
# Export the absolute path so docker compose resolves the same directory
export SERVICES_DIR

if [ -t 1 ]; then
  BOLD=$'\033[1m' RED=$'\033[31m' GREEN=$'\033[32m' YELLOW=$'\033[33m' BLUE=$'\033[34m' RESET=$'\033[0m'
else
  BOLD='' RED='' GREEN='' YELLOW='' BLUE='' RESET=''
fi

info() { echo "${BLUE}==>${RESET} ${BOLD}$*${RESET}"; }
ok() { echo "${GREEN}✔${RESET} $*"; }
warn() { echo "${YELLOW}!${RESET} $*" >&2; }
error() { echo "${RED}✖${RESET} $*" >&2; }
die() {
  error "$*"
  exit 1
}

service_dir() { echo "$SERVICES_DIR/$1"; }

service_repo_url() {
  if [ "$GIT_PROTOCOL" = "https" ]; then
    echo "https://github.com/$GITHUB_ORG/$1.git"
  else
    echo "git@github.com:$GITHUB_ORG/$1.git"
  fi
}

compose() {
  docker compose --project-directory "$ROOT_DIR" -f "$ROOT_DIR/compose.yaml" "$@"
}

require_command() {
  command -v "$1" >/dev/null 2>&1 || die "$1 is not installed. $2"
}

require_docker() {
  require_command docker "Install Docker Desktop: https://docs.docker.com/get-docker/"
  docker compose version >/dev/null 2>&1 || die "docker compose v2 is required"
  docker info >/dev/null 2>&1 || die "Docker is not running. Start Docker Desktop and try again"
}

require_services_cloned() {
  local missing=0 service
  for service in "${SERVICES[@]}"; do
    if [ ! -d "$(service_dir "$service")/.git" ]; then
      error "$service is not cloned in $SERVICES_DIR"
      missing=1
    fi
  done
  [ "$missing" -eq 0 ] || die "Run npm run setup first"
}

# --- Starting the stack, shared by start.sh and start-ci.sh -----------------

# A service started from its own repo joins the same network with its own
# floci/mongodb/redis, giving two containers per hostname. Refuse rather than
# let requests land on the wrong one.
require_no_other_projects() {
  local others
  others="$(docker ps --filter network=apha-risk --format '{{.Names}} {{.Label "com.docker.compose.project"}}' |
    awk '$2 != "apha-risk-insights" { print $1 " (project " $2 ")" }')"
  if [ -n "$others" ]; then
    error "Containers from other compose projects are on the apha-risk network:"
    echo "$others" >&2
    die "Stop them first, e.g. 'npm run docker:stop' in that service repo"
  fi
}

# Service repos give their app containers fixed names, so a stopped container
# left by a service's own compose project blocks ours. Compose won't adopt a
# container from another project, so remove it; the image is kept, so the
# replacement is created without a rebuild.
# Arguments: extra compose arguments, e.g. -f compose.ci.yaml
remove_stale_containers() {
  local name project
  # The ${a[@]+...} form keeps bash 3.2 happy when there are no arguments under set -u
  for name in $(compose ${@+"$@"} config | awk '/container_name:/ { print $2 }'); do
    project="$(docker ps --all --filter "name=^/${name}$" --format '{{.Label "com.docker.compose.project"}}')"
    [ -z "$project" ] || [ "$project" = "apha-risk-insights" ] && continue
    if [ "$(docker inspect --format '{{.State.Running}}' "$name")" = true ]; then
      die "$name is running from project $project. Stop it first, e.g. 'npm run docker:stop' in that service repo"
    fi
    docker rm "$name" >/dev/null
    ok "Removed stopped $name left by project $project"
  done
}

wait_for_health() {
  local name="$1" url="$2" attempts=60
  until curl --silent --fail --output /dev/null "$url"; do
    attempts=$((attempts - 1))
    if [ "$attempts" -eq 0 ]; then
      warn "$name did not become healthy. Check npm run logs -- $name"
      return 1
    fi
    sleep 2
  done
  ok "$name is healthy"
}

# Waits for every service's health check. Fails if any never becomes healthy
wait_for_services() {
  local healthy=true
  info "Waiting for services to be healthy"
  wait_for_health apha-risk-insights-backend http://localhost:3001/health || healthy=false
  wait_for_health apha-risk-insights-frontend http://localhost:3000/health || healthy=false
  wait_for_health apha-insights-ingestion http://localhost:3002/health || healthy=false
  wait_for_health apha-insights-backoffice http://localhost:3003/health || healthy=false
  [ "$healthy" = true ]
}

print_services() {
  cat <<SUMMARY

${BOLD}Services${RESET}
  Frontend         http://localhost:3000
  Backend          http://localhost:3001
  Backend API docs http://localhost:3001/documentation
  Ingestion        http://localhost:3002
  Backoffice       http://localhost:3003

${BOLD}Infrastructure${RESET}
  MongoDB          mongodb://localhost:27017 (backend)
  MongoDB          mongodb://localhost:27018 (ingestion)
  Redis            localhost:6379 (frontend)
  Redis            localhost:6380 (backoffice)
  floci (AWS)      http://localhost:4566

Stop with npm run stop, follow logs with npm run logs, load sample data with npm run seed
SUMMARY
}
