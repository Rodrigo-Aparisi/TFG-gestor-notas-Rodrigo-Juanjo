#!/usr/bin/env bash
# Gate de lavado (pasos y cabeceras del gate v3). Uso: scripts/gate.sh [backend|frontend]
# Sin argumento corre los dos. Los pasos del backend con PostgreSQL usan GATE_PG_HOST (usuario, clave y base "test").
set -u -o pipefail
case "${1:-}" in ''|backend|frontend) ;; *) echo "uso: $0 [backend|frontend]" >&2; exit 2 ;; esac
ROOT=${GATE_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}
OUT=$(mktemp); trap 'rm -f "$OUT"' EXIT; fail=0
step() { echo "##### $1: $2"; (cd "$ROOT/$1" && bash -c "$3") > "$OUT" 2>&1; local rc=$?; cat "$OUT"
  echo "##### exit[$1: $2]=$rc"; [ "$rc" -eq 0 ] || fail=1; }
run() { step "$1" "$2" "$2"; }
if [ "${1:-}" != frontend ]; then
  export NODE_ENV=test JWT_SECRET=test-jwt-secret-key-for-ci-pipeline-only-32chars DB_HOST=localhost \
    DB_USER=test DB_PASSWORD=test DB_NAME=test
  for s in "npm ci" "npm run test:ci" "npm run lint" "npm run typecheck" "npm run build"; do run backend "$s"; done
  # Pasa en la base del 9 (decisión de Nix 6, M9.2)
  run backend "npm run format:check"
  export DB_HOST=${GATE_PG_HOST:-localhost}
  for s in "npm run test:pg" "npm run migrate:manifest:check"; do run backend "$s"; done
  unset NODE_ENV
fi
if [ "${1:-}" != backend ]; then
  export CI=true VITE_API_URL=http://localhost:3001/api
  for s in "npm ci" "npm run lint" "npm run test:ci" "npm run typecheck" "npm run build" "npm run format:check"; do
    run frontend "$s"; done
fi
exit "$fail"
