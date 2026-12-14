# Lavado A3: Node 24, bcrypt 6 y dependencias (plan de implementación)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar en `lavado` el incremento 6 del subproyecto A: Node 24 en las imágenes, en CI, en `.nvmrc` y en
`engines` (`>=24 <25`), `@types/node` 24, `npm update` dentro de rango, bcrypt 6 y nodemailer 10. Desde este
incremento el gate corre en `node:24` (PostgreSQL sigue en `postgres:16-alpine`). Ningún fallo ni aviso que solo
aparece con Node 24 se acepta: se arregla aquí (DEP0176 en el build del frontend y el aviso de `express-rate-limit`).

**Architecture:** Una rama, `lavado-a/06-node24`, desde `lavado`, con seis commits en este orden: (1) Node 24 y
`@types/node` 24; (2) el build del frontend sin el aviso DEP0176; (3) `npm update` dentro de rango con cuatro
retenciones y el import con nombre de `express-rate-limit`; (4) el test de compatibilidad de bcrypt, que pasa con
5.1.1; (5) bcrypt 6, `@types/bcrypt` 6 y fuera el override de `tar`; (6) nodemailer 10 con sus propios tipos. Toda
orden de npm corre en `node:24` (npm 11.21.3) con `npm_config_before=2026-12-14T11:17:30Z`, así que los lockfiles
son reproducibles y se comprueban por sha256 en cada commit contra la secuencia ya ejecutada (ver "Hechos
comprobados"). El coordinador cambia `gate-run.sh` para que elija la imagen por el `.nvmrc` del candidato (node:18
si no lo tiene, como todo B hasta que mezcle `lavado`) y corre el gate, la pila y la comprobación de bcrypt en la
imagen Alpine del backend.

**Tech Stack:** `node:24` (Node v24.24.0, npm 11.21.3, digest
`node@sha256:2eff7bfe375e165896a9398f15ec98647a1882909c9fb31fca16dd3e1dfe3624`) para npm, checks y gate;
`node:24-alpine` (índice `node@sha256:0b019592717d952c939500c73f855a8441f7b6d0b9ad4b4cdcaf086c7de477c4`, con
manifiestos amd64 y arm64 v8) en los Dockerfiles; `postgres:16-alpine`. Tras el incremento: backend TypeScript
5.9.3, Jest 29.7.0, bcrypt 6.0.0, nodemailer 10.6.7, @types/node 24.19.5; frontend react-scripts 5.0.1, TypeScript
4.9.5, React 18.3.1, @types/node 24.19.5. El anfitrión (x86_64, Node 26 y npm 12) no corre npm en este plan.

**Spec:** `docs/superpowers/specs/2026-12-07-lavado-a-despliegue-y-herramientas-design.md`, K-24 y K-25
(sección 3), dependencias, 4.2 (ensayo), 4.3 paso 2, riesgos (bcrypt 6 en Alpine aarch64) y 5 (incremento 6).

## Global Constraints

- Una rama, `lavado-a/06-node24`, desde `lavado`; gate, pila, comprobación de bcrypt, revisión de Codex y OK de Nix
  antes del merge (spec 4.1 y 5). Nada de push sin el permiso de Nix.
- Copia de trabajo: `.claude/worktrees/lavado-a`, con un solo dueño, el implementador. El coordinador corre el gate
  y la pila sobre un `git archive` del commit candidato, nunca sobre la copia.
- npm solo en `node:24`, en contenedor, como el usuario del host, con `-e npm_config_cache=/tmp/npm-cache` y la
  fecha fija de arriba. Nunca npm en el anfitrión: Node 26 queda fuera de `engines` y npm 12 bloquea el script de
  instalación de bcrypt (`t3-bcrypt6/host-node26-npm12-ci.txt`). Nunca QEMU ni buildx.
- Cada commit tiene su comprobación propia (rojo una vez y verde una vez donde hay rojo) y la tabla de sha256 de los
  `package*.json`. Si un sha256 o un recuento no coincide, se para y se avisa; no se ajusta el plan a ojo. Las suites
  completas corren una sola vez, en el gate del coordinador sobre el commit final; el implementador no repite el gate.
- Producción y el `.env` del servidor no se tocan; no se lee ningún `.env` real. Solo datos de prueba (el `.env` de
  la pila es `05-impl-a/a2/env-prueba-5` de la evidencia).
- Contenedores: solo los que arranca cada uno, con `--rm`; la pila es el proyecto `olympus-a2` (puertos 13001, 18080
  y 18025) y se comprueba con `docker ps` que no hay otra antes de levantarla. No se toca nada de `velxio`.
- Una sola cadena de aceptación para `lavado` (A y B; `lavado-gate/README.md` de la evidencia): el gate en vigor
  sobre un `git archive`, `gate-compare.sh` contra la última línea de `accepted.tsv`, `--must-pass` en cada paso
  verde allí. Sin `compare.md` aceptable, `STACK OK` y `BCRYPT OK` no hay merge ni línea.
- Si B entra antes, se incorpora `lavado` con merge (nunca rebase) y se repite el gate contra la línea nueva.
- Fuera de este plan: ESLint flat (7), Vite, TypeScript 5 y tipos de React 19 (8), `gate.sh`, CI y e2e (9), usuario
  `node` en las imágenes y la limpieza de documentación (10), ensayo y `docs/despliegue.md` (11), y lo de B.
- Commits en castellano, en el estilo del repo, con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (los
  seis traen trabajo escrito por Claude). Nunca se añade `.beads`.

## Decisiones de este plan (para la revisión de Codex y el OK de Nix)

1. **Versiones exactas.** `@types/node` 24.19.5 (la última 24.x), bcrypt 6.0.0, `@types/bcrypt` 6.0.0, nodemailer
   10.6.7 (`npm view`, `registry/npm-view.txt` y `registry/npm-view-2.txt`). `npm update` deja lo demás en la última
   versión dentro de rango a la fecha fija.
2. **Fecha fija para npm.** `npm_config_before=2026-12-14T11:17:30Z` hace que el plan reproduzca byte a byte los
   lockfiles medidos (`t2-npm-update/update-before-reproducible.txt`: una segunda pasada da "up to date"). Una fecha
   nueva cambiaría el resultado sin medir; si Nix la quiere, se vuelve a medir (pregunta 5).
3. **Retenciones dentro de rango** (solo en el lockfile; los rangos de `package.json` no cambian). Backend: eslint
   9.39.2 (9.39.5 añade la línea `ESLint: 9.39.5` a `lint`, que ya falla) y prettier 3.8.1. Frontend: react-icons
   5.4.0, `@types/react` 19.0.8 y `@types/react-dom` 19.0.3 (sin retenerlos, el typecheck interino saca 65 líneas
   nuevas; las dos cosas en `gate-t2-npm-update/compare-vs-base-node24.md`) y prettier 3.8.3 (3.9.0 marca
   `frontend/src/hooks/__tests__/useRecipientSelection.test.ts`, `prettier/check-repo-042a9cf.txt`). Quién las
   levanta: pregunta 3.
4. **DEP0176.** react-scripts 5.0.1 usa `fs.F_OK`, obsoleto en Node 24; el build saca dos líneas nuevas en un paso
   que ya falla. Se apaga solo ese aviso: `react-scripts --disable-warning=DEP0176 build` (react-scripts pasa a Node
   las opciones anteriores al nombre del script). En `node:18` esa opción da `node: bad option` y sale con 9
   (`dep0176/disable-warning-node18-vs-24.txt`), por eso va después del commit de Node 24. Dura hasta Vite (8).
5. **Aviso de express-rate-limit.** 8.7.6 (de `npm update`) avisa `WRN_ERL_DEPRECATED_DEFAULT_EXPORT` 3 veces en
   `test:ci` y 1 en `test:pg`. Se arregla con el import con nombre en `rateLimiter.ts`; va en el mismo commit del
   update porque es ese commit el que trae el aviso.
6. **Sin `@types/nodemailer`.** nodemailer 10 trae sus tipos (`./dist/cjs/nodemailer.d.ts`); con ellos `tsc` sale
   con 0 y las 5 suites de correo pasan (`t4-nodemailer10/typecheck-and-email-tests.txt`). La spec dice "con
   `@types/nodemailer` a juego"; existe 8.0.2, pero sobra. **Ajuste explícito a la spec (3.2):** "a juego" se
   cumple con los tipos que trae nodemailer 10, no con `@types/nodemailer`. Si Nix prefiere el paquete, pregunta 1.
7. **Fuera el override de `tar`.** Existía por el árbol de bcrypt 5 (`@mapbox/node-pre-gyp`); bcrypt 6 usa
   `node-gyp-build` con binarios precompilados y ya no hay `tar` en el lockfile (`t3-bcrypt6/sin-override-tar.txt`).
8. **Test de compatibilidad sin rojo.** `bcrypt.compat.test.ts` es un test de caracterización: tiene que pasar con
   5.1.1 (commit 4) y seguir pasando con 6.0.0 (commit 5). Su "rojo" sería un bcrypt que no acepta los hashes
   antiguos, que es justo lo que vigila. Los hashes se generaron con bcrypt 5.1.1 en Node 18
   (`bcrypt/hash-bcrypt-5.1.1-node18.txt`).
9. **El gate pasa a `node:24` por el `.nvmrc` del candidato, sin línea `rerun`.** Ver la tarea 1 y el anexo A.
10. **Lista de migraciones derivada en `stack-check.sh`.** La esperada fija `000,001,002,003` está vieja desde que
    B5 añadió `004`; pasa a salir de `backend/migrations` del árbol extraído (anexo B), así vale para B6 (`005`).
11. **bcrypt en aarch64.** No se puede probar en local sin QEMU. Se comprueba con `bcrypt-check.sh` (anexo D) en
    la imagen x64 en este incremento y en el ensayo, y en la VM en el paso 2 de 4.3 (sección "Para el incremento 11").

## Hechos comprobados al escribir el plan (en 38bb016, B.inc5)

Rutas relativas a `05-impl-a/inc6-plan/` de la evidencia salvo que se diga otra cosa. Los `package*.json` de
`lavado` (a4d2543, 9ce1d43) son idénticos a los de 38bb016. Después entró B6: `lavado` está en 4245d6d y la última
línea de `accepted.tsv` es B.inc6 (`06-impl-b/b6/4245d6d/gate/node18-run.txt`), la base de este incremento. Entre
38bb016 y 4245d6d no cambia ningún fichero que toque el plan (ni los `package*.json` ni `rateLimiter.ts`:
`git diff --name-only 38bb016 4245d6d` sobre esos ficheros sale vacío), así que los sha256 y el prototipo valen. Las
cifras medidas en `node:24` lo son sobre 38bb016; los recuentos esperados de abajo son los de B.inc6 en `node:18`
(backend 502 tests en 51 suites, línea 945; `test:pg` 125 en 9, línea 1492; frontend 161 en 30, línea 2079;
migraciones `000` a `005`) más el test de compatibilidad (4 tests y 1 suite).

- **Secuencia de npm** (`secuencia-v2/plan-sequence-v2.sh`, salida en `secuencia-v2/salida.txt`, termina con
  `secuencia-exit=0`; ficheros finales en `secuencia-v2/final/`). Mismas órdenes que las tareas 2 a 7, en `node:24`
  con la fecha fija, desde los `package*.json` sin `node_modules`. sha256 tras cada commit (ver la tabla de la
  sección "Ficheros").
- **Prototipo** `d63991d` (clon de trabajo, no está en el repo): `prototipo-329db4c-d63991d-sin-locks.diff` es el
  diff sin lockfiles que tiene que dar la rama (tarea 8). El blob del test es `be6f096`.
- **Gate del prototipo en `node:24` contra B.inc5 en `node:18`** (`gate-v2-sobre-38bb016/`, `compare-vs-38bb016-
node18.md`): `VERDICT: acceptable (no new failure)`, con la tabla de la tarea 9, paso 3. Avisos nuevos en pasos
  verdes, que no rechazan: backend `npm ci` 7 líneas (obsoletos cron-parser@4.9.0, eslint@9.39.2 y glob@7.2.3;
  `install-scripts` de bcrypt@6.0.0), frontend `npm ci` 8 líneas (obsoletos
  `@babel/plugin-proposal-private-property-in-object`, glob@7.2.3 y whatwg-encoding@1.0.5; `install-scripts` de
  core-js-pure@3.51.0). `WRN_ERL` 0. Antes del import con nombre: 3 en `test:ci` (`gate-t2-npm-update/run.txt`).
- **Solo Node 24, sin tocar dependencias** (`gate-t1-node24/compare-vs-9fdb733.md`): el único cambio que rechaza
  son las 2 líneas de DEP0176 en el build del frontend.
- **Build de las imágenes Alpine x64** con los Dockerfiles en `node:24-alpine` (prototipo 954ee75, con bcrypt 6 y
  nodemailer 10; `imagenes-alpine-x64/`): backend y
  frontend salen con 0 (el frontend con `CI` sin poner, como en el Dockerfile; `dep0176/build-ci-false-node24-
alpine.txt`). En la imagen del backend hay `libstdc++.so.6` y `libgcc_s.so.1` y no hay gcc, g++, make ni python3
  (`imagenes-alpine-x64/backend-bcrypt.txt`): bcrypt 6 carga su binario precompilado, no compila.
- **bcrypt 6.0.0** trae `prebuilds/linux-{x64,arm64,arm}/bcrypt.{glibc,musl}.node` (`packages/bcrypt-6.0.0-
files.txt`); el de arm64 musl es "ELF 64-bit LSB shared object, ARM aarch64" (`packages/bcrypt-6.0.0-prebuilds-
elf.txt`) y pide `libstdc++.so.6` y `libgcc_s.so.1` (`packages/bcrypt-6.0.0-musl-version-needs.txt`). En `node:24`
  (Debian) carga `prebuilds/linux-x64/bcrypt.glibc.node` (`t3-bcrypt6/install-and-compat-bcrypt-6.txt`). El test de
  compatibilidad pasa 4/4 con 5.1.1 y con 6.0.0 en `node:24` (`t3-bcrypt6/compat-test-with-bcrypt-5.1.1.txt`).
- **`bcrypt-check.sh`** (anexo D) da `BCRYPT OK` en una imagen `node:24-alpine` x64 con bcrypt 6 y `BCRYPT FALLO`
  en `node:24-alpine` sin bcrypt (`herramientas/bcrypt-check-prueba.txt`).
- **nodemailer 10.6.7:** `tsc` 0 y 5 suites de correo, 21/21 (`t4-nodemailer10/typecheck-and-email-tests.txt`).
  Cambios incompatibles (`packages/nodemailer-10.6.7-changelog-breaking.txt`): 10.0.0 pide Node >= 20 y se reescribe
  en TypeScript con la misma forma de tipos; 9.0.0 valida TLS al traer contenido remoto por HTTPS (el repo no lo
  usa).
- **Auditoría** (`npm audit --omit=dev --audit-level=high`): base backend 12 (4 moderate, 6 high, 2 critical) y
  frontend 81 (1 low, 51 moderate, 25 high, 4 critical) (`audit/npm-audit-omit-dev-high.txt`); al final backend 1
  high, zod <4.6.6 (GHSA-mrhx-c7xc-m3w5, fijado a 4.1.13 por B) y frontend 56 (46 moderate, 9 high, 1 critical)
  (`audit/final-v2-npm-audit.txt`).
- **Herramientas del gate** (anexos A y B), probadas: `gate-run.sh` elige `node:18` en 38bb016 (sin `.nvmrc`) y
  `node:24` en d63991d, y sale con 2 si falta la imagen (`herramientas/gate-run-imagen-v2-prueba.txt`); la lista
  derivada da `000,001,002,003,004` en 38bb016 (`herramientas/stack-check-migraciones-prueba.txt`).
- **Pila del prototipo** (`pila-d63991d/stack-check.txt`): 26 ok y 1 FALLO, "registro de migraciones:
  '000,001,002,003,004' (esperado '000,001,002,003')"; es la esperada vieja, no el incremento (que no toca
  migraciones). Con el anexo B la esperada es esa misma lista: 27 ok y `STACK OK` (inferido, no ejecutado).

## Ficheros

- Crear: `.nvmrc` (`24`), `backend/src/__tests__/bcrypt.compat.test.ts`.
- Modificar: `backend/Dockerfile` y `frontend/Dockerfile` (`FROM node:24-alpine`), `.github/workflows/ci.yml`
  (`node-version: '24'`, dos veces), `CONTRIBUTING.md`, `README.md`, `backend/package.json`,
  `backend/package-lock.json`, `frontend/package.json`, `frontend/package-lock.json`,
  `backend/src/middleware/rateLimiter.ts`.
- No se tocan: `package.json` y `package-lock.json` de la raíz (husky y lint-staged; sin `engines`, pregunta 11),
  `docs/documentation.md:479` ("Node 18 LTS o superior", limpieza del incremento 10), `docs/pending-tasks.md`
  (histórico).

sha256 esperados tras cada commit (los de la base son los de 38bb016 y `lavado`):

```text
           backend/package.json  backend/package-lock.json  frontend/package.json  frontend/package-lock.json
base       2d1230b3d51ec40d...   c5e49ddbe494d445...         ef6c50dc84e7eca8...    d24b539a0f29cd6f...
commit 1   58c5262b994cd1d3...   e2d6ee56f4219ae5...         3b5cc884e2c4bf2b...    0f1d3fc04dcdca94...
commit 2   = 1                   = 1                         280e1905d220eecb...    = 1
commit 3   = 1                   ff2f69bf9f53a5be...         = 2                    607071eca582147e...
commit 4   = 1                   = 3                         = 2                    = 3
commit 5   e388a64b91f048f0...   785f3d5ea3343020...         = 2                    = 3
commit 6   36039e450dc7aabc...   4ff888e96cddccb2...         = 2                    = 3
```

Los valores completos están en el fichero `$SCRATCH/sha.tsv` de la tarea 2 (paso 1), y los ficheros finales en
`secuencia-v2/final/{backend,frontend}/package{,-lock}.json`.

Cambios del lockfile por paquete de primer nivel, versión resuelta antes y después (`final-v2/backend-lockfile-
summary.txt` y `final-v2/frontend-lockfile-summary.txt`, que listan también los saltos de major en transitivas):

```text
backend (720 -> 605 entradas; cambian 166, nuevas 61, quitadas 176)
  bcrypt 5.1.1 -> 6.0.0             @types/bcrypt 5.0.2 -> 6.0.0       nodemailer 8.0.10 -> 10.6.7
  @types/node 22.10.9 -> 24.19.5    typescript 5.7.3 -> 5.9.3          express 4.22.2 -> 4.22.3
  express-rate-limit 8.5.2 -> 8.7.6 pg 8.13.1 -> 8.23.1                multer 2.1.1 -> 2.5.0
  helmet 8.1.0 -> 8.3.1             dotenv 16.4.7 -> 16.6.1            cors 2.8.5 -> 2.8.6
  jsonwebtoken 9.0.2 -> 9.0.3       node-schedule 2.1.1 -> 2.1.2       @typescript-eslint/* 8.53.1 -> 8.75.0
  @types/cors 2.8.17 -> 2.8.19      @types/express 4.17.21 -> 4.17.25  @types/jsonwebtoken 9.0.8 -> 9.0.10
  @types/multer 2.1.0 -> 2.3.0      @types/node-schedule 2.1.7 -> 2.1.8  @types/pg 8.11.10 -> 8.23.1
  eslint-config-prettier 10.1.8 -> 10.2.0  eslint-plugin-prettier 5.5.5 -> 5.5.7  nodemon 3.1.9 -> 3.1.14
  supertest 7.2.2 -> 7.3.2          ts-jest 29.4.9 -> 29.4.15
  sin cambio: eslint 9.39.2, prettier 3.8.1, jest 29.7.0, zod 4.1.13 y el resto
  fuera: @types/nodemailer y el árbol de @mapbox/node-pre-gyp (con tar)
frontend (1374 -> 1344 entradas; cambian 340, nuevas 33, quitadas 63)
  @types/node 20.17.16 -> 24.19.5   axios 1.16.1 -> 1.22.0             dompurify 3.4.7 -> 3.5.1
  react-hook-form 7.56.4 -> 7.93.0  react-router-dom 7.16.0 -> 7.18.7  react-hot-toast 2.6.0 -> 2.6.1
  tailwindcss 4.1.18 -> 4.3.5       @tailwindcss/postcss 4.1.18 -> 4.3.5  postcss 8.5.15 -> 8.5.35
  autoprefixer 10.4.20 -> 10.7.1    @testing-library/react 16.3.2 -> 16.3.3
  @testing-library/user-event 14.6.1 -> 14.6.15
  sin cambio: react-scripts 5.0.1, typescript 4.9.5, prettier 3.8.3, react-icons 5.4.0, @types/react 19.0.8,
    @types/react-dom 19.0.3 y el resto
```

Fuera del repo (los cambia el coordinador, tarea 1): `05-impl-a/a2/gate-run.sh` (anexo A),
`05-impl-a/a2/stack-check.sh` (anexo B), y en `lavado-gate/`: el comentario de la línea 2 de `gate-script.sh`, el
uso de `gate-compare.sh`, un párrafo del `README.md` y un fichero nuevo, `bcrypt-check.sh` (anexo D).

---

## Incremento 6: Node 24, bcrypt 6 y dependencias (`lavado-a/06-node24`)

### Task 1: el gate en la imagen del candidato (coordinador)

**Files:** fuera del repo, en la evidencia `$E` = `~/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul`.

**Interfaces:**

- Produces: `gate-run.sh` que corre en `node:<.nvmrc del candidato>` (o `GATE_IMAGE`), deja `image <ref> <digest>`
  en `candidate.txt` y la salida en `node18-run.txt` o `node24-run.txt`; `stack-check.sh` con la lista de
  migraciones derivada; `lavado-gate/bcrypt-check.sh`.

Cómo se acepta el cambio de imagen (regla del README de `lavado-gate`): el candidato se compara, como siempre, con
la última línea de `accepted.tsv`, que es una ejecución en `node:18`. El cambio de imagen no añade ningún paso al
gate, así que no lleva línea `rerun`: esa línea es para un paso nuevo que ya falla. Una ejecución de la base en
`node:24` como `rerun` metería en la línea base justo lo que solo aparece con Node 24 (las dos líneas de DEP0176
del build, `gate-t1-node24/compare-vs-base-node24.md`), y la regla es que eso se arregla en el incremento, no se
acepta. La comparación `node:18` contra `node:24` ya es estricta: la salida de un paso que falla no crece, los pasos
verdes siguen verdes y los tests no bajan.

- [ ] **Step 1: Aplicar los cambios bajo el cerrojo del gate**

```bash
E=$HOME/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul; EV=$E/05-impl-a/inc6-plan
exec 9> $E/lavado-gate/.gate-run.lock && flock 9
cp $E/05-impl-a/a2/gate-run.sh $EV/herramientas/gate-run.sh.antes-a6
cp $E/05-impl-a/a2/stack-check.sh $EV/herramientas/stack-check.sh.antes-a6
patch $E/05-impl-a/a2/gate-run.sh < $EV/herramientas/gate-run-imagen-v2.diff
patch $E/05-impl-a/a2/stack-check.sh < $EV/herramientas/stack-check-migraciones.diff
install -m 755 $EV/herramientas/bcrypt-check.sh $E/lavado-gate/bcrypt-check.sh
sed -i '2s/.*/# Current lavado gate (coordinator). Runs in the candidate'"'"'s Node image (gate-run.sh: node:<.nvmrc>, node:18 without it), on a git archive of the candidate, as the host user./' $E/lavado-gate/gate-script.sh
sed -i 's/<node18-run.txt del candidato>/<node18-run.txt o node24-run.txt del candidato>/; s/<candidato node18-run.txt>/<candidato node18-run.txt o node24-run.txt>/' $E/lavado-gate/gate-compare.sh
flock -u 9
bash -n $E/05-impl-a/a2/gate-run.sh && bash -n $E/05-impl-a/a2/stack-check.sh && bash -n $E/lavado-gate/gate-compare.sh; echo "sintaxis=$?"
grep -c 'node24-run' $E/lavado-gate/gate-compare.sh
```

Expected: los dos `patch` dicen "patching file" sin "FAILED", `sintaxis=0`, y `2`. El `sed` de `gate-script.sh`
cambia solo un comentario: los pasos del gate no cambian.

- [ ] **Step 2: Añadir el párrafo al README de `lavado-gate`**

Al final de `$E/lavado-gate/README.md`:

```text
Imagen del gate (desde A.inc6, 2026-12-14): `05-impl-a/a2/gate-run.sh` corre el gate en `node:<.nvmrc del
candidato>`, y en `node:18` si el candidato no tiene `.nvmrc` (todo lo anterior a A.inc6); `GATE_IMAGE` la fuerza.
Guarda la imagen y su digest en `candidate.txt` y la salida en `node18-run.txt` o `node24-run.txt`. El cambio de
imagen no añade pasos, así que no lleva línea `rerun`: el candidato se compara con la última línea de
`accepted.tsv` con la misma regla. Un aviso o un fallo que solo aparece con la imagen nueva se arregla en el
incremento; no se acepta ni entra en la línea base con un `rerun`. PostgreSQL sigue en `postgres:16-alpine`.
```

- [ ] **Step 3: Comprobar las imágenes sin descargar nada**

```bash
docker image inspect --format '{{.RepoTags}} {{index .RepoDigests 0}}' node:24 node:24-alpine postgres:16-alpine node:18
```

Expected: `node:24` con `node@sha256:2eff7bfe375e...`, `node:24-alpine` con `node@sha256:0b019592717d...`,
`node:18` con `node@sha256:c6ae79e38498...`, y `postgres:16-alpine` presente. Si una de Node falta o tiene otro
digest, se para y se avisa a Nix antes de hacer `docker pull` (otra imagen es otra medición).

### Task 2: preparar la copia y las funciones

**Files:** ninguno del repo.

- [ ] **Step 1: Rama, copia limpia y definiciones**

```bash
R=$HOME/Education/DAW/TFG-gestor-notas-Rodrigo-Juanjo/TFG-gestor-notas-Rodrigo-Juanjo
cd "$R/.claude/worktrees/lavado-a"
git status --porcelain
git switch -c lavado-a/06-node24 lavado
git log --oneline -1
rm -rf backend/node_modules backend/dist backend/coverage frontend/node_modules frontend/build frontend/coverage
export SCRATCH=$(mktemp -d "${TMPDIR:-/tmp}/lavado-a6.XXXXXX"); echo "$SCRATCH"
cat > "$SCRATCH/a6.sh" <<'EOF'
# Rutas absolutas: la copia del implementador (WA) y la de lavado (WL).
R=$HOME/Education/DAW/TFG-gestor-notas-Rodrigo-Juanjo/TFG-gestor-notas-Rodrigo-Juanjo
WA=$R/.claude/worktrees/lavado-a
WL=$R/.claude/worktrees/lavado
E=$HOME/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul
EV=$E/05-impl-a/inc6-plan
D=$E/05-impl-a/inc6/desarrollo
BASE=$E/$(tail -n 1 $E/lavado-gate/accepted.tsv | cut -f3)
# npm24 <backend|frontend> <argumentos de npm>: npm de node:24 con la fecha fija del plan.
npm24() {
  local d=$1; shift
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/tmp/npm-cache \
    -e npm_config_before=2026-12-14T11:17:30Z -e npm_config_audit=false -e npm_config_fund=false \
    -e npm_config_update_notifier=false -v "$PWD":/w -w "/w/$d" node:24 npm "$@"
}
# jb y jf: el entorno del gate para backend y frontend, en node:24.
jb() {
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/tmp/npm-cache -e NODE_ENV=test \
    -e JWT_SECRET=test-jwt-secret-key-for-ci-pipeline-only-32chars -e DB_HOST=localhost \
    -e DB_USER=test -e DB_PASSWORD=test -e DB_NAME=test -v "$PWD":/w -w /w/backend node:24 "$@"
}
jf() {
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/tmp/npm-cache -e CI=true \
    -e REACT_APP_API_URL=http://localhost:3001/api -v "$PWD":/w -w /w/frontend node:24 "$@"
}
# El typecheck interino del gate, igual que en lavado-gate/gate-script.sh.
INTERIM='node -e '"'"'const c=require("./tsconfig.json");const o=c.compilerOptions;o.moduleResolution="node";delete o.allowImportingTsExtensions;require("fs").writeFileSync("tsconfig.interim.json",JSON.stringify(c,null,2))'"'"'; npx tsc --noEmit --pretty false -p tsconfig.interim.json; rc=$?; rm -f tsconfig.interim.json; exit $rc'
# nuevas <paso del gate> <salida local>: líneas que no están en ese paso de la base, normalizadas como compare-gate.
nuevas() { python3 -I $EV/herramientas/nuevas.py $E/05-impl-a/tools/compare-gate.py "$BASE" "$1" "$2"; }
# sha <commit>: compara los sha256 de los cuatro package*.json con la fila del plan; sale con 1 si no coinciden.
sha() {
  local got; got=$(sha256sum backend/package.json backend/package-lock.json frontend/package.json \
    frontend/package-lock.json | cut -c1-64 | paste -sd' ' -)
  if [ "$got" = "$(grep "^$1	" $SCRATCH/sha.tsv | cut -f2)" ]; then echo "sha $1 ok"
  else echo "sha $1 DISTINTO: $got"; return 1; fi
}
EOF
. "$SCRATCH/a6.sh"
printf '%s\t%s\n' > "$SCRATCH/sha.tsv" \
  base '2d1230b3d51ec40d0360cc8962c483b744a4cc8bbd4a389ae8d504c8e9d48b95 c5e49ddbe494d445b6d87404e66fabccb8770ff4aa1e6ca01d0c41e99921c30e ef6c50dc84e7eca88c0233fb57009b1d69f1f026695ba0195d0dec9d809a4afb d24b539a0f29cd6fa0a1b88d17bde09a8faefaf0e410337072c864430f5d55a4' \
  1 '58c5262b994cd1d3b5a13baa4c9e15f629605af463b41a1ed8b5060c8b5b36af e2d6ee56f4219ae50682f49f1abad4c48d5ab413b5c4744a654557a200bbf12f 3b5cc884e2c4bf2bc2bbb3a41d82cb61120d3621f443b19d7ca131be878cabdb 0f1d3fc04dcdca940a84951882a70cdaee92fe112ebee1d0f9841c5507769bb2' \
  2 '58c5262b994cd1d3b5a13baa4c9e15f629605af463b41a1ed8b5060c8b5b36af e2d6ee56f4219ae50682f49f1abad4c48d5ab413b5c4744a654557a200bbf12f 280e1905d220eecbd4c0958d0fb9feb40acda2d0cdc9871c880686a72e4446b7 0f1d3fc04dcdca940a84951882a70cdaee92fe112ebee1d0f9841c5507769bb2' \
  3 '58c5262b994cd1d3b5a13baa4c9e15f629605af463b41a1ed8b5060c8b5b36af ff2f69bf9f53a5be32f86f3454ca8649ab6b5c06dd71dcc7df278c310e096b63 280e1905d220eecbd4c0958d0fb9feb40acda2d0cdc9871c880686a72e4446b7 607071eca582147eaf71fff47179efbe081dd46441e99fe54ccdcac827795a71' \
  5 'e388a64b91f048f00d596b61ba03b6e97198d12c0e591d47be6ea702cfb71057 785f3d5ea3343020f26cffeb380f1d601785a7319fa0df75bf902cb014b4f7db 280e1905d220eecbd4c0958d0fb9feb40acda2d0cdc9871c880686a72e4446b7 607071eca582147eaf71fff47179efbe081dd46441e99fe54ccdcac827795a71' \
  6 '36039e450dc7aabcc98f7641e6a58735d3585c2e85d2e776983703eb3a809845 4ff888e96cddccb25f733839745e6fa8e4274a9106bf71b991288816020a922f 280e1905d220eecbd4c0958d0fb9feb40acda2d0cdc9871c880686a72e4446b7 607071eca582147eaf71fff47179efbe081dd46441e99fe54ccdcac827795a71'
mkdir -p $D; echo "$BASE"; sha base
```

Expected: `git status` vacío; `git log` en 4245d6d, la punta de `lavado`; `BASE` termina en `06-impl-b/b6/4245d6d/
gate/node18-run.txt` (o en la línea que haya entrado después; ver "Choques con B"); `sha base ok`. Cada bloque de
las tareas siguientes empieza con `. <ruta de SCRATCH>/a6.sh; cd "$WA"`. Un `sha ... DISTINTO` sale con 1: se para
y se avisa.

### Task 3: Node 24 en imágenes, CI, `.nvmrc` y `engines`, con `@types/node` 24 (commit 1)

**Files:** `.nvmrc`, `.github/workflows/ci.yml`, `backend/Dockerfile`, `frontend/Dockerfile`, `CONTRIBUTING.md`,
`README.md`, `{backend,frontend}/package{,-lock}.json`.

**Interfaces:**

- Produces: `engines.node` `>=24 <25` en los dos `package.json`; `@types/node` `^24.19.5` en los dos.

- [ ] **Step 1: Ficheros sin npm**

```bash
printf '24\n' > .nvmrc
sed -i "s/node-version: '18'/node-version: '24'/" .github/workflows/ci.yml
sed -i 's/^FROM node:18-alpine /FROM node:24-alpine /' backend/Dockerfile frontend/Dockerfile
sed -i 's/^- Node.js >= 18, npm >= 9,/- Node.js 24, npm >= 9,/' CONTRIBUTING.md
sed -i 's/^| Backend | Node.js | >= 18 |$/| Backend | Node.js | 24 (`>=24 <25`) |/; s/^- \*\*Node.js\*\* >= 18 (se recomienda LTS)$/- **Node.js** 24 (`.nvmrc`; los `package.json` piden `>=24 <25`)/' README.md
git diff --stat; git grep -n 'node:18\|node-version: .18' -- .github '*Dockerfile*'
```

Expected: `ci.yml` 2 líneas, cada Dockerfile del backend 2 y del frontend 1, `CONTRIBUTING.md` 1, `README.md` 2;
el `git grep` no imprime nada.

- [ ] **Step 2: `engines` y `@types/node` 24**

```bash
npm24 backend pkg set "engines.node=>=24 <25" && npm24 backend install --save-dev @types/node@24.19.5
npm24 frontend pkg set "engines.node=>=24 <25" && npm24 frontend install --save-dev @types/node@24.19.5
sha 1
```

Expected: "added 719 packages" en el backend y "added 1354 packages" en el frontend; `sha 1 ok`.

- [ ] **Step 3: Rojo del commit 2 y comprobaciones de tipos**

```bash
mkdir -p $D/c1
jb npm run typecheck > $D/c1/b-typecheck.txt 2>&1; echo "b-typecheck=$?"
jf npm run typecheck > $D/c1/f-typecheck.txt 2>&1; echo "f-typecheck=$?"; nuevas 'frontend: npm run typecheck' $D/c1/f-typecheck.txt | wc -l
jf bash -c "$INTERIM" > $D/c1/f-interim.txt 2>&1; echo "f-interim=$?"; nuevas 'frontend: interim typecheck' $D/c1/f-interim.txt | wc -l
jf npm run build > $D/c1/f-build.txt 2>&1; echo "f-build=$?"; nuevas 'frontend: npm run build' $D/c1/f-build.txt
```

Expected: `b-typecheck=0`; `f-typecheck=2` con 0 nuevas; `f-interim=2` con 0 nuevas; `f-build=1` y exactamente
dos nuevas: `(node:N) [DEP0176] DeprecationWarning: fs.F_OK is deprecated, use fs.constants.F_OK instead` y la de
`(Use \`node --trace-deprecation ...\` ...)`. Ese es el rojo del commit 2.

- [ ] **Step 4: Commit**

```bash
git add .nvmrc .github/workflows/ci.yml backend/Dockerfile frontend/Dockerfile CONTRIBUTING.md README.md \
  backend/package.json backend/package-lock.json frontend/package.json frontend/package-lock.json
git status --porcelain
git commit -m "build(node): Node 24 en imágenes, CI y engines, con @types/node 24" -m "Node 18 ya no tiene soporte; Node 24 es la LTS (K-24). .nvmrc dice 24 y el gate lo usa para elegir la imagen." -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

Expected: antes del commit, `git status --porcelain` lista solo esos 10 ficheros, todos preparados (`M` en la
primera columna, ninguno con cambios sin preparar ni sin seguimiento); un commit con 10 ficheros.

### Task 4: el build del frontend sin DEP0176 (commit 2)

**Files:** `frontend/package.json`.

- [ ] **Step 1: Verde**

```bash
npm24 frontend pkg set "scripts.build=react-scripts --disable-warning=DEP0176 build"
sha 2
mkdir -p $D/c2
jf npm run build > $D/c2/f-build.txt 2>&1; echo "f-build=$?"; nuevas 'frontend: npm run build' $D/c2/f-build.txt | wc -l
grep -c DEP0176 $D/c2/f-build.txt
```

Expected: `sha 2 ok`, `f-build=1` (el fallo de la base con `CI=true`) con 0 nuevas, y DEP0176 1 (la línea
`> react-scripts --disable-warning=DEP0176 build` de npm, que el comparador no cuenta; ninguna `DeprecationWarning`).

- [ ] **Step 2: Commit**

```bash
git add frontend/package.json
git commit -m "fix(frontend): el build de react-scripts no avisa de DEP0176 en Node 24" -m "react-scripts 5.0.1 usa fs.F_OK, obsoleto en Node 24. Se apaga solo ese aviso hasta la migración a Vite (incremento 8); en Node 18 la opción no existe." -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5: `npm update` dentro de rango, con retenciones, y el import con nombre (commit 3)

**Files:** `{backend,frontend}/package-lock.json`, `backend/src/middleware/rateLimiter.ts`.

- [ ] **Step 1: Update y retenciones**

```bash
npm24 backend update && npm24 backend install --save-dev eslint@9.39.2 prettier@3.8.1
npm24 frontend update && npm24 frontend install react-icons@5.4.0 @types/react@19.0.8 @types/react-dom@19.0.3 prettier@3.8.3
sha 3
git diff --stat
```

Expected: backend "added 61 packages, removed 147 packages, and changed 169 packages" y luego "changed 3
packages"; frontend "added 28 packages, removed 65 packages, and changed 321 packages" y luego "changed 4
packages"; `sha 3 ok`; solo cambian los dos lockfiles (los `package.json` no, porque las retenciones están dentro
de rango).

- [ ] **Step 2: Rojo**

```bash
mkdir -p $D/c3
jb npm run test:ci > $D/c3/b-test-ci-rojo.txt 2>&1; echo "b-test-ci=$?"
grep -c WRN_ERL_DEPRECATED_DEFAULT_EXPORT $D/c3/b-test-ci-rojo.txt; grep '^Tests:' $D/c3/b-test-ci-rojo.txt
```

Expected: `b-test-ci=0`, `3` y `Tests:       502 passed, 502 total`.

- [ ] **Step 3: El import con nombre**

En `backend/src/middleware/rateLimiter.ts`, línea 1:

```ts
import { rateLimit } from 'express-rate-limit';
```

(antes `import rateLimit from 'express-rate-limit';`; el resto del fichero no cambia).

- [ ] **Step 4: Verde**

```bash
jb npm run test:ci > $D/c3/b-test-ci.txt 2>&1; echo "b-test-ci=$?"
grep -c WRN_ERL_DEPRECATED_DEFAULT_EXPORT $D/c3/b-test-ci.txt; grep '^Tests:\|^Test Suites:' $D/c3/b-test-ci.txt
jb npm run typecheck > $D/c3/b-typecheck.txt 2>&1; echo "b-typecheck=$?"
jb npm run lint > $D/c3/b-lint.txt 2>&1; echo "b-lint=$?"; nuevas 'backend: npm run lint' $D/c3/b-lint.txt | wc -l
jf npm run test:ci > $D/c3/f-test-ci.txt 2>&1; echo "f-test-ci=$?"; grep '^Tests:\|^Test Suites:' $D/c3/f-test-ci.txt
jf bash -c "$INTERIM" > $D/c3/f-interim.txt 2>&1; echo "f-interim=$?"; nuevas 'frontend: interim typecheck' $D/c3/f-interim.txt | wc -l
jf npm run format:check > $D/c3/f-format.txt 2>&1; echo "f-format=$?"
```

Expected: `b-test-ci=0`, `0`, 51 suites y 502 tests pasados; `b-typecheck=0`; `b-lint=2` con 0 nuevas;
`f-test-ci=0` con 30 suites y 161 tests; `f-interim=2` con 0 nuevas; `f-format=0`.

- [ ] **Step 5: Commit**

```bash
git add backend/package-lock.json frontend/package-lock.json backend/src/middleware/rateLimiter.ts
git commit -m "build(deps): npm update dentro de rango, con eslint, prettier y tipos de React retenidos" -m "npm update en node:24 con la fecha fija del plan (K-25). Se retienen eslint 9.39.2, prettier 3.8.1 y 3.8.3, react-icons 5.4.0 y @types/react(-dom) 19.0.x, que añadían salida a pasos del gate. express-rate-limit 8.7.6 avisa del export por defecto: rateLimiter usa el export con nombre." -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 6: Gate intermedio (coordinador), antes de nodemailer**

La spec (3.2, líneas 181 y 182) pide el gate después de `npm update` y antes de nodemailer. Los pasos 2 a 4 no
corren el build del backend, `test:pg`, `migrate:manifest:check` ni el build del frontend, así que aquí corre el
gate completo (los 13 pasos de `lavado-gate/gate-script.sh`, líneas 14 a 20) sobre el commit 3. El implementador
da el hash del commit 3 al coordinador y no sigue con la tarea 6 hasta que el coordinador le diga que pasa.

```bash
R=$HOME/Education/DAW/TFG-gestor-notas-Rodrigo-Juanjo/TFG-gestor-notas-Rodrigo-Juanjo
cd "$R/.claude/worktrees/lavado-a"; E=$HOME/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul
C3=<hash del commit 3>; V3=$E/05-impl-a/inc6/${C3:0:12}-intermedio
bash $E/lavado-gate/gate-run-locked.sh $C3 $V3/gate; echo "gate=$?"; cat $V3/gate/candidate.txt
bash $E/lavado-gate/gate-compare.sh $V3/gate/node24-run.txt $V3/gate/compare.md; tail -n 25 $V3/gate/compare.md
grep -c WRN_ERL $V3/gate/node24-run.txt
```

Expected: `image node:24 node@sha256:2eff7bfe375e...`; `VERDICT: acceptable (no new failure)` y la tabla de la
tarea 9, paso 2, salvo dos cosas: `backend: npm run test:ci` da `tests 502 -> 502/502; suites 51, named tests 502`
(aún sin el test de compatibilidad), y el número de líneas nuevas de `npm ci`, que no se ha medido en este punto
(el árbol de bcrypt 5 sigue): van a "To review (does not reject)" y se copian al informe. `WRN_ERL` da 0. Si un paso
sale distinto de la base o hay una línea nueva que rechaza, se para: un fallo que solo aparece en Node 24 se
arregla en la rama antes de nodemailer y el gate intermedio se repite en una carpeta nueva. Este gate no entra en
`accepted.tsv`; el que se acepta es el del candidato final (tarea 9).

### Task 6: el test de compatibilidad de bcrypt (commit 4)

**Files:** `backend/src/__tests__/bcrypt.compat.test.ts`.

- [ ] **Step 1: El test**

Crear `backend/src/__tests__/bcrypt.compat.test.ts` (blob `be6f096`):

```ts
import bcrypt from 'bcrypt';

// Hashes generados con bcrypt 5.1.1 en Node 18, la combinación anterior al incremento 6 del lavado
// (evidencia: 05-impl-a/inc6-plan/bcrypt/hash-bcrypt-5.1.1-node18.txt). Las contraseñas guardadas en
// producción tienen este formato: tras subir bcrypt, quien ya tiene cuenta tiene que poder entrar.
const PASSWORD = 'Contraseña de prueba A6';
const HASH_5_1_1 = '$2b$10$txpdjpRllGArJ9K9OUX29OpzFSBateAMtO1jGjQ6WyRE8ei47YbKa';
const LONG_PASSWORD = 'x'.repeat(80);
const LONG_HASH_5_1_1 = '$2b$10$ETgA2ThvttMA/zKAg2bmHehv9bl.khG/jgpk0eKmVR.P4/owo5vwa';

describe('bcrypt con hashes generados por bcrypt 5.1.1', () => {
  it('acepta la contraseña correcta', async () => {
    await expect(bcrypt.compare(PASSWORD, HASH_5_1_1)).resolves.toBe(true);
  });

  it('rechaza una contraseña distinta', async () => {
    await expect(bcrypt.compare('Contraseña de prueba A7', HASH_5_1_1)).resolves.toBe(false);
  });

  it('mantiene el corte en 72 bytes de bcrypt 5.1.1', async () => {
    await expect(bcrypt.compare(LONG_PASSWORD, LONG_HASH_5_1_1)).resolves.toBe(true);
    await expect(bcrypt.compare(`${LONG_PASSWORD}!`, LONG_HASH_5_1_1)).resolves.toBe(true);
    await expect(bcrypt.compare('x'.repeat(71), LONG_HASH_5_1_1)).resolves.toBe(false);
  });

  it('lee el coste del hash antiguo y genera hashes $2b$ que verifica', async () => {
    expect(bcrypt.getRounds(HASH_5_1_1)).toBe(10);
    const hash = await bcrypt.hash(PASSWORD, 10);
    expect(hash).toMatch(/^\$2b\$10\$/);
    await expect(bcrypt.compare(PASSWORD, hash)).resolves.toBe(true);
  });
});
```

- [ ] **Step 2: Pasa con bcrypt 5.1.1**

```bash
git hash-object backend/src/__tests__/bcrypt.compat.test.ts | cut -c1-7
mkdir -p $D/c4
jb node -p 'require("bcrypt/package.json").version'
jb npx jest src/__tests__/bcrypt.compat.test.ts > $D/c4/compat.txt 2>&1; echo "jest=$?"; grep '^Tests:' $D/c4/compat.txt
```

Expected: `be6f096`, `5.1.1`, `jest=0` y `Tests:       4 passed, 4 total` (decisión 8: no hay rojo).

- [ ] **Step 3: Commit**

```bash
git add backend/src/__tests__/bcrypt.compat.test.ts
git commit -m "test(auth): bcrypt acepta los hashes generados con bcrypt 5.1.1" -m "Test de caracterización antes de subir a bcrypt 6: los hashes guardados tienen que seguir valiendo, con el mismo corte en 72 bytes." -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 7: bcrypt 6 y nodemailer 10 (commits 5 y 6)

**Files:** `backend/package.json`, `backend/package-lock.json`, `README.md`.

- [ ] **Step 1: bcrypt 6, `@types/bcrypt` 6 y sin override**

```bash
npm24 backend install bcrypt@6.0.0 && npm24 backend install --save-dev @types/bcrypt@6.0.0 \
  && npm24 backend pkg delete overrides && npm24 backend install
sed -i 's/^| Backend | bcrypt | 5.1.1 |$/| Backend | bcrypt | 6.0.0 |/' README.md
sha 5
mkdir -p $D/c5
jb node -p 'require("bcrypt/package.json").version + " " + require("node-gyp-build").path("node_modules/bcrypt")'
jb npx jest src/__tests__/bcrypt.compat.test.ts > $D/c5/compat.txt 2>&1; echo "jest=$?"; grep '^Tests:' $D/c5/compat.txt
jb npm run typecheck > $D/c5/b-typecheck.txt 2>&1; echo "b-typecheck=$?"
grep -c '"node_modules/tar"\|"node_modules/@mapbox/node-pre-gyp"' backend/package-lock.json
```

Expected: el primer install "added 1 package, removed 29 packages, and changed 2 packages", el de `@types/bcrypt` "changed 1
package" y el último "up to date";
`sha 5 ok`; `6.0.0 /w/backend/node_modules/bcrypt/prebuilds/linux-x64/bcrypt.glibc.node`; `jest=0` con 4/4;
`b-typecheck=0`; `0`.

- [ ] **Step 2: Commit 5**

```bash
git add backend/package.json backend/package-lock.json README.md
git commit -m "build(deps): bcrypt 6 y @types/bcrypt 6, sin el override de tar" -m "bcrypt 6 carga binarios precompilados con node-gyp-build (glibc y musl, x64 y arm64) en vez de @mapbox/node-pre-gyp, así que tar sale del árbol y el override sobra. Los hashes de bcrypt 5.1.1 siguen valiendo (test del commit anterior)." -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 3: nodemailer 10 con sus tipos**

```bash
npm24 backend install nodemailer@10.6.7 && npm24 backend uninstall @types/nodemailer
sed -i 's/^| Backend | Nodemailer | 7.0.3 |$/| Backend | Nodemailer | 10.6.7 |/' README.md
sha 6
mkdir -p $D/c6
jb npm run typecheck > $D/c6/b-typecheck.txt 2>&1; echo "b-typecheck=$?"
jb npx jest src/__tests__/emailScheduler.test.ts src/__tests__/emailTransport.test.ts src/__tests__/emailPrivacy.test.ts \
  src/__tests__/emailService.templates.test.ts src/__tests__/resetTransport.test.ts > $D/c6/correo.txt 2>&1
echo "jest=$?"; grep '^Tests:\|^Test Suites:' $D/c6/correo.txt
```

Expected: "changed 1 package" en el `install` y "removed 1 package" en el `uninstall`; `sha 6 ok`; `b-typecheck=0`; `jest=0`, 5 suites y 21 tests.

- [ ] **Step 4: Commit 6**

```bash
git add backend/package.json backend/package-lock.json README.md
git commit -m "build(deps): nodemailer 10 con sus propios tipos" -m "nodemailer 10 pide Node 20 o más y trae sus tipos; @types/nodemailer sobra. Las suites de correo pasan sin cambios." -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 8: comprobación final de la rama (implementador)

- [ ] **Step 1: La rama es el prototipo**

```bash
. <ruta de SCRATCH>/a6.sh; cd "$WA"
B=$(git merge-base lavado HEAD)
git diff $B HEAD -- . ':!backend/package-lock.json' ':!frontend/package-lock.json' | grep -v '^index ' > $D/rama-sin-locks.diff
diff <(grep -v '^index ' $EV/prototipo-329db4c-d63991d-sin-locks.diff) $D/rama-sin-locks.diff; echo "diff=$?"
for f in backend/package.json backend/package-lock.json frontend/package.json frontend/package-lock.json; do
  cmp -s $f $EV/secuencia-v2/final/$f && echo "igual $f" || echo "DISTINTO $f"; done
git log --oneline $B..HEAD; git status --porcelain
```

Expected: `diff=0`; cuatro `igual`; seis commits; `git status` vacío.

- [ ] **Step 2: Auditoría (no rechaza; va al informe)**

```bash
for d in backend frontend; do npm24 $d audit --omit=dev --audit-level=high --package-lock-only \
  > $D/audit-$d.txt 2>&1; echo "audit-$d=$?"; tail -n 3 $D/audit-$d.txt; done
```

Expected: `audit-backend=1` con 1 high (zod, GHSA-mrhx-c7xc-m3w5) y `audit-frontend=1` con 56 (46 moderate, 9
high, 1 critical). Otra cifra se anota en el informe y se avisa; no se arregla aquí (pregunta 2).

- [ ] **Step 3: Informe al coordinador**

El commit final (`git rev-parse HEAD`), las salidas de `$D/c1` a `$D/c6`, el resultado de los pasos 1 y 2, y nada
más. El implementador no corre el gate ni la pila.

### Task 9: aceptación (coordinador)

- [ ] **Step 1: Gate**

```bash
R=$HOME/Education/DAW/TFG-gestor-notas-Rodrigo-Juanjo/TFG-gestor-notas-Rodrigo-Juanjo
WA=$R/.claude/worktrees/lavado-a; WL=$R/.claude/worktrees/lavado; cd "$WA"
E=$HOME/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul
C=$(git rev-parse lavado-a/06-node24); V=$E/05-impl-a/inc6/${C:0:12}
bash $E/lavado-gate/gate-run-locked.sh $C $V/gate; echo "gate=$?"; cat $V/gate/candidate.txt
```

Expected: `candidate.txt` con `image node:24 node@sha256:2eff7bfe375e...`; la salida en `$V/gate/node24-run.txt`;
las salidas de cada paso iguales a las de la base salvo `frontend: npm run build` (1), `backend: npm run lint` (2),
`frontend: npm run typecheck` (2) y `frontend: interim typecheck` (2), que fallan como en la base.

- [ ] **Step 2: Comparación**

```bash
bash $E/lavado-gate/gate-compare.sh $V/gate/node24-run.txt $V/gate/compare.md; tail -n 25 $V/gate/compare.md
```

Expected, contra B.inc6 (4245d6d, `node:18`):

```text
| backend: npm ci | 0 | 0 | ok | 7 new warning lines (listed below) |
| backend: npm run test:ci | 0 | 0 | ok | tests 502 -> 506/506; suites 52, named tests 506 |
| backend: npm run lint | 2 | 2 | ok | same failure as baseline, nothing new in its output |
| backend: npm run typecheck | 0 | 0 | ok |  |
| backend: npm run build | 0 | 0 | ok |  |
| backend: npm run test:pg | 0 | 0 | ok | tests 125 -> 125/125; suites 9, named tests 125 |
| backend: npm run migrate:manifest:check | 0 | 0 | ok |  |
| frontend: npm ci | 0 | 0 | ok | 8 new warning lines (listed below) |
| frontend: npm run test:ci | 0 | 0 | ok | tests 161 -> 161/161; suites 30, named tests 0 |
| frontend: npm run typecheck | 2 | 2 | ok | same failure as baseline, nothing new in its output |
| frontend: interim typecheck | 2 | 2 | ok | same failure as baseline, nothing new in its output |
| frontend: npm run build | 1 | 1 | ok | same failure as baseline, nothing new in its output |
| frontend: npm run format:check | 0 | 0 | ok |  |
VERDICT: acceptable (no new failure)
```

Es la tabla del prototipo (`gate-v2-sobre-38bb016/compare-vs-38bb016-node18.md`, contra B.inc5) con los recuentos
de B.inc6 (`test:pg` y frontend); los números de líneas nuevas de `npm ci` son los del prototipo, porque los
`package*.json` no cambian entre 38bb016 y 4245d6d. Las líneas nuevas de `npm ci`
salen como "To review (does not reject)": paquetes obsoletos del árbol nuevo y el aviso `install-scripts` de npm 11,
no fallos de Node 24 (pregunta 8). `grep -c WRN_ERL $V/gate/node24-run.txt` tiene que dar 0. Si la última línea de
`accepted.tsv` ya no es 4245d6d, los recuentos son los de esa línea más 4 tests y 1 suite en el `test:ci` del
backend.

- [ ] **Step 3: Pila y bcrypt en la imagen Alpine**

```bash
SCRATCH=$(mktemp -d "${TMPDIR:-/tmp}/lavado-a6c.XXXXXX"); T=$(mktemp -d "$SCRATCH/stack.XXXXXX")
git archive --format=tar $C | tar -x -C $T && cp $E/05-impl-a/a2/env-prueba-5 $T/.env; mkdir -p $V/stack
docker ps -a --filter name=olympus_scribe --format '{{.Names}}'
bash $E/05-impl-a/a2/stack-check.sh $T 5 $E/05-impl-a/a2/pixel.png > $V/stack/stack-check.txt 2>&1; echo "stack=$?"
bash $E/lavado-gate/bcrypt-check.sh olympus-a2-backend > $V/stack/bcrypt-check.txt 2>&1; echo "bcrypt=$?"
cat $V/stack/stack-check.txt $V/stack/bcrypt-check.txt
(cd $T && docker compose -p olympus-a2 down -v); docker image rm olympus-a2-backend olympus-a2-migrate olympus-a2-frontend
```

Expected: `docker ps` vacío; `stack=0` con 27 `ok`, entre ellos "registro de migraciones: 000,001,002,003,004,005", y
`STACK OK`; `bcrypt=0` con `node v24.24.0 x64`, `bcrypt 6.0.0 /app/node_modules/bcrypt/prebuilds/linux-x64/
bcrypt.musl.node`, `hash de 5.1.1: true hash nuevo: true` y `BCRYPT OK`.

- [ ] **Step 4: Revisión de Codex**

Codex revisa `git diff $(git merge-base lavado $C) $C` con este plan y la evidencia de `$V` y `$D`. Hallazgos:
arreglo en la rama, comprobación del commit tocado y gate nuevo en una carpeta nueva.

- [ ] **Step 5: OK de Nix y merge**

```bash
if grep -qx 'VERDICT: acceptable (no new failure)' $V/gate/compare.md && grep -qx 'STACK OK' $V/stack/stack-check.txt \
  && grep -qx 'BCRYPT OK' $V/stack/bcrypt-check.txt \
  && git -C "$WL" merge --ff-only lavado-a/06-node24; then
  printf '%s\t%s\t%s\t%s\t%s\n' "$C" A3.inc6 "${V#$E/}/gate/node24-run.txt" "${V#$E/}/gate/gate-script.sh" \
    "$(date -Iseconds)" >> $E/lavado-gate/accepted.tsv
  git -C "$WL" log --oneline -1; tail -n 1 $E/lavado-gate/accepted.tsv
else
  echo "NO ACEPTADO: ni merge ni línea en accepted.tsv"
fi
```

Si `lavado` se ha movido (`--ff-only` falla), se mezcla `lavado` en la rama (merge, no rebase) y se vuelve al paso
1 en una carpeta nueva.

## Para el incremento 11 (ensayo y despliegue)

- **Ensayo (spec 4.2):** tras el build de la imagen del backend, `bcrypt-check.sh <imagen del backend>` (anexo D)
  tiene que dar `BCRYPT OK` con `prebuilds/linux-x64/bcrypt.musl.node`. El paso 4 de 4.2 comprueba "000 a 003" adoptadas;
  desde B6 el registro tendrá además `004` y `005` aplicadas (y lo que añada B), cosa que el plan del 11 tiene que
  contar.
- **Despliegue (spec 4.3, paso 2):** en la VM (aarch64), después de `docker compose -p olympus-scribe build` en
  `~/olympus-scribe.next` y antes de parar nada, la misma comprobación contra `olympus-scribe-backend`, que tiene
  que dar `node v24... arm64`, `prebuilds/linux-arm64/bcrypt.musl.node` y `BCRYPT OK`. Un `BCRYPT FALLO` cuenta
  como build fallido: no se ha tocado nada y se para (la regla de 4.3, paso 2). Corre con `--network none` y sin
  datos de producción.
- **Lo que se sabe de arm64 sin haberlo ejecutado:** el binario existe y es aarch64; pide `libstdc++.so.6` y
  `libgcc_s.so.1`, que la imagen `node:24-alpine` tiene en x64 y que el propio Node de Alpine necesita para
  arrancar, así que se infiere que están también en arm64; musl no comprueba las versiones de símbolo. Inferido, no
  verificado: por eso la comprobación en la VM.

## Choques con B

- **Ficheros:** B15 cambia `backend/src/middleware/rateLimiter.ts` (este plan cambia su línea 1). Cualquier
  incremento de B que toque `package.json` o lockfiles (zod está fijado por B) choca con los commits 1, 3, 5 y 6; el
  lockfile se regenera en `node:24` con la fecha que diga Nix, nunca se resuelve a mano. Los tests de B que hacen
  `jest.mock('bcrypt')` no dependen de la versión.
- **B6 ya entró** (4245d6d, B.inc6, antes que A6): es la base de este plan. No toca ningún fichero del plan (ver
  "Hechos comprobados"); su migración `005` sale en la lista derivada de la pila. La línea 6549 del plan de B espera
  "imagen de A con Node 24, Alpine y aarch64 para el ensayo de biblioteca": la da este incremento en x64; aarch64
  queda para la VM.
- **Si `lavado` se mueve otra vez antes del merge** (B7 o siguientes): se mezcla `lavado` en `lavado-a/06-node24`
  (no rebase), se repite la tarea 8, paso 1 (los sha256 siguen valiendo si B no toca paquetes) y la tarea 9 contra
  la nueva última línea de `accepted.tsv`.
- **Incrementos de B después de A6:** desde el merge el gate corre en `node:24` solo, por el `.nvmrc`. Un plan de B
  que instale con `npm ci` en `node:18` tiene que pasar a `node:24` (en `node:18`, `npm run build` del frontend sale
  con 9, "bad option", y `engines` avisa), y su base del `test:ci` del backend suma 4 tests y 1 suite (506/52).
- **Ramas de B sin `.nvmrc`** (cortadas antes de A6 y sin mezclar `lavado`) siguen en `node:18` con el `gate-run.sh`
  nuevo (probado en 38bb016).

## Preguntas para Nix

1. `@types/nodemailer`: quitarlo (nodemailer 10 trae tipos) frente al "a juego" de la spec. El plan lo quita y lo registra como ajuste explícito a la spec (decisión 6).
2. Auditoría que queda: backend 1 high en zod (fijado por B a 4.1.13; el arreglo es 4.6.7, fuera de ese pin) y
   frontend 56, casi todo de react-scripts, hasta Vite (8). ¿Se aceptan hasta entonces?
3. Retenciones: eslint 9.39.2 hasta el incremento 7, `@types/react`, `@types/react-dom` y react-icons hasta el 8;
   prettier 3.9 pide un commit solo de formato. ¿Quién y cuándo?
4. npm 12 del anfitrión bloquea scripts de instalación (`allowScripts`). Ahora no afecta porque todo corre en
   contenedor; si alguien instala en el anfitrión, bcrypt carga por binario precompilado igual
   (`t3-bcrypt6/host-node26-load.txt`). ¿Se documenta?
5. Fecha fija de npm (`2026-12-14T11:17:30Z`) frente a una nueva el día que se implemente (habría que volver a
   medir todo).
6. La opción `--disable-warning=DEP0176` hasta Vite: ¿aceptable?
7. bcrypt en aarch64: ¿un build sin desplegar en la VM antes del ensayo (directorio y proyecto de compose propios,
   sin tocar lo que corre) o solo en 4.3, paso 2? ¿`bcrypt-check.sh` entra en el repo (en `scripts/` o en
   `docs/despliegue.md`) en el incremento 11?
8. Avisos nuevos en `npm ci`, que no rechazan: eslint 9.39.2 marcado "no longer supported" (y otros obsoletos) y
   las líneas `install-scripts` de npm 11. ¿Se aceptan como "To review"?
9. Filas viejas del README (Express 4.21.2, pg 8.11.3, Zod 3.25.76, Multer 1.4.5-lts.1, react-hot-toast 2.6.0,
   axios 1.7.9, DOMPurify 3.3.1): ¿aquí, o en la limpieza de documentación del 10? El plan solo cambia Node, bcrypt
   y nodemailer.
10. La lista de migraciones derivada en `stack-check.sh` (anexo B), en vez de una lista fija que hay que tocar con
    cada migración de B; y si el "000 a 003" de la spec (4.2, paso 4) se aclara para contar `004` en adelante.
11. `package.json` de la raíz sin `engines`: ¿también `>=24 <25`?
12. `.nvmrc` como selector de la imagen del gate frente a `GATE_IMAGE` fijo por el coordinador.
13. `docs/documentation.md:479` ("Node 18 LTS o superior") queda para el incremento 10.

## Anexo A: `gate-run.sh` (diff, `herramientas/gate-run-imagen-v2.diff`)

```diff
@@ -4,9 +4,17 @@
 # GATE_SCRIPT cambia el script (por defecto, el gate en vigor, lavado-gate/gate-script.sh de la evidencia).
 # Extrae el commit en un directorio temporal nuevo, así que no hereda ficheros de otra ejecución, y lo borra al salir;
 # se niega a escribir en un directorio de evidencia con ficheros. Al salir, pase lo que pase, para su Postgres y borra
-# su red. Deja en la evidencia candidate.txt, gate-script.sh, start.txt, end.txt, exit.txt y node18-run.txt.
+# su red. La imagen de Node es GATE_IMAGE si se da; si no, node:<.nvmrc del candidato>, y node:18 si el candidato no
+# tiene .nvmrc (todo lo anterior al incremento 6 de A). Deja en la evidencia candidate.txt (con la imagen y su
+# digest), gate-script.sh, start.txt, end.txt, exit.txt y la salida, con el nombre de la imagen sin los dos puntos:
+# node18-run.txt, node24-run.txt.
 set -eu
 C=$1 OUT=$2
+NV=$(git show "$C:.nvmrc" 2>/dev/null | tr -d '[:space:]')
+IMG=${GATE_IMAGE:-node:${NV:-18}}
+RUN=${IMG//:/}-run.txt
+DIG=$(docker image inspect --format '{{index .RepoDigests 0}}' "$IMG") \
+  || { echo "gate-run: falta la imagen $IMG" >&2; exit 2; }
 E=$HOME/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul
 NET=gate-a2-net PG=gate-a2-pg
 if [ -n "$(ls -A "$OUT" 2>/dev/null)" ]; then echo "gate-run: $OUT ya tiene ficheros; hace falta uno nuevo" >&2; exit 2; fi
@@ -20,7 +28,8 @@
 trap 'exit 130' INT TERM
 mkdir -p "$OUT"
 git archive --format=tar "$C" | tar -x -C "$W"
-printf 'candidate %s\ntree %s\n' "$(git rev-parse "$C")" "$(git rev-parse "$C^{tree}")" > "$OUT/candidate.txt"
+printf 'candidate %s\ntree %s\nimage %s %s\n' "$(git rev-parse "$C")" "$(git rev-parse "$C^{tree}")" "$IMG" "$DIG" \
+  > "$OUT/candidate.txt"
 cp "${GATE_SCRIPT:-$E/lavado-gate/gate-script.sh}" "$OUT/gate-script.sh"
 docker network create "$NET" > /dev/null
 docker run -d --rm --name "$PG" --network "$NET" \
@@ -29,8 +38,8 @@
 date -Iseconds > "$OUT/start.txt"
 rc=0
 docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp --network "$NET" -e GATE_PG_HOST="$PG" -v "$W":/w \
-  -v "$OUT/gate-script.sh":/s.sh:ro node:18 bash /s.sh > "$OUT/node18-run.txt" 2>&1 || rc=$?
+  -v "$OUT/gate-script.sh":/s.sh:ro "$IMG" bash /s.sh > "$OUT/$RUN" 2>&1 || rc=$?
 echo $rc > "$OUT/exit.txt"
 date -Iseconds > "$OUT/end.txt"
-grep '^##### exit' "$OUT/node18-run.txt"
+grep '^##### exit' "$OUT/$RUN"
 exit $rc
```

## Anexo B: `stack-check.sh` (diff, `herramientas/stack-check-migraciones.diff`)

```diff
-  check "registro de migraciones" "$("${P[@]}" exec -T postgres psql -U olympus -d olympus_scribe -Atc "SELECT string_agg(version, ',' ORDER BY version) FROM schema_migrations")" "000,001,002,003"
+  check "registro de migraciones" "$("${P[@]}" exec -T postgres psql -U olympus -d olympus_scribe -Atc "SELECT string_agg(version, ',' ORDER BY version) FROM schema_migrations")" \
+    "$(ls backend/migrations | sed -n 's/^\([0-9][0-9][0-9]\)_.*\.sql$/\1/p' | paste -sd, -)"
```

## Anexo C: `nuevas.py` (`herramientas/nuevas.py`)

Uso: `nuevas.py <compare-gate.py> <run.txt de la base> <paso> <salida local>`. Imprime las líneas de la salida que
no están en ese paso de la base, con la normalización de `compare-gate.py`. Solo para pasos que fallan en la base
(lint, typecheck e interino del frontend, build del frontend); en pasos verdes pueden salir avisos con hora.
Probado (`herramientas/nuevas-prueba.txt`): da las 2 líneas de DEP0176 en el build de `gate-t1-node24` y nada en
los cuatro pasos de `gate-v2-sobre-38bb016`.

```python
# nuevas.py <compare-gate.py> <run.txt base> <paso> <salida>: las líneas que <salida> añade al paso <paso> de la
# ejecución base, normalizadas como en compare-gate.py (sin las de "> " ni las vacías); nada si no añade ninguna.
import importlib.util
import sys

spec = importlib.util.spec_from_file_location("compare_gate", sys.argv[1])
cg = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cg)
_, steps = cg.parse(sys.argv[2])
base = cg.normalized(steps[sys.argv[3]][1])
with open(sys.argv[4], encoding="utf-8", errors="replace") as f:
    cand = cg.normalized(cg.ANSI.sub("", line.rstrip("\n")) for line in f)
for line in sorted((cand - base).elements()):
    print(line)
```

## Anexo D: `bcrypt-check.sh` (`herramientas/bcrypt-check.sh`)

Dentro de la imagen del backend, sin red, comprueba que bcrypt 6 carga el binario precompilado musl de la
arquitectura de la imagen (sin compilar), acepta el hash de bcrypt 5.1.1 del test y verifica uno nuevo.

```bash
#!/bin/bash
# bcrypt-check.sh <imagen del backend>: dentro de la imagen, sin red, bcrypt 6 carga el binario precompilado de su
# arquitectura (prebuilds/linux-<arch>/bcrypt.musl.node, sin compilar nada), acepta un hash hecho con bcrypt 5.1.1 y
# verifica un hash nuevo. Imprime BCRYPT OK y sale con 0 si todo cuadra; si no, BCRYPT FALLO y sale con 1.
set -u
IMG=$1
H='$2b$10$txpdjpRllGArJ9K9OUX29OpzFSBateAMtO1jGjQ6WyRE8ei47YbKa'
JS='(async () => {
  try {
    const b = require("bcrypt");
    const v = require("bcrypt/package.json").version;
    const p = require("node-gyp-build").path("node_modules/bcrypt");
    console.log("node", process.version, process.arch);
    console.log("bcrypt", v, p);
    const viejo = await b.compare("Contraseña de prueba A6", process.env.H);
    const h = await b.hash("x", 10);
    const nuevo = h.startsWith("$2b$10$") && (await b.compare("x", h));
    console.log("hash de 5.1.1:", viejo, "hash nuevo:", nuevo);
    const ok = v === "6.0.0" && p.endsWith("/prebuilds/linux-" + process.arch + "/bcrypt.musl.node") && viejo && nuevo;
    console.log(ok ? "BCRYPT OK" : "BCRYPT FALLO");
    process.exit(ok ? 0 : 1);
  } catch (e) {
    console.log(String(e));
    console.log("BCRYPT FALLO");
    process.exit(1);
  }
})();'
docker run --rm --network none -e H="$H" "$IMG" node -e "$JS"
```

Salidas probadas (`herramientas/bcrypt-check-prueba.txt`), en una imagen `node:24-alpine` x64 con bcrypt 6:

```text
node v24.24.0 x64
bcrypt 6.0.0 /app/node_modules/bcrypt/prebuilds/linux-x64/bcrypt.musl.node
hash de 5.1.1: true hash nuevo: true
BCRYPT OK
```

y en `node:24-alpine` sin bcrypt: `Error: Cannot find module 'bcrypt'` y `BCRYPT FALLO`, salida 1. En arm64 se
espera `arm64` y `prebuilds/linux-arm64/bcrypt.musl.node` (sin ejecutar).
