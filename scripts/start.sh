#!/usr/bin/env bash
# Starts every service and its dependencies on the apha-risk docker network,
# then waits until each service answers its health check.
#
# Usage: npm start [-- --build --debug --logs]
#   or npm run start:build, start:debug, start:logs
#   --build  rebuild images first (needed after package.json changes)
#   --debug  start node with --inspect-brk; services wait for a debugger
#   --logs   follow logs after starting
#
# To run the stack the way CI does, use npm run start:ci (scripts/start-ci.sh)

# shellcheck source=scripts/lib.sh
. "$(dirname "$0")/lib.sh"

# --ci used to live here. The journey tests action pinned in each repo still
# calls `start.sh --ci`, so pass it on to start-ci.sh until those pins move
for arg in "$@"; do
  if [ "$arg" = --ci ]; then
    ci_args=()
    for arg in "$@"; do
      # start-ci.sh always builds what it doesn't pull, so --build is implied
      case "$arg" in --ci | --build) ;; *) ci_args+=("$arg") ;; esac
    done
    exec "$ROOT_DIR/scripts/start-ci.sh" ${ci_args[@]+"${ci_args[@]}"}
  fi
done

up_args=(up --detach --remove-orphans)
compose_files=()
follow_logs=false
debug=false
for arg in "$@"; do
  case "$arg" in
    --build) up_args+=(--build) ;;
    --debug) debug=true ;;
    --logs) follow_logs=true ;;
    -h | --help)
      sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) die "Unknown option: $arg" ;;
  esac
done

[ "$debug" = true ] && compose_files+=(-f "$ROOT_DIR/compose.debug.yaml")

require_docker
require_services_cloned
require_no_other_projects
# The ${a[@]+...} form keeps bash 3.2 happy when the array is empty under set -u
remove_stale_containers ${compose_files[@]+"${compose_files[@]}"}

info "Starting services"
compose ${compose_files[@]+"${compose_files[@]}"} "${up_args[@]}"

healthy=true
if [ "$debug" = true ]; then
  warn "Debug mode: services wait for a debugger on localhost:9229 (backend), 9230 (frontend), 9231 (ingestion) and 9232 (backoffice)"
else
  wait_for_services || healthy=false
fi

print_services

if [ "$follow_logs" = true ]; then
  compose logs --follow
fi

[ "$healthy" = true ]
