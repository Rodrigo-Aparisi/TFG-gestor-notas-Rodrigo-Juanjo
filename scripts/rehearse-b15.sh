#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in --check|--run) ;; *) echo 'uso: scripts/rehearse-b15.sh --check|--run' >&2; exit 2;; esac
for tool in docker node tar sha256sum cmp seq sleep mktemp cat printf bash; do command -v "$tool" >/dev/null; done
node -e 'if(process.versions.node.split(".")[0]!=="24")process.exit(1)'
test -f .env.ci
test -f backend/src/scripts/verifyB.ts
test -f backend/src/scripts/finalizeB.ts
test -f e2e/cutover-check.cjs
node -e 'const fs=require("node:fs");if(!/^DB_NAME=olympus_e2e$/m.test(fs.readFileSync(".env.ci","utf8")))process.exit(1)'
DC=(docker compose -p olympus-b15-cutover --env-file .env.ci -f docker-compose.yml -f docker-compose.e2e.yml)
DR=(docker compose -p olympus-b15-recovery --env-file .env.ci -f docker-compose.yml -f docker-compose.e2e.yml)
"${DC[@]}" config --quiet
"${DR[@]}" config --quiet
if [ "$1" = --check ]; then echo 'comandos_disponibles'; exit 0; fi
umask 077
mkdir -p .artifacts/b15
PRIVATE=$(mktemp -d "$PWD/.artifacts/b15/private.XXXXXX")
START=$SECONDS
printf '{"version":1,"decisiones":[]}\n' > "$PRIVATE/decisiones.json"
cleanup() {
 local rc=$?
 trap - EXIT
 "${DC[@]}" down -v --remove-orphans >/dev/null 2>&1 || rc=1
 "${DR[@]}" down -v --remove-orphans >/dev/null 2>&1 || rc=1
 rm -rf "$PRIVATE"
 rm -f e2e/.reset-digests
 printf 'ensayo_resultado=%s duracion_segundos=%s\n' "$rc" "$((SECONDS-START))" > .artifacts/b15/ensayo.txt
 exit "$rc"
}
cat > "$PRIVATE/paused.yml" <<'YAML'
services:
  backend:
    environment:
      ATTACHMENTS_WORKER_PAUSED: 'true'
YAML
cat > "$PRIVATE/active.yml" <<'YAML'
services:
  backend:
    environment:
      ATTACHMENTS_WORKER_PAUSED: 'false'
YAML
# Ninguna pila preexistente se reutiliza o destruye.
test -z "$(docker ps -aq --filter label=com.docker.compose.project=olympus-b15-cutover)"
test -z "$(docker ps -aq --filter label=com.docker.compose.project=olympus-b15-recovery)"
test -z "$(docker volume ls -q --filter label=com.docker.compose.project=olympus-b15-cutover)"
test -z "$(docker volume ls -q --filter label=com.docker.compose.project=olympus-b15-recovery)"
trap cleanup EXIT
"${DC[@]}" -f "$PRIVATE/paused.yml" up -d --build --wait > "$PRIVATE/compose.log" 2>&1
"${DC[@]}" exec -T postgres pg_dump --version > "$PRIVATE/pg-version.txt"
"${DC[@]}" exec -T postgres pg_restore --version >> "$PRIVATE/pg-version.txt"
"${DC[@]}" exec -T backend node <<'JS'
const fs=require('node:fs/promises'),bcrypt=require('bcrypt'),{pool}=require('./dist/database');
const {createSessionService}=require('./dist/services/sessions'),{createPasswordResetService}=require('./dist/services/passwordReset');
(async()=>{try{
 if(process.env.DB_NAME!=='olympus_e2e')throw Error('destino_no_sintetico');
 const u=(await pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3) RETURNING id',['Antes','antes@example.test',await bcrypt.hash('Clave-ensayo-1A',4)])).rows[0].id;
 await fs.mkdir('/app/uploads/note-images',{recursive:true});
 await fs.writeFile('/app/uploads/note-images/original.png',Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mM4ISeHFTEMLQkAkL9BAc9woTwAAAAASUVORK5CYII=','base64'));
 await pool.query("INSERT INTO notes(user_id,title,images) VALUES($1,'Anterior',ARRAY['/note-images/original.png'])",[u]);
 await createSessionService(pool).login('antes@example.test','Clave-ensayo-1A');await createPasswordResetService(pool).issue('antes@example.test');
}catch{process.stderr.write('preparacion_bloqueada\n');process.exitCode=1;}finally{await pool.end();}})();
JS
# Pausa total: no login, refresh, reset, mutaciones ni trabajos mientras se copia.
"${DC[@]}" stop -t 15 caddy-e2e frontend backend >> "$PRIVATE/compose.log" 2>&1
BACKEND_ID=$("${DC[@]}" ps -aq backend)
test "$(docker inspect -f '{{.State.ExitCode}}' "$BACKEND_ID")" = 0
"${DC[@]}" exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$PRIVATE/db.dump"
"${DC[@]}" exec -T postgres pg_restore -l < "$PRIVATE/db.dump" > "$PRIVATE/db.list"
docker run --rm --network none -v olympus-b15-cutover_uploads_data:/data:ro alpine:3.25 tar -C /data -cf - . > "$PRIVATE/uploads.tar"
tar -tf "$PRIVATE/uploads.tar" > "$PRIVATE/uploads.list"
docker run --rm --network none -v olympus-b15-cutover_uploads_data:/data:ro alpine:3.25 sh -c 'cd /data && find . -type f -exec sha256sum {} + | sort' > "$PRIVATE/before.files"
COUNTS='SELECT (SELECT count(*) FROM users),(SELECT count(*) FROM notes),(SELECT count(*) FROM auth_sessions),(SELECT count(*) FROM auth_reset_digests),(SELECT count(*) FROM schema_migrations)'
"${DC[@]}" exec -T postgres psql -X -At -U e2e -d olympus_e2e -c "$COUNTS" > "$PRIVATE/before.counts"
"${DC[@]}" run --rm --no-deps migrate >> "$PRIVATE/compose.log" 2>&1
"${DC[@]}" run --rm --no-deps -v "$PRIVATE/decisiones.json:/run/b15/decisiones.json:ro" -e B_ATTACHMENTS_CUTOVER=writes-stopped backend node dist/scripts/backfillAttachments.js --decisiones /run/b15/decisiones.json > .artifacts/b15/relleno.txt
"${DC[@]}" run --rm --no-deps -e B_ATTACHMENTS_CUTOVER=writes-stopped backend node dist/scripts/finalizeB.js > .artifacts/b15/finalizacion.txt
"${DC[@]}" run --rm --no-deps -v "$PRIVATE/decisiones.json:/run/b15/decisiones.json:ro" backend node dist/scripts/verifyB.js --decisiones /run/b15/decisiones.json > .artifacts/b15/posterior.json
"${DC[@]}" -f "$PRIVATE/active.yml" up -d --wait backend frontend caddy-e2e >> "$PRIVATE/compose.log" 2>&1
E2E_BASE_URL=https://localhost:18443 node e2e/cutover-check.cjs > .artifacts/b15/comprobacion.txt
CLEAN=1
for attempt in $(seq 1 30); do
 if "${DC[@]}" exec -T backend node < scripts/b15-audit.cjs > .artifacts/b15/limpieza.json; then CLEAN=0; break; fi
 sleep 1
done
test "$CLEAN" = 0
"${DC[@]}" stop -t 15 caddy-e2e frontend backend >> "$PRIVATE/compose.log" 2>&1
# Recuperación en volúmenes limpios de otro proyecto, sin arrancar API ni Caddy.
"${DR[@]}" up -d --wait postgres >> "$PRIVATE/compose.log" 2>&1
"${DR[@]}" run --rm --no-deps uploads-perms >> "$PRIVATE/compose.log" 2>&1
"${DR[@]}" exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --exit-on-error' < "$PRIVATE/db.dump"
docker run --rm -i --network none -v olympus-b15-recovery_uploads_data:/data alpine:3.25 tar -C /data -xf - < "$PRIVATE/uploads.tar"
"${DR[@]}" exec -T postgres psql -X -At -U e2e -d olympus_e2e -c "$COUNTS" > "$PRIVATE/after.counts"
docker run --rm --network none -v olympus-b15-recovery_uploads_data:/data:ro alpine:3.25 sh -c 'cd /data && find . -type f -exec sha256sum {} + | sort' > "$PRIVATE/after.files"
cmp "$PRIVATE/before.counts" "$PRIVATE/after.counts"
cmp "$PRIVATE/before.files" "$PRIVATE/after.files"
"${DR[@]}" run --rm --no-deps migrate >> "$PRIVATE/compose.log" 2>&1
"${DR[@]}" run --rm --no-deps -v "$PRIVATE/decisiones.json:/run/b15/decisiones.json:ro" -e B_ATTACHMENTS_CUTOVER=writes-stopped backend node dist/scripts/backfillAttachments.js --decisiones /run/b15/decisiones.json > .artifacts/b15/relleno-recuperado.txt
"${DR[@]}" run --rm --no-deps -e B_ATTACHMENTS_CUTOVER=writes-stopped backend node dist/scripts/finalizeB.js > .artifacts/b15/finalizacion-recuperada.txt
"${DR[@]}" run --rm --no-deps -v "$PRIVATE/decisiones.json:/run/b15/decisiones.json:ro" backend node dist/scripts/verifyB.js --decisiones /run/b15/decisiones.json > .artifacts/b15/posterior-recuperado.json
"${DR[@]}" exec -T postgres psql -X -At -U e2e -d olympus_e2e -c "SELECT (SELECT count(*) FROM auth_sessions WHERE revoked_at IS NULL),(SELECT count(*) FROM auth_reset_digests WHERE used_at IS NULL AND invalidated_at IS NULL)" > "$PRIVATE/invalidacion.txt"
test "$(cat "$PRIVATE/invalidacion.txt")" = '0|0'
printf 'pareja_restaurada=1 invalidacion=1 apertura_publica=0\n' > .artifacts/b15/recuperacion.txt
