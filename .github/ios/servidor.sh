#!/usr/bin/env bash
# Prepara el servidor de Olympus para la prueba de iPhone: esquema, una cuenta de usar y tirar y una nota.
# Necesita un Postgres vacío en DB_HOST/DB_PORT, `npm ci` y `npm run build` hechos en backend/, y las variables
# PRUEBA_*. Deja el servidor en marcha en segundo plano; su registro, en $SERVIDOR_LOG.
set -euo pipefail
cd "$(dirname "$0")/../../backend"
export NODE_ENV=development PORT=3001 ALLOWED_ORIGINS=capacitor://localhost APP_URL=http://localhost:3001
JWT_SECRET=$(openssl rand -hex 32)
export JWT_SECRET
node dist/migrate.js
adaptador=()
[ -e /proc/self/fd ] || adaptador=(--require "$PWD/../.github/ios/proc-en-mac.cjs")
nohup node ${adaptador[@]+"${adaptador[@]}"} dist/index.js >"$SERVIDOR_LOG" 2>&1 &
api=http://localhost:3001/api
for _ in $(seq 30); do curl -fsS "$api/health" >/dev/null 2>&1 && break; sleep 1; done
curl -fsS "$api/health" >/dev/null

# Igual que lo pediría la app: mismo origen y misma cabecera.
pide() { curl -fsS -H 'Content-Type: application/json' -H 'X-Requested-With: XMLHttpRequest' -H 'Origin: capacitor://localhost' "$@"; }
pide "$api/auth/register" -o /dev/null \
  -d "{\"username\":\"$PRUEBA_USUARIO\",\"email\":\"$PRUEBA_CORREO\",\"password\":\"$PRUEBA_CLAVE\"}"
llave=$(pide "$api/auth/login" -d "{\"email\":\"$PRUEBA_CORREO\",\"password\":\"$PRUEBA_CLAVE\"}" | jq -er .token)
pide "$api/notes" -o /dev/null -H "Authorization: Bearer $llave" \
  -d "{\"title\":\"$PRUEBA_NOTA\",\"content\":\"Escrita en el servidor y leída desde la app.\"}"
echo "Servidor listo"
