#!/usr/bin/env bash
# Starts every service the way CI does: each service's production image, with
# no source mounted (compose.ci.yaml layered on compose.yaml), then waits until
# each service answers its health check. The journey tests in
# apha-risk-insights-e2e-tests run this in GitHub Actions.
#
# Usage: npm run start:ci [-- --published=SERVICES]
#   Without --published, every service is built from its checkout.
#   --published=SERVICES
#            pull the image CDP published from main
#            (defradigital/<service>:latest) for these services instead of
#            building them. Comma-separated service names, or "all"

# shellcheck source=scripts/lib.sh
. "$(dirname "$0")/lib.sh"

published_arg=""
for arg in "$@"; do
  case "$arg" in
    --published=*) published_arg="${arg#--published=}" ;;
    -h | --help)
      sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) die "Unknown option: $arg" ;;
  esac
done

compose_files=(-f "$ROOT_DIR/compose.ci.yaml")

# Split the services into those to pull from Docker Hub and those to build
published=()
to_build=()
if [ "$published_arg" = all ]; then
  published=("${SERVICES[@]}")
elif [ -n "$published_arg" ]; then
  IFS=, read -r -a published <<<"$published_arg"
  for service in "${published[@]}"; do
    case " ${SERVICES[*]} " in
      *" $service "*) ;;
      *) die "--published: unknown service $service. Expected: ${SERVICES[*]}" ;;
    esac
  done
fi
for service in "${SERVICES[@]}"; do
  case " ${published[*]-} " in
    *" $service "*)
      # compose.ci.yaml reads the image name from CI_IMAGE_<SERVICE>
      var="CI_IMAGE_$(echo "$service" | tr '[:lower:]-' '[:upper:]_')"
      export "$var=defradigital/$service:latest"
      ;;
    *) to_build+=("$service") ;;
  esac
done

require_docker
require_services_cloned
require_no_other_projects
remove_stale_containers "${compose_files[@]}"

# Build and pull explicitly, then start without building, so published
# services are never rebuilt. compose build with no services would build all
if [ ${#to_build[@]} -gt 0 ]; then
  info "Building ${to_build[*]}"
  compose "${compose_files[@]}" build "${to_build[@]}"
fi
if [ ${#published[@]} -gt 0 ]; then
  info "Pulling published images for ${published[*]}"
  compose "${compose_files[@]}" pull "${published[@]}"
fi

info "Starting services"
compose "${compose_files[@]}" up --detach --remove-orphans --no-build

healthy=true
wait_for_services || healthy=false

print_services

[ "$healthy" = true ]
