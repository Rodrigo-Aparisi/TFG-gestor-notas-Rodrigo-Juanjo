#!/usr/bin/env bash
# E2E sobre la pila aislada olympus-e2e. Borra sus contenedores y volúmenes al salir, pase lo que pase.
set -euo pipefail
cd "$(dirname "$0")/.."
DC=(docker compose -p olympus-e2e --env-file .env.ci -f docker-compose.yml -f docker-compose.e2e.yml)
cleanup() {
  local result=$? scan_result
  trap - EXIT
  set +e
  "${DC[@]}" logs --no-color 2>&1 | docker run --rm -i --network none --user "$(id -u):$(id -g)" \
    -v "$PWD/e2e":/e2e -w /e2e mcr.microsoft.com/playwright:v1.66.0-noble node scan-reset-artifacts.cjs
  scan_result=$?
  if [ "$scan_result" -ne 0 ]; then result=1; fi
  rm -f e2e/.session-fixtures.json e2e/.reset-digests e2e/.media-fixtures.json e2e/sw/retirada.js
  "${DC[@]}" down -v --remove-orphans
  if [ "$?" -ne 0 ]; then result=1; fi
  exit "$result"
}
trap cleanup EXIT
rm -f e2e/.reset-digests
"${DC[@]}" up -d --build --wait
umask 077
"${DC[@]}" exec -T backend node <<'JS' > e2e/.session-fixtures.json
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcrypt');
const { pool } = require('./dist/database');
const { createSessionService } = require('./dist/services/sessions');
const { createPasswordResetService } = require('./dist/services/passwordReset');
const { emailService } = require('./dist/services/emailService');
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
async function expiredResetMail() {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 16);
  const username = 'b9_' + suffix, email = username + '@example.test';
  await pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3)',
    [username, email, await bcrypt.hash('Solo-e2e-1A', 4)]);
  const resets = createPasswordResetService(pool, () => new Date(Date.now() - 3601000));
  const issued = await resets.issue(email);
  if (!issued || !await emailService.sendPasswordResetEmail(issued.email, issued.token, issued.username))
    throw new Error('correo_sintetico_no_enviado');
  return { email };
}
(async()=>{
  try {
    if(process.env.DB_NAME!=='olympus_e2e') throw new Error('base_no_sintetica');
    const expired=await seed(604801000,false), replay=await seed(6000,true);
    const expiredReset = await expiredResetMail();
    process.stdout.write(JSON.stringify({ expired, replay, expiredReset }));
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
# El escáner no necesita red; el bridge alteraría la red del host durante las pruebas.
scan_pw_output() {
  docker run --rm -i --network none --user "$(id -u):$(id -g)" \
    -v "$PWD/e2e":/e2e -w /e2e mcr.microsoft.com/playwright:v1.66.0-noble node scan-reset-artifacts.cjs --runner-log
}
"${DC[@]}" exec -T backend node < e2e/seed-media.cjs > e2e/.media-fixtures.json
"${DC[@]}" exec -T frontend nginx -t
"${DC[@]}" exec -T frontend sh -c 'for p in uploads note-images profile-images group-note-images api/uploads api/note-images api/profile-images api/group-note-images api/media; do status=$(wget -S -O /dev/null "http://127.0.0.1:8080/$p/denied.png" 2>&1 || true); case "$status" in *"404 Not Found"*) ;; *) exit 1 ;; esac; done'
cp frontend/sw/retirada.js e2e/sw/retirada.js
pw npm ci
pw node scan-reset-artifacts.cjs --self-test
pw npx playwright test --project=chromium 2>&1 | scan_pw_output
"${DC[@]}" up -d --force-recreate --wait backend frontend
REPORT=tras-recrear pw npx playwright test --project=tras-recrear 2>&1 | scan_pw_output
