# Lavado A5: imágenes, nginx, apagado, logs, limpieza y ensayo (plan de implementación)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Cifras.** Este plan no tiene fase de medición. Lo que dice "se mide en el build" lo mide quien hace la task y lo
> anota en su informe con la orden y la salida.

**Goal:** Dejar en `lavado` los incrementos 10 y 11 del subproyecto A (spec A, sección 5): (10) imagen del backend en
varias etapas con `npm ci --omit=dev` y usuario `node`, servicio `uploads-perms`, frontend con `nginx-unprivileged`
en el 8080, `security-headers.conf`, caché solo para ficheros con hash, gzip, `server_tokens off`, etiquetas de
imagen fijadas, logs solo por stdout con límite en compose, apagado ordenado, fuera los restos de PM2 y ts-node y la
documentación corregida (filas K-55, K-83, K-89, K-92, K-127, K-128, K-133 y K-77, K-119, K-121, K-126, K-134);
(11) el ensayo local de 4.2 con datos de prueba, con la recuperación de la spec B 8 en vez de la vuelta atrás de
A, y `docs/despliegue.md` (4.4). No hay despliegue a producción en este plan: Nix decidió un solo despliegue, después
de B, con el procedimiento de B (decisión `a5_single_deployment_2026_12_16` en `decisions.json`).

**Architecture:** Dos ramas desde `lavado`, una tras otra: `lavado-a/10-imagenes` y, tras su merge,
`lavado-a/11-ensayo`. La aceptación es la cadena de siempre: `gate-run-locked.sh` con el `scripts/gate.sh` del
candidato y la regla "todo verde", `gate-compare.sh` contra la última línea de `accepted.tsv`, `scripts/e2e.sh` y la
pila de A2 con una comprobación nueva, `stack-check-a5.sh`. El ensayo del 11 lo corre el coordinador con guiones
propios en la carpeta de evidencia; el implementador escribe `docs/despliegue.md` con lo que el ensayo deja probado.

**Tech Stack:** `node:24` para npm y gate (como en A4); en los Dockerfiles, `node:24.<x>.<y>-alpine<z>` y
`nginxinc/nginx-unprivileged:<v>-alpine<z>`; `postgres:16.<x>-alpine<z>`. Las etiquetas exactas se miden en el build.
Sin QEMU en este anfitrión: aarch64 se comprueba solo en la VM, en el corte de B.

---

## Global Constraints

- Una rama por incremento; gate, pila, e2e, revisión de Codex y OK de Nix antes de cada merge (spec 4.1 y 5). Sin
  push salvo que Nix lo pida.
- Copia de trabajo: `.claude/worktrees/lavado-a`, con un solo dueño, el implementador. El coordinador corre gate,
  pila, e2e y ensayo sobre un `git archive` del commit candidato, nunca sobre la copia.
- npm solo en `node:24`, en contenedor, como el usuario del host y con la fecha fija de A4
  (`npm_config_before=2026-12-14T11:17:30Z`). El 10 no añade ni actualiza dependencias: los dos `package-lock.json`
  no cambian (los `package.json` sí pueden: 10.7 cambia `start`). Si un commit necesita tocar un lock, se para.
- `docker compose config` solo sobre un `git archive` en un directorio temporal y con `--env-file` sintético, como
  `ci.yml:76`; nunca en la copia de trabajo, donde compose leería un `.env` real:
  `T=$(mktemp -d); git archive HEAD | tar -x -C "$T"; docker compose -p a5cfg --project-directory "$T" --env-file "$T/.env.ci" -f "$T/docker-compose.yml" config -q`.
- Cada commit tiene su comprobación propia (rojo una vez y verde una vez donde hay rojo). Las suites completas y el
  e2e corren una vez por SHA: el coordinador anota cada ejecución en `05-impl-a/inc10/e2e-por-sha.tsv` (SHA, rc,
  fecha) y no repite una SHA con rc 0. Si el merge es fast-forward, la SHA final ya está cubierta; si no, una
  ejecución más sobre el commit de merge.
- Contenedores: solo los que arranca cada uno, con `--rm` y nombre propio; `docker ps` antes de levantar. No se toca
  `velxio` ni nada que no se haya arrancado.
- Producción, el servidor y el `.env` del servidor no se tocan; no se lee ningún `.env` real. La pila usa
  `05-impl-a/a2/env-prueba-5`; e2e y `config` usan `.env.ci`; el ensayo usa un `.env` sintético del coordinador.
- Cambios de comportamiento para el usuario: solo los que lista la spec (sección 8). Lo demás va a C.
- Commits en castellano con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Nunca se añade `.beads`.

## Decisiones de este plan (para la revisión de Codex y el OK de Nix)

1. **Backend en tres etapas** (bloque en 10.2). `builder` (`npm ci`, `npm run build`), `deps` (solo `package*.json`
   y `npm ci --omit=dev`) y `runner` (`dist`, `migrations`, `package.json` y el `node_modules` de `deps`). Todo lo
   copiado queda de root y solo lectura para `node`; `USER node` antes del `CMD`. La única carpeta de `node` es
   `/app/uploads`, creada vacía, para que un volumen nuevo nazca con ese dueño. Las subcarpetas las crea la app al
   arrancar (`config/uploads.ts:19`). Endurecer `/tmp` y `/home/node` (sistema de ficheros de solo lectura) queda
   fuera: Codex lo da por aplazable.
2. **`uploads-perms`** (spec 3.1): servicio de un solo uso con la imagen del backend, `user: "0:0"`,
   `entrypoint: ["chown", "-R", "node:node", "/app/uploads"]`, el mismo volumen, sin puertos, `network_mode: none` y
   `restart: "no"`. `backend.depends_on` añade
   `uploads-perms: {condition: service_completed_successfully}`; `migrate` no lo necesita (no escribe ficheros).
3. **Frontend con `nginxinc/nginx-unprivileged`** en el 8080 del contenedor: `EXPOSE 8080`, healthcheck a
   `127.0.0.1:8080`, compose `${FRONTEND_BIND:-127.0.0.1}:${FRONTEND_PORT:-8080}:8080` (el host sigue en el 8080) y
   `e2e/Caddyfile` a `frontend:8080`. Que la imagen trae `wget` se mide en el build.
4. **`security-headers.conf`** en `/etc/nginx/security-headers.conf` (fuera de `conf.d/`), con
   `add_header X-Content-Type-Options "nosniff" always;` y
   `add_header Referrer-Policy "strict-origin-when-cross-origin" always;`. Se incluye en `server` y en cada `location`
   con su propio `add_header` (un `add_header` en una `location` anula los heredados). B escribe ahí la CSP.
5. **K-127.** `location /assets/` (lo único con hash que genera Vite) con `try_files $uri =404`, `expires 1y` y
   `add_header Cache-Control "public, immutable"` sin `always`, para que un 404 de `/assets/` no salga cacheable;
   `location = /index.html` con `no-cache`; el resto de `public/` sin cabecera de caché propia. `gzip on` para js,
   css, svg, json y html; `server_tokens off`. Una ruta desconocida fuera de `/assets/` sigue devolviendo la SPA
   con 200 (`nginx.conf:9`), que es lo que quiere el enrutado del cliente.
6. **Etiquetas fijadas (K-92)**: versión exacta de la imagen y de Alpine en los dos Dockerfiles y en compose
   (postgres); en `docker-compose.e2e.yml`, las de Caddy y Mailpit si no lo están. Etiqueta, no digest; el digest de
   cada una va al informe (pregunta 3). Que la de postgres no sea menor que la de producción se comprueba en el
   corte de B (sección "Producción").
7. **Logs (K-89).** `config/logger.ts` deja los transportes `File` (en producción escriben en `/app/logs`, que `node`
   ya no puede crear) y solo usa `Console`, en JSON en producción. Compose limita los logs de todos los servicios con
   `x-logging: &logging {driver: json-file, options: {max-size: "10m", max-file: "3"}}` y `logging: *logging`.
8. **Apagado (K-128).** `shutdown` sale de `index.ts` a `src/utils/shutdown.ts`, con sus piezas inyectadas:
   - ignora una segunda señal;
   - para las tres tareas: el intervalo `cleanupIntervalId` (`index.ts:75`), el `Job` de `setupTrashCleanup`
     (`cancel()`) y el intervalo de `setupEmailScheduler`; las dos funciones pasan a devolver su manejador y una
     forma de saber si hay una ejecución en curso (la promesa de la ejecución actual, o `null`);
   - llama a `server.close()` y espera a la vez su callback y las ejecuciones en curso, con un plazo de 5 s;
   - si el plazo vence: `server.closeAllConnections()`, log `apagado forzado` con lo que quedaba, y el resultado
     pasa a forzado;
   - cierra el pool con el `closeWithin` que ya existe (`utils/dbHealth.ts:120`, `POOL_END_TIMEOUT_MS` 5 s);
   - sale con 0 si todo terminó a tiempo; con 1 si fue forzado o el pool no cerró, y el log dice cuál.
   5 s más 5 s caben en `stop_grace_period: 15s`, que compose pone en `backend`. Un cierre forzado no garantiza que
   los manejadores cortados terminen antes del pool: por eso sale con 1 y queda visible.
9. **Restos de PM2 y ts-node (K-133).** Fuera `backend/start.sh`, `start-backend.js`, `prepare-resources.js` y
   `database.js` (el pool compilado viejo; `src` importa `./database`, el `.ts`). `backend/tsconfig.json:13` deja de
   incluirlos. `npm start` pasa a `node dist/index.js`. `migrate*` siguen con ts-node, que sigue en `devDependencies`.
10. **Documentación (K-77, K-119, K-121, K-126, K-134)**: solo despliegue, ramas y herramientas; lista de líneas en
    "Ficheros". La rama de publicación depende de la pregunta 1.
11. **Ensayo (11)**, con nombres que no pueden chocar con producción: proyectos `a5ensayo`, `a5ensayo-rec`,
    `a5ensayo-res1` y `a5ensayo-res2`; un override `nombres.yml` con `container_name: !reset null` en cada
    servicio, en el árbol viejo y en el nuevo (como `docker-compose.e2e.yml`); volúmenes, redes e imágenes con el
    prefijo del proyecto. Nunca `-p olympus-scribe` ni `olympus_scribe_*`. Cada recurso creado se anota en
    `recursos.txt` y la limpieza borra solo esos. Es la única diferencia con las órdenes de producción, y el
    informe la dice.
12. **Recuperación, no vuelta atrás.** `lavado` ya tiene las migraciones 004 y 005 de B (`runner.ts:264` aplica todas
    las pendientes; `005_comparticion_privada.sql:21` borra concesiones). La vuelta atrás de A (4.3 paso 7: imágenes
    viejas sobre los mismos volúmenes) no vale, como dice la propia spec A en ese paso. Vale la de la spec B 8:
    parar API y tareas, guardar el estado fallido en privado y restaurar la copia previa en volúmenes limpios,
    aislada del tráfico; el código viejo no se reabre. El 11 la ensaya en local.

## Hechos comprobados al escribir el plan (en ecfb382, A4.inc9)

Ya hecho, fuera de este plan: K-50; K-52 y K-88; K-46, K-90 y K-19; `name: olympus-scribe`, `TZ`, `PGTZ` y
`.dockerignore`; `tsconfig.build.json`; `postbuild` de las plantillas; `.nvmrc` y `engines`; `frontend/README.md`;
`LOG_LEVEL` validado (`env.ts:91`). K-126: el README de migraciones no nombra ningún rol (el implementador lo
confirma con grep y no lo toca). Codex confirmó esta lista contra el código y el gate.

Pendiente, con su sitio: el Dockerfile del backend copia el `node_modules` del builder, corre como root y hace
`mkdir` de las subcarpetas; el del frontend usa `nginx:alpine` sin fijar y el 80; `nginx.conf` cachea un año
cualquier js, css, imagen o fuente y no tiene 404 propio; `:80` aparece solo en `docker-compose.yml:129` y `:134`,
`frontend/nginx.conf:2`, `frontend/Dockerfile:23` y `e2e/Caddyfile:8`; `index.ts:87-103` limpia solo
`cleanupIntervalId`, no espera a `server.close` ni para el `Job` ni el intervalo del correo.
`tsconfig.build.json` excluye solo `src/**/__tests__/**`: todo test nuevo va en `backend/src/__tests__/`.
Ningún API borra un fichero de `note-images` (`noteLifecycle.ts:37` borra filas); el reemplazo de la foto de perfil
sí borra la anterior (`accountController.ts:43-55`, ruta `/upload-profile-image`). Toda petición a `/api` lleva
`X-Requested-With` (`requireXRequestedWith`, también en f937880).

## Ficheros

| Fichero | Task |
|---|---|
| `backend/Dockerfile`, `docker-compose.yml` (`uploads-perms`, `depends_on`) | 10.2 |
| `frontend/Dockerfile`, `frontend/nginx.conf`, `frontend/security-headers.conf` (nuevo), `docker-compose.yml` (frontend), `e2e/Caddyfile`, `e2e/tests/cabeceras.spec.ts` (nuevo) | 10.3 |
| `backend/Dockerfile`, `frontend/Dockerfile`, `docker-compose.yml`, `docker-compose.e2e.yml` (etiquetas) | 10.4 |
| `backend/src/config/logger.ts`, sus tests, `docker-compose.yml` (`logging`) | 10.5 |
| `backend/src/utils/shutdown.ts` (nuevo), `backend/src/__tests__/shutdown.test.ts` (nuevo), `backend/src/index.ts`, `utils/cleanupTasks.ts`, `utils/emailTasks.ts`, `docker-compose.yml` (`stop_grace_period`) | 10.6 |
| `backend/start.sh`, `start-backend.js`, `prepare-resources.js`, `database.js` (fuera), `backend/tsconfig.json`, `backend/package.json` (`start`) | 10.7 |
| `README.md` (228-236), `CONTRIBUTING.md` (28, 31, 40), `SECURITY.md` (7, 33), `docs/architecture.md` (63-64, 163, 469-471, 521-522), `docs/documentation.md` (65, 94-95, 456), `docs/pending-tasks.md` (230, 351-358) | 10.8 |
| `docs/despliegue.md` (nuevo), enlace desde `README.md` | 11.2 |
| Evidencia: `05-impl-a/inc10/` (`stack-check-a5.sh`, `aceptacion-10.sh`, `e2e-por-sha.tsv`), `05-impl-a/inc11/ensayo/` | 10.1, 11.1 |

Los números de línea son de ecfb382; el implementador los vuelve a buscar con grep.

## Preparación común (implementador, al empezar cada incremento)

Como en A4 (plan del 7 de diciembre, "Preparación común"), con estos cambios: rama `lavado-a/10-imagenes` o
`lavado-a/11-ensayo` desde `lavado`; el guion de ayudas se llama `a5.sh` y conserva `npm24`, `jb` y `jf`; `sha`
calcula solo el sha256 de `backend/package-lock.json` y `frontend/package-lock.json`, debe dar lo mismo que en
ecfb382 y no cambiar en todo el 10 ni en el 11. `docker ps` antes de cada `docker build` o `docker run`; cada imagen
de prueba lleva la etiqueta `a5-<servicio>:<commit corto>` y se borra al final de la task.

---

## Incremento 10: imágenes, nginx, apagado, logs y limpieza (`lavado-a/10-imagenes`)

### Task 10.1: la cadena de aceptación (coordinador, antes del implementador)

- [ ] **Step 1**: `05-impl-a/inc10/stack-check-a5.sh`, copia de `inc7-plan/mediciones/stack-check-a4.sh` con:
  - `127.0.0.1:18080->8080/tcp` en vez de `->80/tcp`;
  - el chequeo "sin plantillas no arranca" con `--user 0:0` en su `run` (bajo `node`, `mv dist/templates` falla);
  - `uploads-perms` terminado con 0 (`ps -a --format '{{.State}} {{.ExitCode}}'`);
  - `exec backend id -un` da `node`; `exec backend sh -c 'test -w /app/dist'` falla; `/app/logs` no existe;
  - el fichero subido en la pila es de `node` (`stat -c %U`); `exec frontend id -u` no es 0;
  - cabeceras con `curl -sI` en `/`, `/notes`, un `/assets/*.js` sacado de `index.html` y un fichero de `public/` sin
    hash: `nosniff` y `Referrer-Policy` en los cuatro; `immutable` solo en el de `/assets/`; `no-cache` en `/`;
    `Content-Encoding: gzip` en el js con `Accept-Encoding: gzip`; `Server: nginx` sin versión;
  - 404 real: `curl -s -o /dev/null -w '%{http_code}' .../assets/no-existe-a5.js` da 404, y su `curl -sI` tiene
    `nosniff` y `Referrer-Policy` y no tiene `immutable` ni `Expires`. `/no-existe-a5` da 200 con la SPA (anotado);
  - `docker inspect` del backend muestra `max-size` 10m y `max-file` 3;
  - apagado con una petición activa que necesita PostgreSQL: en segundo plano,
    `psql -c "BEGIN; LOCK TABLE notes IN ACCESS EXCLUSIVE MODE; SELECT pg_sleep(3); COMMIT;"` dentro de `postgres`;
    después un `curl` con token a `GET /api/notes` en segundo plano (se queda esperando el bloqueo); después
    `stop backend`. Expected: el `curl` recibe 200; el contenedor sale con 0 (no 137 ni 1) en menos de 15 s; el log
    tiene "Servidor HTTP cerrado" antes de "Pool de PostgreSQL cerrado" y no tiene `apagado forzado`. Las pausas
    entre las tres órdenes se miden en el build.
- [ ] **Step 2**: el caso que importa en producción, un volumen con ficheros de root. Antes del primer `up`, un
  contenedor auxiliar (`--rm`, la imagen del backend, `--user 0:0`) copia `pixel.png` a
  `profile-images/viejo.png` en el volumen de la pila. Después del `up`: `stat -c %U` da `node` (lo hizo
  `uploads-perms`); `psql` pone ese fichero como `users.profile_image` del usuario de prueba (el formato del valor se
  toma de `accountController.ts`, se mide en el build); `POST /api/account/upload-profile-image` con otra imagen da
  200; `viejo.png` ya no existe y el nuevo es de `node`.
- [ ] **Step 3**: `05-impl-a/inc10/aceptacion-10.sh`, copia de `inc9/aceptacion-9.sh` que llama a
  `stack-check-a5.sh` y mira `inc10/pausa`, con dos arreglos: guarda `e2e_rc` y `stack_rc` (la línea 41 de la copia
  pierde el código) y termina con `exit 1` si alguno no es 0; antes del e2e mira `e2e-por-sha.tsv` y no lo corre si
  esa SHA ya tiene rc 0, y después añade su línea. El override de nombres no cambia: `-p a4plan-pila` ya da nombre
  propio a `uploads-perms`.
- [ ] **Step 4**: prueba en seco sobre ecfb382 (solo la pila, sin e2e): `stack-check-a5.sh` falla justo en los
  chequeos nuevos y pasa en los viejos. Se guarda como `inc10/seco-ecfb382.txt`.

### Task 10.2: backend en tres etapas y `uploads-perms` (commit 1)

- [ ] **Step 1: rojo**: `docker build -t a5-backend:rojo backend` y
  `docker run --rm --entrypoint id a5-backend:rojo -un` da `root`; `ls node_modules | grep -c jest` da más de 0.
- [ ] **Step 2**: Dockerfile según la decisión 1, con estas etapas (lo demás, `EXPOSE`, `HEALTHCHECK` y `ENV
  UPLOADS_DIR`, como hoy):

  ```dockerfile
  # etiqueta exacta en 10.4 (Dockerfile no admite comentarios al final de una instrucción)
  FROM node:24-alpine AS builder
  WORKDIR /app
  COPY package*.json ./
  RUN npm ci
  COPY . .
  RUN npm run build

  FROM node:24-alpine AS deps
  WORKDIR /app
  COPY package*.json ./
  RUN npm ci --omit=dev

  FROM node:24-alpine AS runner
  WORKDIR /app
  ENV NODE_ENV=production
  COPY --from=deps /app/node_modules ./node_modules
  COPY --from=builder /app/dist ./dist
  COPY --from=builder /app/migrations ./migrations
  COPY --from=builder /app/package.json ./
  RUN install -d -o node -g node /app/uploads
  USER node
  CMD ["node", "dist/index.js"]
  ```

  Si `npm ci --omit=dev` en Alpine necesita compilar `bcrypt` (sin prebuild para musl), la etapa `deps` añade las
  herramientas de compilación; se mide en el build. Compose según la decisión 2.
- [ ] **Step 3: verde**: build nuevo. `id -un` da `node`; ninguna devDependency en `node_modules` (lista sacada de
  `package.json` con `node -e`, cero presentes); `node -e "require('bcrypt')"` corre dentro de la imagen;
  `stat -c %U /app/uploads` da `node`; `config -q` (orden de "Global Constraints") sin error, y el mismo `config`
  sin `-q` muestra `uploads-perms` y el `depends_on`. Tamaño antes y después: se mide en el build (informativo).
- [ ] **Step 4: commit**: `build(docker): backend en tres etapas con usuario node y servicio uploads-perms`.

### Task 10.3: nginx sin privilegios, cabeceras, caché y gzip (commit 2)

- [ ] **Step 1: rojo**: `e2e/tests/cabeceras.spec.ts`, con el `request` de Playwright contra el origen del e2e
  (`https://localhost:18443`), comprueba lo mismo que el Step 1 de 10.1 en cabeceras, caché y el 404 de `/assets/`
  (no el `Server`, que Caddy puede cambiar). Rojo: una sola vez, `scripts/e2e.sh` sobre el árbol con el test y sin
  el cambio de nginx; se anota qué falla.
- [ ] **Step 2**: `frontend/Dockerfile`: runner `FROM nginxinc/nginx-unprivileged:alpine` (etiqueta en 10.4),
  `COPY nginx.conf /etc/nginx/conf.d/default.conf`,
  `COPY security-headers.conf /etc/nginx/security-headers.conf`, `EXPOSE 8080` y healthcheck a `127.0.0.1:8080`.
  `nginx.conf`: `listen 8080;`, `server_tokens off;`, `gzip` (decisión 5),
  `include /etc/nginx/security-headers.conf;` en `server`, en `location /assets/` y en `location = /index.html`, y:

  ```nginx
  location /assets/ {
      try_files $uri =404;
      expires 1y;
      add_header Cache-Control "public, immutable";
      include /etc/nginx/security-headers.conf;
  }
  ```

  Compose del frontend y `e2e/Caddyfile` a 8080.
- [ ] **Step 3: verde**, sin e2e (el e2e verde lo corre el coordinador una vez, en 10.10): `docker build` y
  `docker run --rm --entrypoint nginx a5-frontend:<c> -t` dice `syntax is ok`; un contenedor
  `docker run -d --rm --name a5-frontend-<c> -p 127.0.0.1:18081:8080 a5-frontend:<c>` y `curl` de las mismas
  comprobaciones de cabeceras, caché, gzip y 404 de 10.1 contra `127.0.0.1:18081`, en verde; `docker stop` del
  contenedor. `grep -rn ':80\b' docker-compose*.yml frontend e2e/Caddyfile` sin resultados.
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
  `config` (orden de "Global Constraints", sin `-q`) muestra `logging` en los cinco servicios.
- [ ] **Step 4: commit**: `fix(logs): el backend registra solo por stdout y compose limita los logs`.

### Task 10.6: apagado ordenado (commit 5)

- [ ] **Step 1: rojo**: `backend/src/__tests__/shutdown.test.ts`, con dobles de `server`, `pool`, tareas, `logger` y
  `exit` y temporizadores falsos de Jest:
  - (a) con una petición activa (una promesa pendiente que hace `pool.query` y resuelve a los 2 s, y el callback de
    `server.close` que llega solo después), `pool.end` no se llama antes de que la petición termine y llegue el
    callback; `exit(0)`;
  - (b) si la petición no termina en 5 s: `closeAllConnections`, log `apagado forzado`, después `pool.end` y
    `exit(1)`;
  - (c) las tres tareas se paran, y una ejecución de tarea en curso se espera igual que la petición;
  - (d) una segunda señal no hace nada;
  - (e) `exit(1)` si el pool no cierra a tiempo.
  Rojo: el módulo no existe.
- [ ] **Step 2**: decisión 8. `index.ts` solo arma `createShutdown(...)` con las tres tareas y engancha `SIGTERM` y
  `SIGINT`.
- [ ] **Step 3: verde**: el test pasa; `jb npm run build` y `ls dist/__tests__` no existe (el test no entra en
  `dist`). La prueba real con petición activa es la de 10.1 Step 1.
- [ ] **Step 4: commit**: `fix(apagado): parar las tres tareas, esperar peticiones y tareas en curso y cerrar el pool al final`.

### Task 10.7: fuera los restos de PM2 y ts-node (commit 6)

- [ ] **Step 1**: `git grep -n -e start.sh -e start-backend -e prepare-resources -e 'database\.js'` para saber quién
  los nombra; solo deben salir docs, ellos mismos y `backend/tsconfig.json`. Si sale código o CI, se para.
- [ ] **Step 2**: decisión 9.
- [ ] **Step 3: comprobación**: `jb npx tsc --noEmit -p tsconfig.json` y `jb npm run build` pasan; `sha` sin cambios
  (solo cambió `package.json`); `git grep` del Step 1 solo deja líneas de documentación, que arregla 10.8.
- [ ] **Step 4: commit**: `chore(backend): fuera start.sh, start-backend.js, prepare-resources.js y database.js; npm start usa dist`.

### Task 10.8: documentación (commit 7)

- [ ] **Step 1**: corregir lo listado en "Ficheros", sin reescribir lo demás:
  - README: compose levanta la app entera (postgres, `uploads-perms`, `migrate`, backend, frontend en
    `127.0.0.1:8080`); el enlace a `docs/despliegue.md` se añade en 11.2;
  - CONTRIBUTING: rama de trabajo y de publicación (pregunta 1); `npm start` sirve `dist`, `npm run dev` es nodemon;
  - SECURITY: rama con soporte (pregunta 1); fuera `react-scripts`;
  - `architecture.md` y `documentation.md`: PM2, ts-node en producción, `UPLOAD_DIR`, `MAX_FILE_SIZE`, `DEBUG` y el
    puerto 80;
  - `pending-tasks.md`: según la pregunta 4.
- [ ] **Step 2: comprobación**: `git grep -n -i -e pm2 -e 'ts-node src/index' -e UPLOAD_DIR -e MAX_FILE_SIZE -e
  react-scripts -e start-backend -- ':!docs/superpowers'` sin resultados, salvo los que el informe justifique uno a
  uno; `npm run format:check` de la raíz pasa si cubre Markdown (se mide en el build).
- [ ] **Step 3: commit**: `docs: despliegue, ramas y herramientas al día`.

### Task 10.9: comprobación final (implementador)

- [ ] Sin cambios sin commit; `sha` igual a la de ecfb382. El implementador no corre e2e en verde. Informe de 200 a
  500 palabras en `05-impl-a/inc10/informe-implementador.md`: commits, rojo y verde de cada uno con su commit, lo
  medido (etiquetas y digests, uid de nginx, tamaños, `wget`, herramientas de `bcrypt`) y lo que queda.

### Task 10.10: aceptación (coordinador)

- [ ] **Step 1: gate**: `gate-run-locked.sh` sobre el commit final; `gate-compare.sh` contra ecfb382 (A4.inc9).
  Expected: `acceptable`, ningún paso con exit distinto de 0, ningún test perdido; nuevos los de logger y apagado.
- [ ] **Step 2**: `aceptacion-10.sh <commit>`: e2e (una vez para esa SHA, con cabeceras) y `STACK OK` de
  `stack-check-a5.sh` con el volumen de root de 10.1 Step 2; el guion sale con 0.
- [ ] **Step 3**: `bcrypt-check.sh` contra la imagen del backend del candidato, en amd64; aarch64 queda para la VM.
- [ ] **Step 4**: revisión de Codex del 10 (avisar antes a la sesión de I-0495 por el registro de Codex), con sus
  hallazgos cerrados; OK de Nix; merge a `lavado` (e2e del merge solo si no es fast-forward) y línea `A5.inc10` en
  `accepted.tsv`.

---

## Incremento 11: ensayo y `docs/despliegue.md` (`lavado-a/11-ensayo`)

### Task 11.1: guiones del ensayo (coordinador)

En `05-impl-a/inc11/ensayo/`, uno por paso, cada uno con salida a su `.txt` y parada en el primer fallo. Todos usan
una función `dc` que pone siempre `-p <proyecto>`, `--env-file trabajo/env-ensayo` y los `-f` del árbol, y se niega si
el proyecto no empieza por `a5ensayo`. Árboles, copias y certificados viven en `ensayo/trabajo/`.

- [ ] **Step 1: `00-inventario.sh`**: guarda `antes-{ps,vol,net,img}.txt` (`docker ps -a`, `volume ls`,
  `network ls`, `image ls`, solo nombres). Se para si existe algo que empiece por `a5ensayo` o si están ocupados los
  puertos 15432, 13001, 18080 y 18025 (`ss -ltn`). Cada guion siguiente añade a `recursos.txt` una línea
  `<tipo> <nombre>` por recurso que crea (contenedores, volúmenes y redes salen de
  `docker ... ls --filter label=com.docker.compose.project=<proyecto>`; imágenes, de la diferencia con
  `antes-img.txt`).
- [ ] **Step 2: `01-viejo.sh`**: el árbol viejo, que `git archive` no trae completo:
  - `git archive f937880 | tar -x -C trabajo/olympus-scribe`;
  - `cp 01-audit/live/local-override.yml trabajo/olympus-scribe/docker-compose.override.yml` y
    `cp 01-audit/live/Dockerfile.audit trabajo/olympus-scribe/backend/` (el override lo pide en su línea 16);
  - certificados de usar y tirar en `trabajo/olympus-scribe/pg-tls/` (el override los monta en las líneas 11, 12,
    27, 40 y 41):
    `openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=a5ensayo-ca -keyout ca.key -out ca.crt`; para
    `server` (CN y SAN `postgres`) y para `smtp.gmail.com`, `openssl req -newkey rsa:2048 -nodes -subj /CN=<n>
    -keyout <f>.key -out <f>.csr` y `openssl x509 -req -in <f>.csr -CA ca.crt -CAkey ca.key -CAcreateserial
    -days 2 -extfile <(printf 'subjectAltName=DNS:<n>') -out <f>.crt`. Dueño y modo de `server.key` que acepta
    postgres por un montaje de solo lectura: se mide en el build;
  - `nombres.yml` (decisión 11) y `trabajo/env-ensayo` sintético (pregunta 5);
  - `dc up -d --build` con `-f docker-compose.yml -f docker-compose.override.yml -f nombres.yml`, y
    `/api/health` 200 en `127.0.0.1:13001`.
- [ ] **Step 3: `02-poblar.sh`**: por la API de f937880 en `127.0.0.1:13001`, con `curl -sf` y
  `-H 'X-Requested-With: XMLHttpRequest'`: `POST /api/auth/register` y `/api/auth/login` de tres usuarios; notas con
  imagen (`POST /api/notes/upload-image`, campo `image`, y `POST /api/notes`); foto de perfil
  (`POST /api/account/upload-profile-image`); grupos con notas e imagen (`/api/groups`,
  `/api/groups/notes/upload-image`); recordatorios; una nota compartida y otra compartida y en la papelera (la que
  005 debe quitar). Si el registro pide verificar el correo, se usa el Mailpit en `127.0.0.1:18025`; se mide en el
  build. Guarda `recuentos-antes.txt` (filas por tabla con `psql`) y `ficheros-antes.txt` (`sha256sum` de todo el
  volumen, desde un contenedor auxiliar de solo lectura).
- [ ] **Step 4: `03-copia.sh <proyecto> <momento>`**: 4.2 paso 2, en `trabajo/copias/<momento>/`:
  `dc stop backend`;
  `dc exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > db.dump` y
  `pg_restore -l db.dump` (desde la imagen de postgres) sin error;
  `docker run --rm -v <proyecto>_uploads_data:/data:ro alpine tar -C /data -cf - . > uploads.tar` y
  `tar -tf uploads.tar` sin error. Momentos: `antes-del-corte`, `despues-del-corte`, `tras-recuperacion`.
- [ ] **Step 5: `04-corte.sh <commit> [--abortar]`**: 4.3 pasos 2 a 4 en `trabajo/`, con `-p a5ensayo`:
  `docker tag a5ensayo-backend a5ensayo-backend:pre-lavado-a` (y frontend); `git archive <commit>` a
  `olympus-scribe.next` con `env-ensayo` y `nombres.yml`, sin override; `dc build` en el árbol nuevo;
  `03-copia.sh a5ensayo antes-del-corte`. Con `--abortar` se para aquí: `dc start backend` en el árbol viejo,
  `/api/health` 200 y salida (4.3 paso 3, ensayado una vez antes del corte real). Sin `--abortar`: `dc down` en el
  árbol viejo (sin `-v`), los dos `mv` de 4.3 paso 4 y `dc up -d` en el nuevo.
- [ ] **Step 6: `05-comprobar.sh <proyecto>`**: 4.2 paso 4 con el esquema de `lavado`: los tres servicios sanos,
  `uploads-perms` y `migrate` con 0; `schema_migrations` con 000 a 003 adoptadas (sha256 y log de `migrate`) y 004 y
  005 aplicadas; los mismos recuentos salvo lo que 004 y 005 cambian a propósito (la concesión de la nota en la
  papelera, `005:21`); si 004 o 005 se niegan con los datos del ensayo, se para y se anota (es terreno del preflight
  de B, spec B 5); las imágenes de antes se sirven; subir, reemplazar y borrar una imagen, también tras
  `dc up -d --force-recreate`; URLs de perfil y de grupo con `API_URL`; la hora de los recordatorios igual que antes.
- [ ] **Step 7: `06-recuperar.sh`**: la recuperación de la spec B 8 (decisión 12), tras un fallo simulado después de
  recrear los contenedores:
  - antes del fallo, con `05-comprobar.sh a5ensayo` en verde: `03-copia.sh a5ensayo despues-del-corte` (la copia que
    restaura el Step 8);
  - `dc stop backend frontend` en `a5ensayo` (API y tareas programadas, que corren en el backend);
  - estado fallido en privado: `install -d -m 700 trabajo/fallido` y `03-copia.sh a5ensayo fallido` dentro; `dc down`
    sin `-v`: los volúmenes fallidos se quedan para diagnóstico;
  - restauración en volúmenes limpios y aislada, en el proyecto `a5ensayo-rec`: `dc up -d postgres` (sin puertos
    publicados), `dc exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --exit-on-error'
    < copias/antes-del-corte/db.dump`,
    `docker run --rm -i -v a5ensayo-rec_uploads_data:/data alpine tar -C /data -xf - < copias/antes-del-corte/uploads.tar`
    y `dc run --rm uploads-perms`;
  - lo restaurado coincide con `recuentos-antes.txt` y `ficheros-antes.txt`; el código viejo no se arranca;
  - reabrir es volver a aplicar el corte: `dc up -d` del árbol nuevo en `a5ensayo-rec`, `05-comprobar.sh
    a5ensayo-rec` y `03-copia.sh a5ensayo-rec tras-recuperacion`;
  - `dc down` sin `-v` en `a5ensayo-rec`, para liberar su puerto antes del Step 8 (sus volúmenes quedan en
    `recursos.txt` para `99-limpiar.sh`).
- [ ] **Step 8: `07-restaurar.sh <momento>`**: 4.2 pasos 6 y 7: restaura `despues-del-corte` en `a5ensayo-res1` y
  `tras-recuperacion` en `a5ensayo-res2`, de uno en uno, con las órdenes de restauración del Step 7,
  `uploads-perms`, `dc up -d` y `05-comprobar.sh`; `dc down` sin `-v` antes del siguiente.
- [ ] **Step 9: `99-limpiar.sh`**: recorre `recursos.txt` y borra cada recurso por su nombre exacto
  (`docker rm -f`, `volume rm`, `network rm`, `image rm`), negándose a borrar uno que esté en `antes-*.txt` o no
  empiece por `a5ensayo`; después `rm -rf ensayo/trabajo`. Nunca `down -v` ni `prune`. Al final, `docker ps -a`,
  `volume ls` y `image ls` comparados con `antes-*.txt`: sin diferencias.
- [ ] **Step 10**: prueba en seco de los guiones contra el commit de `lavado` tras el 10 (el ensayo real va en 11.3),
  con `99-limpiar.sh` al final.

### Task 11.2: `docs/despliegue.md` (implementador, commit 1)

- [ ] **Step 1**: escribir 4.4 en castellano y para quien despliega: arranque en local; gate y e2e; árbol nuevo e
  imágenes etiquetadas (4.3 pasos 1 y 2, sin datos del servidor, con `-p olympus-scribe` en cada orden); copia
  consistente; copia semanal del volumen con contenedor auxiliar (4.2 paso 7); restauración en volúmenes limpios
  seguida de `uploads-perms`; la ruta nueva de los ficheros subidos (`/app/uploads`). El corte de producción y su
  recuperación son los de B: el documento dice que no hay vuelta atrás a imágenes viejas con el esquema de B y
  remite a la spec B 5 y 8 sin copiar sus pasos (B completa esa parte, spec B 8). Las órdenes salen de los guiones
  de 11.1, no se inventan. Enlace desde el README.
- [ ] **Step 2: comprobación**: cada orden del documento aparece en un guion de 11.1 o en la spec (lista de
  correspondencias en el informe); `format:check` si cubre Markdown.
- [ ] **Step 3: commit**: `docs: despliegue, copia y restauración en volúmenes limpios (docs/despliegue.md)`.

### Task 11.3: ensayo (coordinador)

- [ ] **Step 1**: los guiones de 11.1 en orden (`04-corte.sh --abortar` antes del corte real) sobre el commit final
  de `lavado-a/11-ensayo`, en serie y con `inc11/pausa` como en el 9. Cada `.txt` termina en `OK` o en el primer
  fallo; `99-limpiar.sh` corre también tras un fallo.
- [ ] **Step 2**: `scripts/e2e.sh` una vez sobre el mismo commit, anotado en `e2e-por-sha.tsv` (pregunta 6).
- [ ] **Step 3**: si el ensayo cambia una orden de `docs/despliegue.md`, el implementador la corrige en un commit
  nuevo y el ensayo vuelve a correr solo desde el guion afectado.

### Task 11.4: aceptación (coordinador)

- [ ] Gate y `gate-compare.sh` contra `A5.inc10` (el 11 solo cambia documentación: mismos tests, todo verde); e2e
  ya anotado para esa SHA en 11.3; ensayo completo en `OK` y limpieza sin diferencias; revisión de Codex del 11
  (documento y guiones); OK de Nix; merge y línea `A5.inc11`.

---

## Producción: aplazada al corte de B

Decisión de Nix (`a5_single_deployment_2026_12_16`): un solo despliegue, cuando B termine, con el procedimiento
completo de B (spec B 5, preflight; spec B 8, nuevo inicio de sesión para todos, pausa de solo lectura, copia con el
procedimiento de A y recuperación por restauración). Este plan no tiene lista de corte. Lo que A aporta a ese corte,
para que B lo incluya en su lista:

- de 4.3 paso 1: claves del `.env` con la orden de la spec, puertos y Caddy contra `127.0.0.1:8080`, script de copia
  de la VM con contenedor auxiliar, proyecto `olympus-scribe` con sus volúmenes e imágenes anotados, y la versión de
  postgres en marcha no mayor que la fijada en 10.4;
- de 4.3 paso 2: árbol nuevo y `build` en la VM sin parar nada, y `bcrypt-check.sh` contra la imagen nueva del
  backend antes de parar nada (pregunta 2);
- la copia y la restauración en volúmenes limpios ensayadas en 11 (`docs/despliegue.md`). La vuelta atrás de 4.3
  paso 7 no se usa (decisión 12).

## Seguimientos

- Entran: `SECURITY.md:33` (`react-scripts`, del 8) en 10.8; la subida, reemplazo y borrado tras recrear contenedores
  en 11.1 Step 6.
- Se quedan en `followups.md`: typecheck del e2e; `engines` de e2e (Node 24) frente al Node 26 de la imagen de
  Playwright; acotar el job `audit` a zod; la redacción "17 pasos"; endurecer `/tmp` y `/home/node` del backend.

## Choques con B

- B escribe la CSP en `frontend/security-headers.conf` (decisión 4) y la prueba en el navegador; el test de
  cabeceras del 10 solo comprueba `nosniff` y `Referrer-Policy` y no falla si aparecen más cabeceras.
- Puerto del frontend en el contenedor: 8080 desde el 10. Lo que B escriba contra `frontend:80` usa `frontend:8080`.
- Logs solo por stdout: los tests de B que miren el logger no esperan transportes de fichero.
- `shutdown.ts`: si B añade tareas programadas (el worker de borrado, B12), las registra en `createShutdown` con su
  ejecución en curso, para que el apagado las espere.
- El ensayo de 11 es el de A con el esquema de B1 a B6; el ensayo del corte de B (spec B 7, incremento 15) lo
  amplía con preflight, relleno y pausa, y reutiliza los guiones de copia y restauración.

## Preguntas para Nix

Respondidas el 2026-12-16 (decisions.json `a5_plan_ok_2026_12_16`): 1, 2, 4 y 5 como la propuesta; 3, etiqueta
exacta; 6, como Codex: Playwright también contra la pila migrada y la restaurada (se detalla en 11.1 antes de su build).

1. Rama de publicación que documentan CONTRIBUTING, SECURITY y `despliegue.md`: propuesta, `main` después de
   mezclar `lavado`, y hasta entonces "`lavado` en curso". Codex: `main`, tras una integración autorizada.
2. ¿`bcrypt-check.sh` en la VM antes de parar nada en el corte? Propuesta: sí, es lo único que prueba aarch64.
   Codex: sí, antes de parar.
3. Política de etiquetas: propuesta, versión exacta en los ficheros y digest en el informe; sin digest en el
   `FROM` para que actualizar sea cambiar una línea. Codex: la etiqueta exacta basta; el digest fijado da más
   reproducibilidad.
4. `docs/pending-tasks.md`: ¿se borran las tareas ya hechas y los restos de PM2, o se marcan con el incremento que
   las cerró? Propuesta: borrar los restos y marcar las hechas. Codex: igual.
5. Las claves del `.env` del ensayo: propuesta, las seis de 4.3 paso 1 más las de puertos. Si Nix quiere el
   conjunto exacto del servidor (solo nombres), hace falta su OK para leerlos. Codex: fichero sintético ahora, sin
   decir que equivale al del servidor, cuyas claves no se conocen.
6. "Playwright pasa" en 4.2 paso 4: propuesta, `scripts/e2e.sh` sobre el commit del ensayo y comprobaciones con
   `curl` y `psql` sobre la pila del ensayo. Codex: Playwright debe probar también la pila migrada y la restaurada,
   porque `scripts/e2e.sh` levanta otra pila; eso pide apuntar Playwright a `a5ensayo-rec` (más trabajo en 11.1).
7. Respondida: un solo despliegue a producción, después de B (`a5_single_deployment_2026_12_16`). El 11 queda en
   ensayo local y `docs/despliegue.md`.
