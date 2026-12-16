# Lavado A5: imágenes, nginx, apagado, logs, limpieza y ensayo (plan de implementación)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Cifras.** Este plan no tiene fase de medición. Lo que dice "se mide en el build" lo mide quien hace la task y lo
> anota en su informe con la orden y la salida.

**Goal:** Dejar en `lavado` los incrementos 10 y 11 del subproyecto A (spec A, sección 5): (10) imagen del backend en
varias etapas con `npm ci --omit=dev` y usuario `node`, servicio `uploads-perms`, frontend con `nginx-unprivileged`
en el 8080, `security-headers.conf`, caché solo para ficheros con hash, gzip, `server_tokens off`, etiquetas de
imagen fijadas, logs solo por stdout con límite en compose, apagado ordenado, fuera los restos de PM2 y ts-node y la
documentación corregida (filas K-55, K-83, K-89, K-92, K-127, K-128, K-133 y K-77, K-119, K-121, K-126, K-134);
(11) el ensayo de 4.2 en local con datos de prueba y `docs/despliegue.md` (4.4). Producción (4.3) no es una task de
este plan: queda como lista para el día del corte, con Nix delante.

**Architecture:** Dos ramas desde `lavado`, una tras otra: `lavado-a/10-imagenes` y, tras su merge,
`lavado-a/11-ensayo`. La aceptación es la cadena de siempre: `gate-run-locked.sh` con el `scripts/gate.sh` del
candidato y la regla "todo verde", `gate-compare.sh` contra la última línea de `accepted.tsv`, `scripts/e2e.sh` y la
pila de A2 con una comprobación nueva, `stack-check-a5.sh`. El ensayo del 11 lo corre el coordinador con guiones
propios en la carpeta de evidencia; el implementador escribe `docs/despliegue.md` con lo que el ensayo deja probado.

**Tech Stack:** `node:24` para npm y gate (como en A4); en los Dockerfiles, `node:24.<x>.<y>-alpine<z>` y
`nginxinc/nginx-unprivileged:<v>-alpine<z>`; `postgres:16.<x>-alpine<z>`. Las etiquetas exactas se miden en el build.
Sin QEMU en este anfitrión (`/proc/sys/fs/binfmt_misc` solo tiene `register` y `status`): aarch64 se comprueba solo en
la VM, en 4.3 paso 2.

---

## Global Constraints

- Una rama por incremento; gate, pila, e2e, revisión de Codex y OK de Nix antes de cada merge (spec 4.1 y 5). Sin
  push salvo que Nix lo pida (la decisión 5 de A4 solo autorizó el del 9).
- Copia de trabajo: `.claude/worktrees/lavado-a`, con un solo dueño, el implementador. El coordinador corre gate,
  pila, e2e y ensayo sobre un `git archive` del commit candidato, nunca sobre la copia.
- npm solo en `node:24`, en contenedor, como el usuario del host y con la fecha fija de A4
  (`npm_config_before=2026-12-14T11:17:30Z`). El 10 no añade ni actualiza dependencias: los `package-lock.json` no
  cambian (fila de sha256 igual a la de `lavado` en cada commit). Si un commit necesita tocar un lock, se para y se
  avisa.
- Cada commit tiene su comprobación propia (rojo una vez y verde una vez donde hay rojo). Las suites completas corren
  una vez, en el gate del coordinador sobre el commit final.
- Contenedores: solo los que arranca cada uno, con `--rm` y nombre propio; `docker ps` antes de levantar. No se toca
  `velxio` ni nada que no se haya arrancado.
- Producción, el servidor y el `.env` del servidor no se tocan; no se lee ningún `.env` real. La pila usa
  `05-impl-a/a2/env-prueba-5`; e2e usa `.env.ci`; el ensayo usa un `.env` de prueba que escribe el coordinador.
- Cambios de comportamiento para el usuario: solo los que lista la spec (sección 8). Lo demás va a C.
- Commits en castellano con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nunca se añade `.beads`.

## Decisiones de este plan (para la revisión de Codex y el OK de Nix)

1. **Backend en tres etapas.** `builder` (`npm ci`, `npm run build`), `deps` (solo `package*.json` y
   `npm ci --omit=dev`) y `runner` (`dist`, `migrations`, `package.json` y el `node_modules` de `deps`). Todo lo
   copiado queda de root y solo lectura para `node`; `USER node` antes del `CMD`. La única carpeta de `node` es
   `/app/uploads`, creada vacía (`install -d -o node -g node /app/uploads`), para que un volumen nuevo nazca ya con
   ese dueño. Las subcarpetas no se crean en la imagen: las crea la app al arrancar (`config/uploads.ts:19`).
2. **`uploads-perms`** (spec 3.1): servicio de un solo uso con la imagen del backend, `user: "0:0"`,
   `entrypoint: ["chown", "-R", "node:node", "/app/uploads"]`, el mismo volumen, sin puertos, `network_mode: none` y
   `restart: "no"`. `backend.depends_on` añade
   `uploads-perms: {condition: service_completed_successfully}`; `migrate` no lo necesita (no escribe ficheros).
3. **Frontend con `nginxinc/nginx-unprivileged`** en el 8080 del contenedor: `EXPOSE 8080`, healthcheck a
   `127.0.0.1:8080`, compose `${FRONTEND_BIND:-127.0.0.1}:${FRONTEND_PORT:-8080}:8080` (el host sigue en el 8080,
   Caddy de producción no cambia) y `e2e/Caddyfile` a `frontend:8080`. Que la imagen trae `wget` se mide en el build.
4. **`security-headers.conf`** en `/etc/nginx/security-headers.conf` (fuera de `conf.d/`, que nginx incluye solo):
   `X-Content-Type-Options: nosniff` y `Referrer-Policy: strict-origin-when-cross-origin`, ambas con `always` para
   que salgan también en los 404. Se incluye en `server` y en cada `location` con su propio `add_header`. B escribe
   ahí la CSP.
5. **K-127.** `location /assets/` (lo único con hash en el nombre que genera Vite) con `expires 1y` y
   `Cache-Control "public, immutable"`; `location = /index.html` con `no-cache`; el resto de `public/` (favicon,
   manifiesto, logos) sin cabecera de caché propia. `gzip on` para js, css, svg, json y html; `server_tokens off`.
6. **Etiquetas fijadas (K-92)**: versión exacta de la imagen y de Alpine en los dos Dockerfiles y en compose
   (postgres); en `docker-compose.e2e.yml`, las imágenes de Caddy y Mailpit si no lo están. Etiqueta, no digest; el
   digest de cada una va al informe (pregunta 3). La de postgres no puede ser menor que la que corre en producción:
   se comprueba en 4.3 paso 1 (lista de corte).
7. **Logs (K-89).** `config/logger.ts` deja los transportes `File` (que en producción escriben en `/app/logs`, que
   `node` ya no puede crear) y solo usa `Console`, en JSON en producción. Compose limita los logs de todos los
   servicios con un ancla:
   `x-logging: &logging {driver: json-file, options: {max-size: "10m", max-file: "3"}}` y `logging: *logging`.
8. **Apagado (K-128).** `shutdown` sale de `index.ts` a `src/utils/shutdown.ts`, con sus piezas inyectadas para
   probarlo: ignora una segunda señal; para las tareas (el `Job` de `setupTrashCleanup` con `cancel()` y el
   intervalo de `setupEmailScheduler`, que pasan a devolverse); espera `server.close` hasta 4 s y después llama a
   `server.closeAllConnections()`; cierra el pool con el `closeWithin` que ya existe (`utils/dbHealth.ts:120`,
   `POOL_END_TIMEOUT_MS` 5 s); y sale con 0, o con 1 si algo falló. 4 s más 5 s caben en los 10 s de `docker stop`;
   compose pone además `stop_grace_period: 15s` en `backend` como margen.
9. **Restos de PM2 y ts-node (K-133).** Fuera `backend/start.sh`, `start-backend.js`, `prepare-resources.js` y
   `database.js` (el pool compilado viejo; `src` importa `./database`, el `.ts`). `backend/tsconfig.json:13` deja de
   incluirlos. `npm start` pasa a `node dist/index.js`. `migrate*` siguen con ts-node, que sigue en `devDependencies`
   (el gate usa `migrate:manifest:check`).
10. **Documentación (K-77, K-119, K-121, K-126, K-134)**: solo lo que toca a despliegue, ramas y herramientas; lista
    de líneas en "Ficheros". El nombre de la rama de publicación depende de la pregunta 1.
11. **Ensayo (11).** Lo corre el coordinador con guiones en `05-impl-a/inc11/ensayo/`, uno por paso de 4.2, con las
    mismas órdenes que 4.3 (`-p olympus-scribe`, árbol nuevo, `mv`, etiquetas `:pre-lavado-a`) en un directorio de
    prueba. "Playwright pasa" (4.2 paso 4) es `scripts/e2e.sh` sobre el commit del ensayo; las comprobaciones sobre la
    pila del ensayo son con `curl` y `psql` (pregunta 6).

## Hechos comprobados al escribir el plan (en ecfb382, A4.inc9)

Ya hecho, fuera de este plan: K-50 (`NODE_ENV=production` en compose y aviso en `env.ts:191`); K-52 y K-88 (los dos
`.env*.example` y `config.envExamples.test.ts`; sin `UPLOAD_DIR`, `MAX_FILE_SIZE` ni `DEBUG`); K-46, K-90 y K-19
(puertos en `127.0.0.1`, postgres sin publicar); `name: olympus-scribe`, `TZ`, `PGTZ` y `.dockerignore`;
`tsconfig.build.json` (sin tests en `dist`); `postbuild` de las plantillas; `.nvmrc` y `engines` en los tres
paquetes; `frontend/README.md` (reescrito en el 8); `LOG_LEVEL` ya validado (`env.ts:91`). K-126: el README de
migraciones no nombra ningún rol de la base (grep sin resultados); el implementador lo confirma con grep y no lo toca.

Pendiente, con su sitio: el Dockerfile del backend copia el `node_modules` del builder (con devDeps), corre como root
y hace `mkdir` de las subcarpetas; el del frontend usa `nginx:alpine` sin fijar y el 80; `nginx.conf` cachea un año
cualquier js, css, imagen o fuente, sin gzip ni `server_tokens off`; `:80` aparece solo en `docker-compose.yml:129` y
`:134`, `frontend/nginx.conf:2`, `frontend/Dockerfile:23` y `e2e/Caddyfile:8`; `index.ts:87-103` no espera a
`server.close` y no para las tareas.

## Ficheros

| Fichero | Task |
|---|---|
| `backend/Dockerfile`, `docker-compose.yml` (`uploads-perms`, `depends_on`) | 10.2 |
| `frontend/Dockerfile`, `frontend/nginx.conf`, `frontend/security-headers.conf` (nuevo), `docker-compose.yml` (frontend), `e2e/Caddyfile`, `e2e/tests/cabeceras.spec.ts` (nuevo) | 10.3 |
| `backend/Dockerfile`, `frontend/Dockerfile`, `docker-compose.yml`, `docker-compose.e2e.yml` (etiquetas) | 10.4 |
| `backend/src/config/logger.ts`, sus tests, `docker-compose.yml` (`logging`) | 10.5 |
| `backend/src/utils/shutdown.ts` (nuevo) y su test, `backend/src/index.ts`, `utils/cleanupTasks.ts`, `utils/emailTasks.ts`, `docker-compose.yml` (`stop_grace_period`) | 10.6 |
| `backend/start.sh`, `start-backend.js`, `prepare-resources.js`, `database.js` (fuera), `backend/tsconfig.json`, `backend/package.json` (`start`) | 10.7 |
| `README.md` (228-236), `CONTRIBUTING.md` (28, 31, 40), `SECURITY.md` (7, 33), `docs/architecture.md` (63-64, 163, 469-471, 521-522), `docs/documentation.md` (65, 94-95, 456), `docs/pending-tasks.md` (230, 351-358) | 10.8 |
| `docs/despliegue.md` (nuevo), enlace desde `README.md` | 11.2 |
| Evidencia: `05-impl-a/inc10/` (`stack-check-a5.sh`, `aceptacion-10.sh`), `05-impl-a/inc11/ensayo/` | 10.1, 11.1 |

Los números de línea son de ecfb382; el implementador los vuelve a buscar con grep.

## Preparación común (implementador, al empezar cada incremento)

Como en A4 (plan del 7 de diciembre, "Preparación común"), con estos cambios: rama `lavado-a/10-imagenes` o
`lavado-a/11-ensayo` desde `lavado`; el guion de ayudas se llama `a5.sh` y conserva `npm24`, `jb`, `jf` y `sha`;
`sha base` debe dar la fila de ecfb382 y no cambiar en todo el 10 ni en el 11. Además, `docker ps` antes de cada
`docker build` o `docker run`, y cada imagen de prueba lleva la etiqueta `a5-<servicio>:<commit corto>` y se borra al
final de la task.

---

## Incremento 10: imágenes, nginx, apagado, logs y limpieza (`lavado-a/10-imagenes`)

### Task 10.1: la cadena de aceptación (coordinador, antes del implementador)

- [ ] **Step 1**: `05-impl-a/inc10/stack-check-a5.sh`, copia de `inc7-plan/mediciones/stack-check-a4.sh` con:
  - `127.0.0.1:18080->8080/tcp` en vez de `->80/tcp`;
  - el chequeo "sin plantillas no arranca" con `--user 0:0` en su `run` (bajo `node`, `mv dist/templates` falla
    porque `dist` es de root);
  - `uploads-perms` terminado con 0 (`ps -a --format '{{.State}} {{.ExitCode}}'`);
  - `exec backend id -un` da `node`; `exec backend sh -c 'test -w /app/dist'` falla; `/app/logs` no existe;
  - el fichero subido en la pila es de `node` (`stat -c %U`);
  - `exec frontend id -u` no es 0 (el uid exacto se mide en el build);
  - cabeceras con `curl -sI` en `/`, `/notes`, `/no-existe-a5`, un `/assets/*.js` sacado de `index.html` y un fichero
    de `public/` sin hash: `nosniff` y `Referrer-Policy` en los cinco; `immutable` solo en el de `/assets/`;
    `no-cache` en `/`; `Content-Encoding: gzip` en el js con `Accept-Encoding: gzip`; `Server: nginx` sin versión;
  - `docker inspect` del backend muestra `max-size` 10m y `max-file` 3;
  - apagado: `stop backend` tarda menos de 10 s, el contenedor sale con 0 (no 137) y el log tiene "Pool de
    PostgreSQL cerrado".
- [ ] **Step 2**: el caso que importa en producción, un volumen con ficheros de root. Antes del primer `up`, un
  contenedor auxiliar (`--rm`, la imagen del backend con `--user 0:0`) crea en el volumen de la pila
  `note-images/viejo.png` de root; después del `up`, el backend lo sirve y la pila lo borra por la API.
- [ ] **Step 3**: `05-impl-a/inc10/aceptacion-10.sh`, copia de `inc9/aceptacion-9.sh` que llama a
  `stack-check-a5.sh` y mira `inc10/pausa`. El override de nombres no cambia: `-p a4plan-pila` ya da nombre propio a
  `uploads-perms`.
- [ ] **Step 4**: prueba en seco sobre ecfb382: `stack-check-a5.sh` debe fallar justo en los chequeos nuevos (puerto,
  usuario, cabeceras, logs, apagado) y pasar en los viejos. Se guarda como `inc10/seco-ecfb382.txt`.

### Task 10.2: backend en tres etapas y `uploads-perms` (commit 1)

- [ ] **Step 1: rojo**: `docker build -t a5-backend:rojo backend` y
  `docker run --rm --entrypoint id a5-backend:rojo -un` da `root`; `ls node_modules | grep -c jest` da más de 0.
- [ ] **Step 2**: Dockerfile según la decisión 1; compose según la decisión 2.
- [ ] **Step 3: verde**: build nuevo. `id -un` da `node`; ninguna devDependency en `node_modules` (lista sacada de
  `package.json` con `node -e`, cero presentes); `node -e "require('bcrypt')"` corre dentro de la imagen;
  `stat -c %U /app/uploads` da `node`; `docker compose config -q` sin error y `config` muestra `uploads-perms` y el
  `depends_on`. Tamaño antes y después: se mide en el build (informativo).
- [ ] **Step 4: commit**: `build(docker): backend en tres etapas con usuario node y servicio uploads-perms`.

### Task 10.3: nginx sin privilegios, cabeceras, caché y gzip (commit 2)

- [ ] **Step 1: rojo**: `e2e/tests/cabeceras.spec.ts`, con el `request` de Playwright contra el origen del e2e
  (`https://localhost:18443`), comprueba lo mismo que el Step 1 de 10.1 en cabeceras y caché (no el `Server`, que
  Caddy puede cambiar). Rojo: el implementador lo corre una vez con `scripts/e2e.sh` sobre su rama (antes del cambio
  de nginx) y anota qué falla.
- [ ] **Step 2**: Dockerfile, `nginx.conf` y `security-headers.conf` según las decisiones 3 a 5; compose del
  frontend y `e2e/Caddyfile` a 8080.
- [ ] **Step 3: verde**: `docker run --rm --entrypoint nginx a5-frontend:<c> -t` dice `syntax is ok`;
  `grep -rn ':80\b' docker-compose*.yml frontend e2e/Caddyfile` sin resultados; `scripts/e2e.sh` con todos los
  recorridos, el nuevo incluido, en verde.
- [ ] **Step 4: commit**: `build(frontend): nginx sin privilegios en el 8080, security-headers.conf, caché solo con hash y gzip`.

### Task 10.4: etiquetas fijadas (commit 3)

- [ ] **Step 1**: elegir las etiquetas (decisión 6) mirando las que hoy resuelven `node:24-alpine`,
  `nginxinc/nginx-unprivileged:alpine` y `postgres:16-alpine` (`docker image inspect` tras `docker pull`, o la
  página del registro); se mide en el build. Anotar etiqueta y digest de cada una.
- [ ] **Step 2: comprobación**: `grep -nE 'image:|FROM' backend/Dockerfile frontend/Dockerfile docker-compose*.yml`
  no muestra ninguna etiqueta flotante (`latest`, `alpine` a secas, `24-alpine`, `16-alpine`); los dos builds pasan.
- [ ] **Step 3: commit**: `build(docker): etiquetas de imagen fijadas`.

### Task 10.5: logs solo por stdout (commit 4)

- [ ] **Step 1: rojo**: test en `config.logger.test.ts`: con `NODE_ENV=production`, ningún transporte es
  `winston.transports.File`. Falla hoy. Los tests que espían `transports[0]` y `logSinks.test.ts` se ajustan si hace
  falta, sin perder lo que comprueban (la redacción de claves sensibles sigue probada).
- [ ] **Step 2**: decisión 7; quitar el `import path` si queda sin uso. El docblock del logger dice "stdout".
- [ ] **Step 3: verde**: el test nuevo y los dos ficheros de test del logger pasan con `jb npx jest <ficheros>`;
  `docker compose config` muestra `logging` en los cinco servicios (`postgres`, `uploads-perms`, `migrate`,
  `backend`, `frontend`).
- [ ] **Step 4: commit**: `fix(logs): el backend registra solo por stdout y compose limita los logs`.

### Task 10.6: apagado ordenado (commit 5)

- [ ] **Step 1: rojo**: `src/utils/shutdown.test.ts` con dobles de `server`, `pool`, tareas, `logger` y `exit`:
  (a) `pool.end` no se llama antes del callback de `server.close`; (b) si `server.close` no termina en el plazo, se
  llama `closeAllConnections` y después `pool.end`; (c) las dos tareas se paran; (d) una segunda señal no hace nada;
  (e) `exit(0)` si todo va bien y `exit(1)` si el pool no cierra a tiempo. Con temporizadores falsos de Jest. Rojo:
  el módulo no existe.
- [ ] **Step 2**: decisión 8. `index.ts` solo arma `createShutdown(...)` y engancha `SIGTERM` y `SIGINT`.
- [ ] **Step 3: verde**: el test pasa. Comprobación real en la pila del coordinador (10.1, apagado).
- [ ] **Step 4: commit**: `fix(apagado): esperar a server.close y parar las tareas antes de cerrar el pool`.

### Task 10.7: fuera los restos de PM2 y ts-node (commit 6)

- [ ] **Step 1**: `git grep -n -e start.sh -e start-backend -e prepare-resources -e 'database\.js'` para saber quién
  los nombra; solo deben salir docs, ellos mismos y `backend/tsconfig.json`. Si sale código o CI, se para y se
  avisa.
- [ ] **Step 2**: decisión 9.
- [ ] **Step 3: comprobación**: `jb npx tsc --noEmit -p tsconfig.json` y `jb npm run build` pasan; `git grep` del
  Step 1 solo deja líneas de documentación, que arregla 10.8.
- [ ] **Step 4: commit**: `chore(backend): fuera start.sh, start-backend.js, prepare-resources.js y database.js; npm start usa dist`.

### Task 10.8: documentación (commit 7)

- [ ] **Step 1**: corregir lo listado en "Ficheros", sin reescribir lo demás:
  - README: la sección Docker dice que compose levanta la app entera (postgres, `uploads-perms`, `migrate`, backend,
    frontend en `127.0.0.1:8080`) y enlaza `docs/despliegue.md` (que llega en el 11; hasta entonces, el enlace va con
    "en el incremento 11" o se añade en 11.2, a elegir por el implementador);
  - CONTRIBUTING: rama de trabajo y de publicación (pregunta 1); `npm start` sirve `dist`, `npm run dev` es nodemon;
  - SECURITY: rama con soporte (pregunta 1); fuera `react-scripts` (seguimiento del 8);
  - `architecture.md` y `documentation.md`: PM2, ts-node en producción, `UPLOAD_DIR`, `MAX_FILE_SIZE`, `DEBUG` y el
    puerto 80;
  - `pending-tasks.md`: según la pregunta 4.
- [ ] **Step 2: comprobación**: `git grep -n -i -e pm2 -e 'ts-node src/index' -e UPLOAD_DIR -e MAX_FILE_SIZE -e
  react-scripts -e start-backend -- ':!docs/superpowers'` sin resultados, salvo los que el informe justifique uno a
  uno; `npm run format:check` de la raíz pasa si cubre Markdown (se mide en el build).
- [ ] **Step 3: commit**: `docs: despliegue, ramas y herramientas al día`.

### Task 10.9: comprobación final (implementador)

- [ ] Sin cambios sin commit; `sha` igual a la de ecfb382; `scripts/e2e.sh` corrido una vez en el commit final (no
  vuelve a correr si ya corrió en 10.3 sobre un commit posterior al último cambio de imágenes o compose; si no, una
  vez). Informe de 200 a 500 palabras en `05-impl-a/inc10/informe-implementador.md`: commits, rojo y verde de cada
  uno con su commit, lo medido (etiquetas y digests, uid de nginx, tamaños, `wget`) y lo que queda.

### Task 10.10: aceptación (coordinador)

- [ ] **Step 1: gate**: `gate-run-locked.sh` sobre el commit final; `gate-compare.sh` contra ecfb382 (A4.inc9).
  Expected: `acceptable`, ningún paso con exit distinto de 0, ningún test perdido; nuevos los de logger y apagado.
- [ ] **Step 2**: `aceptacion-10.sh <commit>`: e2e con todos los recorridos (cabeceras incluido) y `STACK OK` de
  `stack-check-a5.sh` con el volumen de root de 10.1 Step 2.
- [ ] **Step 3**: `bcrypt-check.sh` contra la imagen del backend del candidato, en amd64; aarch64 queda para la
  VM (lista de corte).
- [ ] **Step 4**: revisión de Codex del 10 (avisar antes a la sesión de I-0495 por el registro de Codex), con sus
  hallazgos cerrados; OK de Nix; merge a `lavado` y línea `A5.inc10` en `accepted.tsv`.

---

## Incremento 11: ensayo y `docs/despliegue.md` (`lavado-a/11-ensayo`)

### Task 11.1: guiones del ensayo (coordinador)

En `05-impl-a/inc11/ensayo/`, uno por paso de 4.2, cada uno con salida a su `.txt`, parada en el primer fallo y
limpieza al final (`down -v` solo del proyecto del ensayo, y las imágenes y directorios que creó).

- [ ] **Step 1: condiciones**: en el host no hay ningún proyecto `olympus-scribe` ni contenedor `olympus_scribe_*`
  (los `container_name` fijos de f937880 chocarían), y los puertos que usa el override de la auditoría y los del
  `.env` del ensayo están libres; si no, se para (se mide en el build).
- [ ] **Step 2: `01-viejo.sh`**: `git archive f937880` a `ensayo/olympus-scribe`, con
  `01-audit/live/local-override.yml` como `docker-compose.override.yml` y un `.env` de prueba con las claves de 4.3
  paso 1 (pregunta 5); `up -d --build`.
- [ ] **Step 3: `02-poblar.sh`**: por la API de f937880, usuarios, notas con imagen, foto de perfil, grupos con notas
  e imagen, recordatorios. Si el registro exige verificar el correo, se usa el Mailpit del override (se mide en el
  build). Guarda recuentos por tabla y la lista de ficheros del volumen.
- [ ] **Step 4: `03-copia.sh <momento>`**: 4.2 paso 2 (backend parado, `pg_dump -Fc` con `pg_restore -l`, tar del
  volumen con contenedor auxiliar y `tar -t`). Se corre en tres momentos: antes del corte, después y tras volver
  atrás (4.2 paso 7).
- [ ] **Step 5: `04-corte.sh <commit>`**: 4.3 pasos 2 a 4 tal cual, en el directorio del ensayo: etiquetas
  `:pre-lavado-a`, árbol `.next` con el `.env` y sin override, `build`, `stop backend`, copia, `down` (sin `-v`),
  `mv` y `up -d`.
- [ ] **Step 6: `05-comprobar.sh`**: 4.2 paso 4: los tres servicios sanos, `uploads-perms` y `migrate` con 0;
  `schema_migrations` con 000 a 003 y sus sha256 y el log de `migrate` con la adopción; los mismos recuentos; las
  imágenes de antes se sirven; subir, reemplazar y borrar una imagen, también tras `up -d --force-recreate`; las URLs
  nuevas de perfil y de grupo con `API_URL`; la hora de los recordatorios igual que antes.
- [ ] **Step 7: `06-atras.sh`**: 4.3 paso 7 tal cual, tras recrear los contenedores; la app vieja sirve las imágenes
  de antes y las subidas con A; copia (Step 4) y restauración después de volver atrás.
- [ ] **Step 8: `07-restaurar.sh`**: 4.2 paso 6: borrar base y volumen, restaurar desde la copia de antes del corte
  sobre la disposición nueva, `uploads-perms` y `05-comprobar.sh` otra vez.
- [ ] **Step 9**: prueba en seco de los guiones contra el commit de `lavado` tras el 10 (el ensayo real va en 11.3).

### Task 11.2: `docs/despliegue.md` (implementador, commit 1)

- [ ] **Step 1**: escribir 4.4 en castellano y para quien despliega: arranque en local; gate y e2e; despliegue con
  árbol nuevo (4.3 pasos 1 a 6, sin datos del servidor, con `-p olympus-scribe` en cada orden); copia consistente;
  copia semanal del volumen con contenedor auxiliar (4.2 paso 7); vuelta atrás y sus límites (esquema de A, 4.3 paso
  7); restauración seguida de `uploads-perms`; la ruta nueva de los ficheros subidos (`/app/uploads`). Las órdenes
  salen de los guiones de 11.1, no se inventan. Enlace desde el README.
- [ ] **Step 2: comprobación**: cada orden del documento aparece en un guion de 11.1 o en la spec (lista de
  correspondencias en el informe); `format:check` si cubre Markdown.
- [ ] **Step 3: commit**: `docs: despliegue, copia, vuelta atrás y restauración (docs/despliegue.md)`.

### Task 11.3: ensayo (coordinador)

- [ ] **Step 1**: los guiones de 11.1 en orden sobre el commit final de `lavado-a/11-ensayo`, en serie y con
  `inc11/pausa` como en el 9. Cada `.txt` termina en `OK` o en el primer fallo.
- [ ] **Step 2**: `scripts/e2e.sh` sobre el mismo commit (decisión 11).
- [ ] **Step 3**: si el ensayo cambia una orden de `docs/despliegue.md`, el implementador la corrige en un commit
  nuevo y el ensayo vuelve a correr solo desde el guion afectado.

### Task 11.4: aceptación (coordinador)

- [ ] Gate y `gate-compare.sh` contra `A5.inc10` (el 11 solo cambia documentación: mismos tests, todo verde);
  ensayo completo en `OK`; revisión de Codex del 11 (documento y guiones); OK de Nix; merge y línea `A5.inc11`.

---

## Lista de corte de producción (4.3, solo con el OK de Nix y con Nix delante)

No la corre ningún subagente. El coordinador la lleva paso a paso con Nix, que da cada orden en la VM o la autoriza.

- [ ] Fuera de la ventana del cambio de dominio (I-0491) y con `lavado` en el commit aceptado del 11.
- [ ] Paso 1, solo lectura: claves del `.env` (la orden de la spec, que no imprime valores); puertos y override;
  script de copia de la VM con contenedor auxiliar; proyecto `olympus-scribe`, volúmenes e imágenes anotados; la
  versión de postgres en marcha no es mayor que la fijada en 10.4 (si lo es, se para).
- [ ] Paso 2: árbol nuevo, etiquetas `:pre-lavado-a`, `build` en la VM. Después, `bcrypt-check.sh` contra la imagen
  nueva del backend: carga el prebuild de linux-arm64 y valida un hash viejo (pregunta 2). Si falla, se para sin
  haber tocado nada.
- [ ] Pasos 3 y 4: copia consistente `pre-lavado-a-<fecha>` y cambio, como en el ensayo.
- [ ] Paso 5: comprobaciones de la spec, con Nix entrando con su cuenta.
- [ ] Paso 6: `DEPLOYED_COMMIT`. Paso 7 solo si algo falla, igual que en el ensayo.
- [ ] Después: Nix o el deep chat actualizan el procedimiento del vault y el script de copia de la VM con
  `docs/despliegue.md`.

## Seguimientos

- Entran: `SECURITY.md:33` (`react-scripts`, del 8) en 10.8; la subida, reemplazo y borrado tras recrear contenedores
  (el e2e `tras-recrear` solo mira el fichero) en 11.1 Step 6.
- Se quedan en `followups.md`: typecheck del e2e; `engines` de e2e (Node 24) frente al Node 26 de la imagen de
  Playwright; acotar el job `audit` a zod; la redacción "17 pasos".

## Choques con B

- B escribe la CSP en `frontend/security-headers.conf` (decisión 4) y la prueba en el navegador; el test de
  cabeceras del 10 solo comprueba `nosniff` y `Referrer-Policy` y no falla si aparecen más cabeceras.
- Puerto del frontend en el contenedor: 8080 desde el 10. Lo que B escriba contra `frontend:80` (Caddy de prueba,
  tests) usa `frontend:8080`.
- Logs solo por stdout: los tests de B que miren el logger no esperan transportes de fichero.
- `shutdown.ts` y las tareas devueltas por `setupTrashCleanup` y `setupEmailScheduler`: si B añade tareas
  programadas, las registra en `createShutdown`.

## Preguntas para Nix

1. Rama de publicación que documentan CONTRIBUTING, SECURITY y `despliegue.md`: propuesta, `main` después de
   mezclar `lavado`, y hasta entonces "`lavado` en curso".
2. ¿`bcrypt-check.sh` en la VM entre los pasos 2 y 3 de 4.3? Propuesta: sí, es lo único que prueba aarch64 antes
   de parar nada.
3. Política de etiquetas: propuesta, versión exacta en los ficheros y digest en el informe; sin digest en el
   `FROM` para que actualizar sea cambiar una línea.
4. `docs/pending-tasks.md`: ¿se borran las tareas ya hechas y los restos de PM2, o se marcan con el incremento que
   las cerró? Propuesta: borrar los restos y marcar las hechas.
5. Las claves del `.env` del ensayo: propuesta, las seis de 4.3 paso 1 más las de puertos. Si Nix quiere el
   conjunto exacto del servidor (solo nombres), hace falta su OK para leerlos antes del ensayo.
6. "Playwright pasa" en 4.2 paso 4: propuesta, `scripts/e2e.sh` sobre el commit del ensayo y comprobaciones con
   `curl` sobre la pila del ensayo (decisión 11). Apuntar Playwright a la pila del ensayo pide otra configuración.
