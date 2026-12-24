#!/bin/sh
# ./release.sh TAG [PREVIOUS_TAG], on the server: migrate, move the services over one at a time, test, and go back if the test fails.
set -eu
export TAG="$1"; before="${2:-}"
if [ -n "${REGISTRY:-}" ]; then docker compose pull caddy api-1 browser; else docker compose build; fi
docker compose up -d --wait postgres redis
docker compose run --rm migrate
for s in sync-1 sync-2 api-1 api-2 worker browser caddy; do docker compose up -d --no-deps --wait "$s"; done
docker compose exec -T api-1 node db/smoke.ts && echo "$TAG is live" && exit 0
[ -n "$before" ] && echo "$TAG failed its smoke test, starting $before again" && TAG="$before" docker compose up -d --wait
exit 1
