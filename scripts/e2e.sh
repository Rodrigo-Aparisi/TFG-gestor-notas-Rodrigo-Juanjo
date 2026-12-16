#!/usr/bin/env bash
# E2E sobre la pila aislada olympus-e2e. Borra sus contenedores y volúmenes al salir, pase lo que pase.
set -euo pipefail
cd "$(dirname "$0")/.."
DC=(docker compose -p olympus-e2e --env-file .env.ci -f docker-compose.yml -f docker-compose.e2e.yml)
trap '"${DC[@]}" down -v --remove-orphans' EXIT
"${DC[@]}" up -d --build --wait
pw() { docker run --rm --network host --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -e npm_config_cache=/tmp/npm-cache -e npm_config_update_notifier=false \
  -e E2E_BASE_URL=https://localhost:18443 -e MAILPIT_API=http://127.0.0.1:18026/api/v1 \
  -e E2E_REPORT_DIR="playwright-report/${REPORT:-chromium}" \
  -v "$PWD/e2e":/e2e -w /e2e mcr.microsoft.com/playwright:v1.66.0-noble "$@"; }
pw npm ci
pw npx playwright test --project=chromium
"${DC[@]}" up -d --force-recreate --wait backend frontend
REPORT=tras-recrear pw npx playwright test --project=tras-recrear
