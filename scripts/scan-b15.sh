#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .artifacts/b15
# Solo el repositorio y los artefactos generados dentro de él; ninguna raíz del host adicional.
# --redact evita reproducir secretos incluso al fallar. No se escanea /home ni evidencia externa.
if ! SCANNER_IMAGE=$(node -e 'const fs=require("node:fs");try{const s=fs.readFileSync(".artifacts/b15/gitleaks-image.txt","utf8").trim();if(!/^ghcr\.io\/gitleaks\/gitleaks@sha256:[0-9a-f]{64}$/.test(s))throw Error();process.stdout.write(s);}catch{process.stderr.write("imagen_escaneo_no_verificada\n");process.exitCode=1;}'); then exit 1; fi
if ! docker image inspect "$SCANNER_IMAGE" >/dev/null 2>&1; then
 printf 'imagen_escaneo_ausente\n' >&2
 exit 1
fi
if docker run --rm --pull never --network none --user "$(id -u):$(id -g)" \
 -v "$PWD":/repo:ro -v "$PWD/.artifacts/b15":/out \
 "$SCANNER_IMAGE" detect --no-git --source /repo --config /repo/.gitleaks-b15.toml --gitleaks-ignore-path /repo/.gitleaksignore \
 --redact --report-format json --report-path /out/secrets.private.json \
 > .artifacts/b15/scanner.private.log 2>&1; then RC=0; else RC=$?; fi
node <<'JS'
const fs=require('node:fs');let n=-1;
try{const r=JSON.parse(fs.readFileSync('.artifacts/b15/secrets.private.json','utf8'));if(Array.isArray(r))n=r.length;}catch{}
fs.writeFileSync('.artifacts/b15/secretos.json',JSON.stringify({hallazgos:n})+'\n');
JS
rm -f .artifacts/b15/secrets.private.json .artifacts/b15/scanner.private.log
test "$RC" = 0
node -e 'const r=require("./.artifacts/b15/secretos.json");if(r.hallazgos!==0)process.exit(1)'
printf 'escaneo_secretos_completado\n'
