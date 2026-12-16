#!/usr/bin/env bash
# E2E sobre la pila aislada olympus-e2e. Borra sus contenedores y volúmenes al salir, pase lo que pase.
set -euo pipefail
cd "$(dirname "$0")/.."
DC=(docker compose -p olympus-e2e --env-file .env.ci -f docker-compose.yml -f docker-compose.e2e.yml)
cleanup() {
  rm -f e2e/.session-fixtures.json
  "${DC[@]}" down -v --remove-orphans
}
trap cleanup EXIT
"${DC[@]}" up -d --build --wait
umask 077
"${DC[@]}" exec -T backend node <<'JS' > e2e/.session-fixtures.json
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcrypt');
const { pool } = require('./dist/database');
const { createSessionService } = require('./dist/services/sessions');
async function seed(age, rotate) {
  const suffix = randomUUID().replace(/-/g,'').slice(0,16);
  const username = 'b8_' + suffix, email = username + '@example.test';
  const password = 'Solo-e2e-1A';
  await pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3)',[username,email,await bcrypt.hash(password,4)]);
  const now = new Date(Date.now()-age);
  const service = createSessionService(pool,()=>now);
  const initial = await service.login(email,password);
  const current = rotate ? await service.rotate(initial.refresh) : initial;
  return {user:initial.user,refresh:initial.refresh,token:current.token};
}
(async()=>{
  try {
    if(process.env.DB_NAME!=='olympus_e2e') throw new Error('base_no_sintetica');
    const expired=await seed(604801000,false), replay=await seed(6000,true);
    process.stdout.write(JSON.stringify({expired,replay}));
  } catch {
    process.stderr.write('No se pudieron preparar las sesiones sintéticas\n');
    process.exitCode=1;
  } finally { await pool.end(); }
})();
JS
pw() { docker run --rm --network host --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -e npm_config_cache=/tmp/npm-cache -e npm_config_update_notifier=false \
  -e E2E_BASE_URL=https://localhost:18443 -e MAILPIT_API=http://127.0.0.1:18026/api/v1 \
  -e E2E_REPORT_DIR="playwright-report/${REPORT:-chromium}" \
  -v "$PWD/e2e":/e2e -w /e2e mcr.microsoft.com/playwright:v1.66.0-noble "$@"; }
pw npm ci
pw npx playwright test --project=chromium
"${DC[@]}" up -d --force-recreate --wait backend frontend
REPORT=tras-recrear pw npx playwright test --project=tras-recrear
