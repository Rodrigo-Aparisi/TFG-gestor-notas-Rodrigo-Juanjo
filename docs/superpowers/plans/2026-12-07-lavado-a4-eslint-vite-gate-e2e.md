# Lavado A4: ESLint 9, Vite, gate y e2e (plan de implementación)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Cifras.** Las de los incrementos 7 y 8 salen de prototipos en copias de `fa43ae9`
> (`05-impl-a/inc7-plan/mediciones/`, informes `informe-inc7.md` e `informe-inc8.md`). Lo que dice "se mide en el
> build" lo mide el implementador en su build, con la medición citada de `inc7-plan/mediciones-pendientes.md`, y lo
> anota en su informe.

**Goal:** Dejar en `lavado` los incrementos 7, 8 y 9 del subproyecto A, en ese orden y cada uno con su gate,
revisión de Codex y OK de Nix (decisión `a4_plan_scope_2026_12_15`): (7) ESLint 9 con configuración plana en el
backend, sin errores, y `tsconfig.build.json` para que `dist/` no lleve tests; (8) el frontend pasa de CRA a Vite,
de Jest a Vitest, a TypeScript 5 y a los tipos de React 18, con `VITE_*`, ESLint 9 propio y sin avisos de build;
(9) `scripts/gate.sh` en el repo, CI nueva y `e2e/` con Playwright, Mailpit y un Caddy de prueba en HTTPS y mismo
origen, con los límites de peticiones configurables. Desde el incremento 9 el gate exige todo verde.

**Architecture:** Tres ramas desde `lavado`, una tras otra: `lavado-a/07-eslint`, `lavado-a/08-vite` y
`lavado-a/09-gate-e2e`; cada una sale de `lavado` después del merge de la anterior. Toda orden de npm corre en
`node:24` con `npm_config_before=2026-12-14T11:17:30Z` (la fecha de A6), así que los lockfiles son reproducibles y se
comprueban por sha256. Los cuatro fallos que el gate arrastra desde A1 se cierran aquí: `backend: npm run lint` en
el 7; `frontend: npm run typecheck`, `frontend: npm run build` y el paso `frontend: interim typecheck` (que se
retira) en el 8. El coordinador adapta su cadena de aceptación dos veces: en el 8, `compare-gate.py` aprende la
salida de Vitest e identifica cada test por suite y nombre, y el guion del gate pasa a v3 (con línea `rerun`,
validada antes contra la última aceptada); en el 9, `gate-run.sh` corre el
`scripts/gate.sh` del candidato y la regla pasa a "todo verde".

**Tech Stack:** `node:24` (Node v24.24.0, npm 11.21.3, digest
`node@sha256:2eff7bfe375e165896a9398f15ec98647a1882909c9fb31fca16dd3e1dfe3624`) para npm, checks y gate;
`node:24-alpine` en los Dockerfiles; `postgres:16-alpine`. Versiones nuevas en la tabla "Versiones". El anfitrión
(Node 26, npm 12) no corre npm.

**Spec:** `docs/superpowers/specs/2026-12-07-lavado-a-despliegue-y-herramientas-design.md`, secciones 3.2
(herramientas), 3.3 (CI y gate), 3.4 (e2e), 3.7 (lo que A entrega a B), 5 (incrementos 7, 8 y 9), 6 (riesgos) y 8.

## Global Constraints

- Una rama por incremento; gate, pila, revisión de Codex y OK de Nix antes de cada merge (spec 4.1 y 5). El único
  push es el de `lavado-a/09-gate-e2e`, que hace el coordinador en Task 9.6 (decisión de Nix 5); el implementador
  no hace push.
- Copia de trabajo: `.claude/worktrees/lavado-a`, con un solo dueño, el implementador. El coordinador corre gate,
  pila y e2e sobre un `git archive` del commit candidato, nunca sobre la copia.
- npm solo en `node:24`, en contenedor, como el usuario del host, con `-e npm_config_cache=/tmp/npm-cache` y la
  fecha fija. `npm view` no respeta `npm_config_before` (comprobado: `registry/npm-view.txt` resolvió
  typescript-eslint 8.76.0, publicado el 14 a las 17:07Z); las versiones de este plan se eligieron filtrando el campo
  `time` (`registry/npm-view-fecha.txt`). En `package.json` van con `^` (como el resto del repositorio) y el lock
  las fija; `npm install` con la fecha fija resolvió exactamente estas en el prototipo del 7 (M7.1), y cada commit
  lo comprueba con su fila de sha256.
- Cada commit tiene su comprobación propia (rojo una vez y verde una vez donde hay rojo) y su fila de sha256 de los
  `package*.json`. Si un sha256 o un recuento no coincide, se para y se avisa. Las suites completas corren una vez,
  en el gate del coordinador sobre el commit final.
- Sin desactivar reglas en bloque: ni `/* eslint-disable */` de fichero ni reglas apagadas para esquivar errores. Una
  excepción de línea (`// eslint-disable-next-line <regla> -- <motivo>`) solo donde arreglar cambia el
  comportamiento; cada una se lista en el informe y va a C.
- Cambios de comportamiento: no. Lo que el arreglo de un aviso cambiaría para el usuario va a C (spec 3.2).
- Producción y el `.env` del servidor no se tocan; no se lee ningún `.env` real. La pila usa
  `05-impl-a/a2/env-prueba-5`; e2e usa `.env.ci`, versionado y solo con valores de prueba.
- Contenedores: solo los que arranca cada uno, con `--rm` y nombre propio; la pila es `olympus-a2` (13001, 18080,
  18025) y e2e es `olympus-e2e` (puertos en "Decisiones"); `docker ps` antes de levantar. No se toca `velxio`.
- Una sola cadena de aceptación para `lavado` (A y B; `lavado-gate/README.md`).
- Fuera de este plan: imágenes multi-etapa con usuario `node`, `security-headers.conf`, apagado y logs (10); ensayo
  y `docs/despliegue.md` (11); todo lo de B y C.
- Commits en castellano con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (todos traen trabajo escrito
  por Claude). Nunca se añade `.beads`.

## Decisiones de este plan (para la revisión de Codex y el OK de Nix)

1. **ESLint 9.39.5 en backend y frontend**, con `@eslint/js` 9.39.5. ESLint 10.17.0 existe y npm marca toda la
   serie 9 como "no longer supported" (`registry/npm-extra.txt`), pero `eslint-plugin-jsx-a11y` 6.10.2, la última,
   solo acepta ESLint `^3 ... || ^9`. La spec pide ESLint 9 y A6 retuvo 9.39.2 solo porque 9.39.5 cambiaba la salida
   de un paso que ya fallaba; en el 7 ese paso pasa a verde, así que sube a 9.39.5. Decidido por Nix (1).
2. **typescript-eslint 8.75.0** (paquete único, sustituye a `@typescript-eslint/eslint-plugin` y `parser`, que hoy
   resuelven 8.75.0). Su `peerDependencies` pide `typescript >=4.8.4 <6.1.0`: **TypeScript 5.9.3** en el frontend
   (el backend ya lo tiene). Vite 8.4.3 y Vitest 5.1.2 no piden TypeScript. 5.9.3 es la mayor 5.x publicada.
3. **Backend: misma configuración que `.eslintrc.js`**, pasada a `eslint.config.mjs`: `js.configs.recommended`,
   `tseslint.configs.recommended`, `eslint-plugin-prettier/recommended` y las 13 reglas propias con su nivel. Se
   quita `parserOptions.project`: ninguna regla usa tipos. El ámbito sigue siendo solo `.ts` (los `.js` del backend
   y `jest*.config.js` quedan ignorados, como hoy). `lint` pasa a `eslint .` (sin `--ext`).
4. **`tsconfig.build.json`** extiende `tsconfig.json` y excluye `src/**/__tests__/**` (los 66 ficheros de tests y
   utilidades; no hay tests fuera de `__tests__`). `build` usa `tsc -p tsconfig.build.json`; `typecheck` sigue con
   `tsconfig.json`, así que los tests se siguen comprobando.
5. **Vite 8.4.3 con `@vitejs/plugin-react` 6.3.1**, `index.html` en la raíz del frontend, salida `dist/`, puerto de
   desarrollo 3000 con `strictPort` (el de CRA). Tailwind 4 sigue por PostCSS (`postcss.config.js` CommonJS, sin
   `"type": "module"`), como pide la spec; no se usa `@tailwindcss/vite`.
6. **Vitest 5.1.2, jsdom 31.3.0, `@vitest/coverage-v8` 5.1.2**, con `globals: true`, `environment: 'jsdom'`,
   `setupFiles: ['src/setupTests.ts']` y `mockReset: true`, lo más cercano al `resetMocks: true` de CRA
   (`react-scripts/scripts/utils/createJestConfig.js:68`; no es idéntico, ver Task 8.3). `@testing-library/jest-dom` sube a 8.0.0, que exporta
   `./vitest` y pide `vitest >=5 <6`.
7. **La migración de tests es mecánica y sin borrar ninguno**: `jest.` pasa a `vi.` (80 `fn`, 43 `mock`, 18
   `advanceTimersByTime`, 13 `spyOn`, 7 y 7 `useFakeTimers`/`useRealTimers`, 3 `restoreAllMocks`, 3 `mocked`, 1
   `getTimerCount`), `jest.Mock` (10) pasa al tipo `Mock` de `vitest`, `jest.requireActual` (1) a
   `await vi.importActual`, los `import ... from '@jest/globals'` de 15 ficheros a `from 'vitest'`, y los `require(...)`
   dentro de fábricas de `jest.mock` (6 ficheros; M8.2) a fábricas `async` con `await import('react')`. Las fábricas que
   usan variables `mock*` de fuera pasan a `vi.hoisted`. Prueba: 30 ficheros y 161 tests antes y después, con los
   mismos nombres de fichero (`compare-gate.py`).
8. **Tipos de React 18**: `@types/react` 18.3.32 y `@types/react-dom` 18.3.7, a `devDependencies` (hoy 19.0.8 y
   19.0.3 en `dependencies`). La spec dice 18 y el texto de A6 decía 19; Nix elige 18 (2).
9. **ESLint del frontend**: `js.configs.recommended`, `tseslint.configs.recommended` (con `no-explicit-any` y
   `no-unused-vars` en `warn`, como el backend), `react-hooks` 7.1.1 solo con `rules-of-hooks` y `exhaustive-deps`
   en `error`, `jsxA11y.flatConfigs.recommended` 6.10.2 y `eslint-config-prettier` 10.2.0 al final. No se activan
   las 14 reglas del compilador que trae `react-hooks` `recommended` (`set-state-in-effect`, `refs`, `purity`...):
   arreglarlas cambia código con comportamiento; van a C (decisión de Nix 3). Formato: `format:check`, no ESLint.
   Medido (M8.4): `jsxA11y.flatConfigs.recommended` da 79 errores en 7 reglas que CRA no tenía
   (`click-events-have-key-events` 25, `no-static-element-interactions` 22, `label-has-associated-control` 14,
   `mouse-events-have-key-events` 10, `no-noninteractive-element-interactions` 4, `interactive-supports-focus` 3,
   `no-noninteractive-tabindex` 1). Arreglarlas cambia el marcado y el teclado. Decisión de Nix (11, abajo): se dejan en
   `off`, como en el prototipo, y pasan a C, como las del compilador (Task 8.6).
10. **`VITE_API_URL`** sustituye a `REACT_APP_API_URL` en el código (6 ficheros de `src`), el Dockerfile (ARG y
    ENV), `docker-compose.yml` (arg `VITE_API_URL: ${REACT_APP_API_URL:-http://localhost:3001/api}`, la clave del
    `.env` no cambia), CI, `README.md` y `CONTRIBUTING.md`. `process.env.NODE_ENV` (2 ficheros) pasa a
    `import.meta.env.PROD`/`DEV`. `.env.docker.example` no cambia.
11. **Gate v3 en el 8** (coordinador, Anexo D): el frontend recibe también `VITE_API_URL`, se añade
    `frontend: npm run lint` y se quita `frontend: interim typecheck`. Como quita un paso y añade otro que falla en
    la base, lleva línea `rerun` (la base A4.inc7 corrida con v3, CRA con `--verbose` para que nombre sus tests).
    `compare-gate.py` aprende la salida de Vitest y la identidad (suite, nombre) en los dos lados; la línea `rerun`
    se compara con la última aceptada antes de escribirse y solo puede quitar o añadir los pasos que se nombran
    (Task 8.1, Anexo B).
12. **`scripts/gate.sh` en el 9** con los mismos pasos y el mismo formato de cabeceras (`##### paso`,
    `##### exit[paso]=rc`) que el gate v3, más `backend: npm run format:check` si pasa en la base (decisión de Nix 6); acepta
    `backend`, `frontend` o nada (los dos). CI lo llama por partes. `gate-run.sh` corre el del candidato si existe
    (Anexo C). E2E va aparte: `scripts/e2e.sh`, que levanta la pila e2e aislada (override `docker-compose.e2e.yml`,
    proyecto `olympus-e2e`) y corre Playwright en contenedor.
13. **E2E**: `e2e/` con su `package.json` y lock (`@playwright/test` 1.66.0), en la imagen
    `mcr.microsoft.com/playwright:v1.66.0-noble`, solo Chromium en el 9 (WebKit y Firefox cuando B los necesite);
    Caddy de prueba `caddy:2.11.9-alpine` con `tls internal` y `ignoreHTTPSErrors: true` en Playwright (solo e2e);
    Mailpit `axllent/mailpit:v1.35.1` (la pila de A2 usa `latest`). Proyecto compose `olympus-e2e`, puertos en
    127.0.0.1: 18443 (Caddy) y 18026 (Mailpit). Un solo origen en todo el e2e: `https://localhost:18443` para el
    navegador, `APP_URL`, `ALLOWED_ORIGINS`, `API_URL` y los enlaces del correo; Playwright corre con
    `--network host` y no usa nombres internos de compose.
14. **Límites**: un `RATE_LIMIT_<LIMITADOR>_MAX` por limitador (8), validado en `backend/src/config/env.ts` como
    entero positivo opcional, con los máximos de hoy por defecto; las ventanas no cambian (decisión de Nix 7). `.env.ci`
    los sube y `docker-compose.yml` los pasa al backend (su `environment` es una lista cerrada). Siguen activos en e2e porque la pila corre con `NODE_ENV=production`.
15. **Acciones de GitHub**: `actions/checkout@v7`, `actions/setup-node@v7`, `actions/upload-artifact@v7`
    (`registry/actions.txt`: v7.0.1, v7.2.0, v7.0.2); se revisan otra vez al implementar el 9 (spec 3.3).
16. **Fragmento viejo: aviso, sin recarga automática** (Task 8.7, decisión de Nix 4). Desviación de la spec 6
    aprobada por Nix, más segura: el 8 no recarga nunca solo y no puede perder lo que no se ha guardado; la recarga
    única con la comprobación de nota sin guardar va entera a C.

## Hechos comprobados al escribir el plan (en fa43ae9, A3.inc6)

- Última línea de `accepted.tsv`: `fa43ae9...` `A3.inc6`, `05-impl-a/inc6/fa43ae954bff/gate/node24-run.txt`.
  Su `compare.md`: backend `test:ci` 506/506 en 52 suites, `test:pg` 125/125 en 9, frontend `test:ci` 161/161 en
  30 suites (0 tests con nombre: CRA no imprime marcas sin `--verbose`). Fallan, heredados: `backend: npm run lint`
  (2), `frontend: npm run typecheck` (2), `frontend: interim typecheck` (2) y `frontend: npm run build` (1).
- `backend: npm run lint` no llega a mirar el código: ESLint 9.39.2 dice "couldn't find an eslint.config.(js|mjs|
  cjs) file" (`node24-run.txt`, línea 969). Con la configuración plana del plan, ESLint 9.39.5 da 223 errores y 130 avisos (M7.2, `inc7-plan/mediciones/M7.2.txt`).
- `frontend: npm run typecheck`: TypeScript 4.9.5 no conoce `moduleResolution: bundler`,
  `allowImportingTsExtensions` ni la combinación con `resolveJsonModule` (TS6046, TS5023, TS5070).
- `frontend: interim typecheck`: unos 515 errores; 468 son globales de Jest sin tipos (TS2304 251, TS2582 126,
  TS2708 91). Del código, fuera de tests: `RefObject<X | null>` contra `RefObject<HTMLElement>` en 8 sitios (efecto
  de `useRef` con tipos 19; con los tipos 18 desaparece, M8.3), la clave duplicada de
  `BulkActionsMenu.tsx:165`, `images` en `NotesContent.tsx` 172 y 175, `Groups.tsx` (5), `Notes.tsx` (5),
  `Trash.tsx:95`, `GroupOfMembersList.tsx:41`, `useNoteGroups.ts:78`, `accountService.ts:142` (2) y
  `apiError.ts:28`.
- `frontend: npm run build` (CI=true) falla en el ESLint de CRA: `no-dupe-keys` en `BulkActionsMenu.tsx:165`,
  `exhaustive-deps` en `DateFilter.tsx:69`, `NoteCard.tsx:76`, `NoteSort.tsx:101` y `Notes.tsx:146`, y
  `anchor-is-valid` en `Login.tsx` 275 y 388. Son los avisos de la spec 3.2.
- Frontend: 30 ficheros de test; 22 usan `jest.*` y 14 importan de `@jest/globals` (los de B ya mezclados); 7
  usan temporizadores falsos (entre ellos `AuthContext.logoutRaces.test.tsx`, con promesas controladas). La spec 6
  habla de "96 tests migrados": la cifra de hoy es 161.
- `App.tsx` carga 9 páginas con `lazy`. `nginx.conf` sirve `index.html` sin caché y los recursos con `expires 1y`.
- `public/index.html`: `lang="en"`, descripción de CRA, `%PUBLIC_URL%` y un `logo192.png` que no existe.
- `backend/src/middleware/rateLimiter.ts`: 8 limitadores (login 5/15 min, reset 3/15 min, confirmación de reset
  3/15 min, general 100/15 min, estricto 10/15 min, contacto 5/60 min, registro 3/60 min, uploads 300/15 min), todos
  saltados fuera de `production`.
- `.claude/CLAUDE.md` del proyecto no está versionado (`.gitignore:39` ignora `.claude/`): su línea del stack no
  puede ir en un commit; la corrige el coordinador fuera de git al cerrar el 8 (decisión de Nix 8).
- `docker-compose.yml` no tiene Mailpit ni Caddy; la pila de A2 arranca Mailpit aparte.
- Paquetes base (sha256 de `backend/package.json`, `backend/package-lock.json`, `frontend/package.json`,
  `frontend/package-lock.json` en fa43ae9): `36039e45...`, `4ff888e9...`, `280e1905...`, `607071ec...` (la fila 6
  de A6).

## Versiones

Fecha fija `2026-12-14T11:17:30Z`; "resuelta" es la mayor del rango publicada antes de esa fecha
(`registry/npm-view-fecha.txt`, `registry/npm-extra.txt`, `registry/images.txt`, `registry/actions.txt`).

| Paquete o imagen | Versión | Publicada | Notas |
|---|---|---|---|
| eslint, @eslint/js | 9.39.5 | 2026-07-10 | npm: "no longer supported" en toda la 9 (decisión 1) |
| typescript-eslint | 8.75.0 | 2026-12-07 | 8.76.0 es posterior a la fecha; peer TS `<6.1.0`, ESLint `^9 \|\| ^10` |
| globals | 17.15.0 | 2026-12-01 | |
| eslint-config-prettier | 10.2.0 | 2026-12-08 | ya en el lock del backend |
| eslint-plugin-prettier | 5.5.7 | 2026-10-13 | ya en el lock del backend |
| eslint-plugin-react-hooks | 7.1.1 | 2026-04-17 | `configs.flat.recommended` trae 16 reglas: 2 clásicas y 14 del compilador (decisión 9) |
| eslint-plugin-jsx-a11y | 6.10.2 | 2024-10-26 | `flatConfigs.recommended`; peer ESLint hasta 9 |
| vite | 8.4.3 | 2026-12-14 09:25Z | Node `^20.19.0 \|\| >=22.12.0` |
| @vitejs/plugin-react | 6.3.1 | 2026-12-02 | peer `vite ^8.0.0`; los demás peers son opcionales |
| vitest, @vitest/coverage-v8 | 5.1.2 | 2026-11-25 | peer `vite ^6.4 \|\| ^7 \|\| ^8`; Node `^24` |
| jsdom | 31.3.0 | 2026-12-13 | Node `^24.15.0` (el gate tiene 24.24.0) |
| typescript | 5.9.3 | 2025-09-30 | mayor 5.x; 7.0.2 existe pero la spec pide 5 |
| @types/react | 18.3.32 | 2026-11-24 | 18.3.33 es posterior a la fecha |
| @types/react-dom | 18.3.7 | 2025-04-30 | peer `@types/react ^18.0.0` |
| @testing-library/jest-dom | 8.0.0 | 2026-11-19 | peer `vitest >=5 <6`, `@testing-library/dom >=10 <11` |
| @testing-library/react, user-event | 16.3.3, 14.6.15 | | ya en el lock; sin cambio |
| @playwright/test | 1.66.0 | 2026-12-10 | imagen `mcr.microsoft.com/playwright:v1.66.0-noble` (amd64, arm64) |
| caddy | `2.11.9-alpine` | 2026-11-05 | `caddy@sha256:003a9780...` (amd64), binario v2.11.9 |
| axllent/mailpit | `v1.35.1` | 2026-12-13 | `latest` es v1.35.1 (`axllent/mailpit@sha256:1f1a1099...`) |

Prettier sigue en 3.8.1 (backend) y 3.8.3 (frontend), como dejó A6.

## Ficheros

**Incremento 7.** Crea `backend/eslint.config.mjs`, `backend/tsconfig.build.json`. Borra `backend/.eslintrc.js`.
Cambia `backend/package.json` y `package-lock.json` (devDeps y scripts `lint`, `lint:fix`, `build`) y los
ficheros de `backend/src` que tengan errores (M7.2: `curly` en código y tests, los 8 tests con `require(` y
`note.schema.ts`).

**Incremento 8.** Crea `frontend/index.html` (desde `public/index.html`), `frontend/vite.config.mts`,
`frontend/src/vite-env.d.ts`, `frontend/eslint.config.mjs`, `frontend/src/lazyPage.tsx` y su test. Borra `frontend/public/index.html`. Cambia `frontend/package.json` y lock,
`frontend/tsconfig.json`, `frontend/Dockerfile` (ARG/ENV y `COPY --from=builder /app/dist`),
`docker-compose.yml`, `.github/workflows/ci.yml` (lo mínimo para que siga en pie hasta el 9), `README.md`, `frontend/README.md`,
`CONTRIBUTING.md`, `frontend/src/setupTests.ts`, los 30 tests, los 6 ficheros con `REACT_APP_API_URL` y los 2 con
`NODE_ENV`, `App.tsx` y los ficheros con errores de tipos o de lint (lista en M8.3 y M8.4).

**Incremento 9.** Crea `scripts/gate.sh`, `scripts/e2e.sh`, `.env.ci`, `e2e/package.json`, `e2e/package-lock.json`,
`e2e/playwright.config.ts`, `e2e/tsconfig.json`, `e2e/helpers/*.ts`, `e2e/tests/*.spec.ts`, `e2e/Caddyfile`,
`docker-compose.e2e.yml` (override; Task 9.3). Cambia
`.github/workflows/ci.yml` (nuevo), `backend/src/middleware/rateLimiter.ts`, `backend/src/config/env.ts`, sus
tests, `docker-compose.yml` (solo las 8 variables de límites), `.env.docker.example`, `backend/.env.example`, `.prettierignore` (`e2e/test-results`, `e2e/playwright-report`) y `.gitignore`.

Primeros 8 caracteres del sha256 de `backend/package.json`, `backend/package-lock.json`, `frontend/package.json` y
`frontend/package-lock.json`, en ese orden:

| Commit | Prefijos |
|---|---|
| base (fa43ae9) | `36039e45 4ff888e9 280e1905 607071ec` |
| 7.1 | `0917ae81 1648f73d 280e1905 607071ec` (M7.1, con los scripts `lint` y `lint:fix`) |
| 7.3 | `a12722f2 1648f73d 280e1905 607071ec` (`build` con `tsconfig.build.json`; `mediciones/informe-inc7.md`) |
| 8.3 | se mide en el build (M8.1; el prototipo midió solo el final del 8) |
| final del 8 | `a12722f2 1648f73d 9b476d40 caf09ed0` (P8 con 8.3 a 8.7 y `--reporter=verbose` en `test:ci`; `mediciones/M8.1-verbose.txt`; sin él, `ab1ab8e4`, `M8.1.txt`) |
| 9.x (`e2e/package*.json` aparte) | se mide en el build (M9.1) |

## Preparación común (implementador, al empezar cada incremento)

```bash
R=$HOME/Education/DAW/TFG-gestor-notas-Rodrigo-Juanjo/TFG-gestor-notas-Rodrigo-Juanjo
cd "$R/.claude/worktrees/lavado-a"; git status --porcelain
git switch -c lavado-a/0N-<nombre> lavado; git log --oneline -1
rm -rf backend/node_modules backend/dist backend/coverage frontend/node_modules frontend/build frontend/dist frontend/coverage e2e/node_modules
export SCRATCH=$(mktemp -d "${TMPDIR:-/tmp}/lavado-a4.XXXXXX")
cat > "$SCRATCH/a4.sh" <<'EOF'
R=$HOME/Education/DAW/TFG-gestor-notas-Rodrigo-Juanjo/TFG-gestor-notas-Rodrigo-Juanjo
WA=$R/.claude/worktrees/lavado-a; WL=$R/.claude/worktrees/lavado
E=$HOME/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul
EV=$E/05-impl-a/inc7-plan
BASE=$E/$(tail -n 1 $E/lavado-gate/accepted.tsv | cut -f3)
npm24() { local d=$1; shift
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/tmp/npm-cache \
    -e npm_config_before=2026-12-14T11:17:30Z -e npm_config_audit=false -e npm_config_fund=false \
    -e npm_config_update_notifier=false -v "$PWD":/w -w "/w/$d" node:24 npm "$@"; }
jb() { docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/tmp/npm-cache -e NODE_ENV=test \
    -e JWT_SECRET=test-jwt-secret-key-for-ci-pipeline-only-32chars -e DB_HOST=localhost \
    -e DB_USER=test -e DB_PASSWORD=test -e DB_NAME=test -v "$PWD":/w -w /w/backend node:24 "$@"; }
jf() { docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/tmp/npm-cache -e CI=true \
    -e REACT_APP_API_URL=http://localhost:3001/api -e VITE_API_URL=http://localhost:3001/api \
    -v "$PWD":/w -w /w/frontend node:24 "$@"; }
nuevas() { python3 -I $E/05-impl-a/inc6-plan/herramientas/nuevas.py $E/05-impl-a/tools/compare-gate.py "$BASE" "$1" "$2"; }
# sha <commit> [4 prefijos de la tabla]: sin prefijos solo imprime los medidos (filas "se mide en el build")
sha() { local tag=$1; shift; local got; got=$(sha256sum backend/package.json backend/package-lock.json \
    frontend/package.json frontend/package-lock.json | cut -c1-8 | paste -sd' ' -)
  if [ $# -eq 0 ]; then echo "sha $tag medido: $got"; elif [ "$got" = "$*" ]; then echo "sha $tag ok"
  else echo "sha $tag DISTINTO: $got (esperado $*)"; return 1; fi; }
EOF
. "$SCRATCH/a4.sh"; echo "$BASE"
```

Expected: `git status` vacío; la punta de `lavado` es la última línea de `accepted.tsv`; `sha base <fila>` da `sha base
ok` con la fila de fa43ae9 en el 7, la de 7.3 en el 8 y la del final del 8 en el 9. Cada bloque empieza con
`. <SCRATCH>/a4.sh; cd "$WA"`.

## Incremento 7: ESLint 9 plano en el backend y `tsconfig.build.json` (`lavado-a/07-eslint`)

### Task 7.1: dependencias y configuración plana (commit 1)

**Files:** crear `backend/eslint.config.mjs`; borrar `backend/.eslintrc.js`; cambiar `backend/package.json` y lock.

- [ ] **Step 1: Dependencias**

```bash
npm24 backend uninstall @typescript-eslint/eslint-plugin @typescript-eslint/parser
npm24 backend install --save-dev --save-exact=false eslint@^9.39.5 @eslint/js@^9.39.5 typescript-eslint@^8.75.0 globals@^17.15.0
```

Expected: `npm24 backend ls typescript-eslint eslint` da 8.75.0 y 9.39.5 (M7.1, `inc7-plan/mediciones/M7.1.txt`). En el lock solo cambian `@eslint/js`, `eslint` y `globals`
(14.0.0 a 17.15.0; 14.0.0 sigue anidado bajo `@eslint/eslintrc`), y entra `typescript-eslint`.

- [ ] **Step 2: `eslint.config.mjs`**

```js
// @ts-check
import { defineConfig, globalIgnores } from 'eslint/config';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettierRecommended from 'eslint-plugin-prettier/recommended';
import globals from 'globals';

export default defineConfig(
  globalIgnores(['node_modules/', 'dist/', 'coverage/', '**/*.d.ts', '**/*.js', '**/*.cjs', '**/*.mjs']),
  js.configs.recommended,
  tseslint.configs.recommended,
  prettierRecommended,
  {
    files: ['**/*.ts'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node, ...globals.es2021, ...globals.jest },
    },
    rules: {
      'prettier/prettier': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-non-null-assertion': 'warn',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'no-debugger': 'warn',
      'prefer-const': 'warn',
      'no-var': 'error',
      eqeqeq: ['error', 'always'],
      curly: ['error', 'all'],
      '@typescript-eslint/no-namespace': ['error', { allowDeclarations: true }],
    },
  }
);
```

`no-namespace` admite declaraciones porque sus 2 errores (M7.2) son bloques `declare global { namespace ... }` que
amplían tipos (`src/middleware/auth.ts:7`, `src/__tests__/setup.ts:78`), no espacios de nombres de código.

Se usa `defineConfig` de `eslint/config` (lo exporta ESLint 9.39.5) y no `tseslint.config`, que typescript-eslint
8.75.0 marca `@deprecated` en favor de aquel (`inc7-plan/registry/tarballs-f1.txt`). Scripts: `"lint": "eslint ."`,
`"lint:fix": "eslint . --fix"`. Se borra `.eslintrc.js`. Con los scripts ya puestos, `sha 7.1 0917ae81 1648f73d
280e1905 607071ec` da `sha 7.1 ok`.

- [ ] **Step 3: Rojo**

```bash
jb npx eslint . -f json -o /w/backend/eslint-7.json; echo "rc=$?"
python3 -c 'import json,collections;d=json.load(open("backend/eslint-7.json"));c=collections.Counter((m["ruleId"],m["severity"]) for f in d for m in f["messages"]);[print(n,r,s) for (r,s),n in c.most_common()]'
rm backend/eslint-7.json
```

Expected (M7.2): `rc=1` con 221 errores, `curly` 201, `@typescript-eslint/no-require-imports` 19 (en 8 tests) y
`no-useless-escape` 1 (la medición, hecha antes de la excepción de `no-namespace`, dio además 2 de esa regla: 223);
y 130 avisos, `no-non-null-assertion` 77, `no-unused-vars` 28, `no-explicit-any` 16,
`prefer-const` 6, 2 directivas `eslint-disable` sin uso y `no-console` 1.

- [ ] **Step 4: Commit 1**: `build(backend): ESLint 9 con configuración plana` (sin arreglos todavía; el lint
  falla como en la base, pero ya con errores de código).

### Task 7.2: los errores de ESLint (commit 2)

- [ ] **Step 1: Arreglar por regla** (lo hecho en el prototipo, M7.3):
  - `curly` (201): `eslint --fix` limitado a `curly` y `prettier/prettier`; solo añade llaves.
  - `no-require-imports` (19): `require(` pasa a `jest.requireActual` o `jest.requireMock` en los 8 tests, y se
    borran las 2 directivas `no-var-requires` que quedan sin uso en `middleware.upload.test.ts`.
  - `no-useless-escape` (1): `[\w.\-]` pasa a `[\w.-]` en `src/validation/schemas/note.schema.ts`, la misma clase
    de caracteres.
  Ningún cambio en código de producción que altere su comportamiento; si un error lo exige, se para y se pregunta.
- [ ] **Step 2: Verde**: `jb npx eslint .; echo rc=$?` da `rc=0`, 0 errores y 128 avisos (77, 28, 16, 6
  y 1) y 0 excepciones de línea (M7.3, `inc7-plan/mediciones/M7.3.txt`); `jb npx tsc --noEmit` da 0; `jb npx jest <tests tocados>`
  sin los de `pg` da 7 suites y 80 tests en verde.
- [ ] **Step 3: Commit 2**: `fix(backend): errores de ESLint 9 (<reglas>)`.

### Task 7.3: `tsconfig.build.json` (commit 3)

- [ ] **Step 1: Rojo**: `jb npm run build && find backend/dist -path '*__tests__*' -name '*.js' | wc -l` da
  66 (M7.4: en la base `dist/` tiene 142 ficheros, 66 de ellos bajo `__tests__`, un `.js` por cada `.ts`). Con
  `tsconfig.build.json`, 76 y 0, y siguen `index.js`, `migrate.js` y `templates/emails/reminder.ejs`.
- [ ] **Step 2: El fichero**

```json
{
  "extends": "./tsconfig.json",
  "exclude": ["node_modules", "src/**/__tests__/**"]
}
```

`"build": "tsc -p tsconfig.build.json"`; `postbuild` no cambia (copia `src/templates`).

- [ ] **Step 3: Verde**: `rm -rf backend/dist && jb npm run build && find backend/dist -path '*__tests__*' -name
  '*.js' | wc -l` da 0 (`tsc` no borra lo que ya hay en `dist/`); `sha 7.3 a12722f2 1648f73d 280e1905 607071ec` ok; `ls backend/dist/index.js backend/dist/migrate.js
  backend/dist/templates/emails/reminder.ejs` existe; total de ficheros en `dist/` antes y después en el informe
  (M7.4). `jb npm run typecheck` sigue en 0 y sigue mirando los tests.
- [ ] **Step 4: Commit 3**: `build(backend): tsconfig.build.json deja los tests fuera de dist`.

### Task 7.4: comprobación final (implementador)

Formato de los ficheros nuevos: `docker run --rm --user "$(id -u):$(id -g)" -v "$PWD":/w -w /w node:24 npx -y
prettier@3.8.1 --check backend/eslint.config.mjs backend/tsconfig.build.json`. Informe al coordinador (200 a 500
palabras): commits, recuentos rojo y verde, excepciones de línea con motivo, sha.

### Task 7.5: aceptación (coordinador)

- [ ] **Step 1: Gate** con `gate-run-locked.sh` como en A6 Task 9, carpeta `05-impl-a/inc7/<sha12>/gate`.
- [ ] **Step 2: Comparación** (`gate-compare.sh`). Expected, contra A3.inc6:

```text
| backend: npm ci | 0 | 0 | ok | 1 new warning lines (listed below) |
| backend: npm run test:ci | 0 | 0 | ok | tests 506 -> 506/506; suites 52, named tests 506 |
| backend: npm run lint | 2 | 0 | ok |  |
| backend: npm run typecheck | 0 | 0 | ok |  |
| backend: npm run build | 0 | 0 | ok |  |
| backend: npm run test:pg | 0 | 0 | ok | tests 125 -> 125/125; suites 9, named tests 125 |
(frontend igual que en A3.inc6: typecheck 2, interim 2 y build 1 con la misma salida)
VERDICT: acceptable (no new failure)
```

Es la salida del prototipo (M7.5, `inc7-plan/mediciones/M7.5/compare.md`, con una copia de `gate-run.sh` que lee un
directorio). La línea nueva de `npm ci` es `npm warn deprecated eslint@9.39.5: This version is no longer
supported`, consecuencia aceptada de la decisión de Nix 1; se anota al aceptar.

- [ ] **Step 3: Pila**: `stack-check.sh` con `env-prueba-5`, 27 `ok` y `STACK OK` (la imagen del backend se
  construye con el `build` nuevo; prueba que `dist/` sin tests arranca).
- [ ] **Step 4: Codex** revisa `git diff $(git merge-base lavado $C) $C` con este plan y la evidencia.
- [ ] **Step 5: OK de Nix, `merge --ff-only` y línea `A4.inc7`** en `accepted.tsv`, como A6 Task 9 Step 5.

## Incremento 8: Vite, Vitest, TypeScript 5 y `VITE_*` (`lavado-a/08-vite`)

### Task 8.1: la cadena de aceptación para Vitest (coordinador, antes del implementador)

- [ ] **Step 1**: aplicar el Anexo B a `05-impl-a/tools/compare-gate.py` (sobre el que esté en vigor, con la fecha
  anclada de `inc7-plan/compare-gate-fecha/propuesta-v2.diff` si ya se aplicó; prototipo:
  `inc7-plan/herramientas/compare-gate-a4-v2.py`, pruebas en `herramientas/pruebas-v2/`). Medido (M8.8): A3.inc6 contra sí misma da la misma salida que el
  original (26 pasos, acceptable); el gate v3 sobre el prototipo del 8 contra A3.inc6 encuentra las 30 rutas de suite
  de CRA en Vitest más `src/lazyPage.test.tsx`, `tests 161 -> 164/164; suites 31`, y sale REJECTED solo por el paso
  `frontend: interim typecheck`, que v3 quita (`mediciones/M8.8-parte2.txt`). Por eso la aceptación del 8 compara
  contra la línea `rerun` de v3 (Step 3), que tampoco lo tiene. El reporter por defecto de Vitest solo nombra los
  tests lentos, así que los nombres cambian entre pasadas (9 en la final, 6 más en la primera): `test:ci` usa
  `--reporter=verbose` (Task 8.3) y el implementador comprueba que `compare-gate-a4.py` los cuenta (se mide en el
  build, M8.8).
- [ ] **Step 2**: gate v3 (Anexo D) bajo el cerrojo, con párrafo en el README de `lavado-gate`.
- [ ] **Step 3: `rerun`**: correr v3 sobre `A4.inc7` en una carpeta `05-impl-a/inc8/rerun-<sha12>/gate` y,
  antes de escribir la línea, compararla con la aceptada de `A4.inc7`:

```bash
D=$E/05-impl-a/inc8/rerun-<sha12>/gate
$E/lavado-gate/gate-compare.sh $D/node24-run.txt $D/compare-rerun.md --dropped "frontend: interim typecheck" \
  --new-may-fail "frontend: npm run lint" --require-names "frontend: npm run test:ci"
```

  Expected: `VERDICT: acceptable`, con `interim typecheck` como `dropped`, `frontend: npm run lint` rc 1 ("Missing
  script", `mediciones/M8.9-P7.txt`) y `frontend: npm run test:ci` con `named tests 161`; el resto, igual que la
  aceptación del 7. Cualquier otro paso ausente o en rojo la rechaza (prueba T4b: quitar `backend: npm run lint`
  da `BAD ARGUMENTS`; T5: una pasada de CRA sin nombres da REJECTED). Solo entonces se añade la línea `rerun`
  según el README.

### Task 8.2: capturas "antes" (coordinador)

Con la pila de A2 levantada sobre `A4.inc7` (`stack-check.sh` sin bajarla al final), un contenedor
`mcr.microsoft.com/playwright:v1.66.0-noble` en la red `olympus-a2_app` registra un usuario de prueba, crea una
nota, un recordatorio y un grupo, y captura a 1280x800 y 390x844: Home, Login, Notas, Papelera, Recordatorios,
Grupos, Ajustes, ForgotPassword y ResetPassword (con un token de Mailpit). El guion,
`05-impl-a/inc8/herramientas/capturas.mjs`, se copia de `inc7-plan/herramientas/capturas.mjs` (M8.6: 18 capturas
por lado, 0 errores de consola). Salida en `05-impl-a/inc8/capturas/antes/`. El prototipo mostró que
`stack-check.sh` baja la pila al acabar y quita Mailpit: la copia del coordinador añade `KEEP_UP=1`, y los
`container_name` sin prefijo de `docker-compose.yml` necesitan un override para no chocar con otra pila
(`mediciones/stack-check-a4.sh`).

**Punto abierto para el build** (M8.6, `mediciones/M8.6/diferencias.txt`): de 18 pares, 12 son idénticos y 3
pantallas cambian (login, notas y papelera, en los dos tamaños):

1. Login: "Regístrate" sale subrayado, porque el CSS del botón nuevo (`.linkTxt p button`) lleva
   `text-decoration: underline` y el del enlace no. Se corrige sin preguntar (Task 8.6).
2. Notas y Papelera: una línea sobre "Papelera" en la barra lateral (`GroupSidebar.tsx:108`, `border-t`).
3. Papelera: la cabecera cambia de reparto (texto en 2 líneas en vez de 3, botones más pequeños).

Causa probable de 2 y 3, sin cerrar: con Vite, PostCSS aplica Tailwind 4 de verdad y genera utilidades
(`border-t`, `flex`, `mr-4`) que el build de CRA no generaba. El build CRA de control quedó sin hacer. El
implementador confirma la causa en su build. Si es Tailwind, el coordinador pasa a Nix los pares de capturas
(`M8.6/antes/` y `M8.6/despues/`, mismo nombre) para que decida entre aceptar el aspecto nuevo o mantener el de
ahora; mientras no decida, el 8 no se acepta.

### Task 8.3: Vite, Vitest y TypeScript 5 (commit 1)

**Files:** `frontend/package.json` y lock, `vite.config.mts`, `index.html`, `src/vite-env.d.ts`, `tsconfig.json`,
`src/setupTests.ts`, los 30 tests, `Dockerfile` (solo `COPY ... /app/dist`), `src/index.tsx` si hace falta.

- [ ] **Step 1: Dependencias**

```bash
npm24 frontend uninstall react-scripts @types/react @types/react-dom
npm24 frontend install --save-dev vite@^8.4.3 @vitejs/plugin-react@^6.3.1 vitest@^5.1.2 @vitest/coverage-v8@^5.1.2 \
  jsdom@^31.3.0 typescript@^5.9.3 @types/react@^18.3.32 @types/react-dom@^18.3.7 @testing-library/jest-dom@^8.0.0
npm24 frontend ls nth-check semver @tootallnate/once underscore serialize-javascript uuid
```

Los `overrides` cuyo paquete ya no aparece en el árbol se quitan; los demás se quedan. Medido (M8.1): tras quitar
`react-scripts` no queda ninguno de los 6, así que se quitan todos. `semver` vuelve con la Task 8.6 (6.3.2 por
`@babel/core` y 7.8.6 por `typescript-eslint`), fuera del rango de CVE-2022-25883; no se repone su override, que
forzaría 7.x en `@babel/core`. `eslintConfig` de
`package.json` se quita (lo sustituye el commit 4). `browserslist` se queda (lo usa `autoprefixer`). Scripts:
`"start": "vite"`, `"build": "vite build"` (los tipos los comprueba su propio paso del gate, `typecheck`),
`"preview": "vite preview"`, `"test": "vitest"`, `"test:ci": "vitest run --coverage --reporter=verbose"`, `"typecheck": "tsc
--noEmit"`; fuera `eject`.

- [ ] **Step 2: Configuración**

```ts
// vite.config.mts
/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 3000, strictPort: true },
  build: { outDir: 'dist' },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['src/setupTests.ts'],
    mockReset: true,
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    coverage: { provider: 'v8', reportsDirectory: 'coverage' },
  },
});
```

La referencia `vitest/config` compila (M8.2). El fichero es `vite.config.mts`: con `.ts`, Vite 8.4.3 avisa de
"ESM syntax in a file loaded as CommonJS" en `build` y en `vitest`; con `.mts`, 0 avisos (M8.5). `tsconfig.json`
incluye solo `src`, así que `typecheck` no lo mira. `mockReset: true` no es igual que el `resetMocks` de CRA: en
Vitest vuelve a la implementación original de `vi.fn(impl)` en lugar de dejarla vacía (observación del
prototipo; los 161 tests pasan igual). `index.html` pasa a
la raíz sin `%PUBLIC_URL%` (rutas `/`), con `<script type="module" src="/src/index.tsx"></script>`, `lang="es"`,
descripción real y sin `logo192.png` (spec 3.2). `src/vite-env.d.ts`: `/// <reference types="vite/client" />` y la
interfaz `ImportMetaEnv` con `readonly VITE_API_URL: string`. `tsconfig.json`: `"types": ["vite/client",
"vitest/globals"]`; el resto sigue. `setupTests.ts`: `import '@testing-library/jest-dom/vitest'`, `jest.fn` a
`vi.fn` y un global `jest` con `advanceTimersByTime` sobre `vi` (`Object.defineProperty(globalThis, 'jest', ...)`,
como en `mediciones/P8.patch`). Sin él fallan 11 tests de 3 ficheros: `waitFor` de Testing Library solo avanza los
temporizadores falsos si existe el global `jest` (`@testing-library/dom`, `jestFakeTimersAreEnabled`; M8.2).

- [ ] **Step 3: Tests** (decisión 7). Cambio mecánico con `sed` por fichero y revisión a mano de las fábricas de
  `vi.mock` (6 ficheros con `require(`, entre ellos `Header.test.tsx`, `AuthContext.logoutRaces.test.tsx`,
  `Groups.export.test.tsx`, `Groups.recipient.test.tsx` y `ResetPassword.test.tsx`; la lista exacta en
  `mediciones/P8.patch`). Del prototipo (M8.2): `{ virtual: true }` se quita; los mocks `() => () => null` de un
  módulo con export por defecto pasan a `() => ({ default: () => null })`; `jest.fn<R, A>` (Jest: primero el
  retorno, después los argumentos) pasa a `vi.fn<(...args: A) => R>`. El prototipo lo invirtió en
  `ResetPassword.test.tsx:8` y de ahí salen 2 de los 24 errores de M8.3 (líneas 79 y 80, TS2558 y TS2345). Los temporizadores falsos de
  Vitest no fingen `queueMicrotask` ni `nextTick` por defecto, igual que los "modern" de Jest 27; si
  `AuthContext.logoutRaces` cambia de resultado, se para y se estudia (M8.2).
- [ ] **Step 4: Verde**

```bash
jf npx vitest run 2>&1 | tee $SCRATCH/vitest-8.1.txt | tail -n 8
jf npx vite build 2>&1 | tee $SCRATCH/build-8.1.txt | tail -n 15; grep -c DEP0176 $SCRATCH/build-8.1.txt
```

Expected: `Test Files  30 passed (30)` y `Tests  161 passed (161)` (M8.2, con el global `jest`); build con rc 0,
`dist/index.html`, 0 líneas DEP0176 y 0 avisos con `vite.config.mts` (M8.5: 190 módulos, 355 ms; con `.ts`, 1
aviso). `sha 8.3` imprime los prefijos para el informe (fila "se mide en el build").

- [ ] **Step 5: Commit 1**: `build(frontend): Vite, Vitest y TypeScript 5 en lugar de CRA`.

### Task 8.4: `VITE_API_URL` (commit 2)

`REACT_APP_API_URL` a `import.meta.env.VITE_API_URL` en `config.ts`, `NoteImage.tsx`, `useImageLoader.ts`,
`Trash.tsx`, `api.ts` y `auth.ts`; `process.env.NODE_ENV` a `import.meta.env.PROD`/`DEV` en `config.ts` y
`clientLogger.ts` (mismo significado: `production` es `PROD`). `config.ts` lee además `process.env.API_URL`
(`BASE_URL`) y `process.env.FRONT_URL`, que CRA nunca expone (hoy valen `undefined`; `accountService.ts:135` usa
`BASE_URL` y por eso su `replace` no hace nada). Con Vite, `process` no existe en el navegador: se sustituyen
conservando el valor de hoy (`undefined`) y el fallo latente va como nota para C. `Dockerfile`: `ARG VITE_API_URL=...`, `ENV
VITE_API_URL=$VITE_API_URL`, fuera `ENV CI=false`. `docker-compose.yml`: arg `VITE_API_URL:
${REACT_APP_API_URL:-http://localhost:3001/api}`. `ci.yml`: los pasos del frontend pasan a `npm run test:ci` y
`npm run build` con `VITE_API_URL`. `README.md` (92, 175) y `CONTRIBUTING.md` (23): `VITE_API_URL` en
`frontend/.env`; `frontend/README.md` sigue con el texto de CRA y pasa a Vite. Rojo: `git grep -n "REACT_APP_\|process\.env" -- frontend/src` lista 8 ficheros; verde: solo
`config.ts` si conserva un comentario, nada más. `jf npx vitest run` igual que en 8.3. Commit:
`refactor(frontend): VITE_API_URL en lugar de REACT_APP_API_URL`.

### Task 8.5: errores de tipos (commit 3)

Rojo: `jf npx tsc --noEmit --pretty false | grep -c "error TS"` da 22 (M8.3 midió 24 con el `vi.fn` invertido del prototipo; con la conversión de 8.3 sus 2 no salen:
inferido, se confirma en el build). Los 8 de
`RefObject` y el de `apiError.ts:28` desaparecen con los tipos 18; salen 2 de `NodeJS` (`BulkActionsMenu.tsx:27`,
`NoteActionsMenuBase.tsx:59`, porque `types` ya no trae `node`) y 2 en tests (`User` sin `created_at` ni
`updated_at`). Se arreglan sin cambiar comportamiento: `images` en `NotesContent.tsx`,
`Groups.tsx`, `Notes.tsx`, `Trash.tsx`, `GroupOfMembersList.tsx`, parámetros sin tipo, los de `NodeJS` y los de
tests. La clave duplicada `borderLeft` de `BulkActionsMenu.tsx` tiene el mismo valor en las líneas 159 y 165; se
borra la de la 165. Verde: 0 errores; `vitest run` igual. Commit:
`fix(frontend): errores de TypeScript 5 con los tipos de React 18`.

### Task 8.6: ESLint del frontend (commit 4)

`npm24 frontend install --save-dev eslint@^9.39.5 @eslint/js@^9.39.5 typescript-eslint@^8.75.0 globals@^17.15.0
eslint-plugin-react-hooks@^7.1.1 eslint-plugin-jsx-a11y@^6.10.2 eslint-config-prettier@^10.2.0`;
`frontend/eslint.config.mjs` según la decisión 9 (`files: ['src/**/*.{ts,tsx}']`, `globals.browser`, y en los tests
`globals.vitest`, que globals 17.15.0 trae: `tarballs-f1.txt`); `"lint":
"eslint ."`. Rojo (M8.4): 145 mensajes, 90 errores y 55 avisos; 79 errores son de las 7 reglas de `jsx-a11y` de la
decisión 9, y el resto `exhaustive-deps` 4, `prefer-const` 4, `anchor-is-valid` 2, `no-unused-expressions` 1,
`no-unused-vars` 54 avisos y `no-explicit-any` 1. Las 7 reglas de `jsx-a11y` se dejan en `off` y pasan a C
(decisión de Nix 11; igual que el prototipo, `mediciones/P8.patch`). Pasada aparte con `reactHooks.configs.flat.recommended`, solo
recuento: 28 mensajes más de 6 de las 14 reglas del compilador, que van a C. Arreglos:
`exhaustive-deps` con `useCallback` o dependencias completas cuando no cambian cuándo corre el efecto; si lo
cambian, excepción de línea con motivo y nota para C. `anchor-is-valid` en `Login.tsx`: `<button type="button">` con
el mismo estilo si el enlace no navega, sin el `text-decoration: underline` que el prototipo le dio a
`.linkTxt p button` (punto abierto de la Task 8.2, 1). Ese segundo botón rompe 4 tests de
`AuthContext.logoutRaces.test.tsx` ("Found multiple elements with the role button"): el test toma el formulario de
login antes de escribir y busca el botón con `within(form)` (M8.8, `mediciones/M8.8-parte2.txt`). Verde: `jf npx eslint .` con rc 0 y 0 avisos.
Commit: `fix(frontend): ESLint 9 plano y sus avisos`.

### Task 8.7: aviso ante un fragmento viejo (commit 5)

Desviación de la spec 6 aprobada por Nix (decisión de Nix 4, `a4_stale_chunk_2026_12_15`), más segura: en el 8 la
página no se recarga nunca sola. Hoy `App.tsx` carga las 9 páginas con `lazy` dentro de un único `Suspense` y sin
límite de errores, así que un fragmento que ya no existe tras un despliegue deja la aplicación rota.
`src/lazyPage.tsx` envuelve `lazy(() => import(...))`: si la importación falla, resuelve a un componente que, en el
sitio de esa página, muestra el aviso "Hay una versión nueva de la aplicación. Guarda tus cambios y recarga la
página." con un botón "Recargar" que llama a `location.reload()` solo al pulsarlo. No toca el editor ni el estado de
la aplicación, y no recarga por su cuenta. Las 9 páginas de `App.tsx` pasan a `lazyPage`. La recarga automática
única con la comprobación de nota sin guardar (spec 6) pasa entera a C. Test con Vitest: si la importación falla se
ve el aviso y `location.reload` no se llama; al pulsar el botón se llama una vez; si no falla, se ve la página.
Con él, `vitest run` da 31 ficheros y 164 tests (M8.8).
Commit: `feat(frontend): aviso ante un fragmento viejo`.

### Task 8.8: comprobación final (implementador)

`jf npm ci && jf npm run lint && jf npm run typecheck && jf npm run test:ci && jf npm run build` una vez sobre el
commit final; `sha 8.8 a12722f2 1648f73d 9b476d40 caf09ed0` da `sha 8.8 ok`; tiempos y avisos de `npm ci` en el informe; `npm24 frontend audit --omit=dev`, antes y después: 56 hallazgos (1
crítico, 9 altos y 46 moderados, todos bajo `react-scripts`) a 0 en el prototipo (M8.10, `mediciones/M8.10-antes.txt`
y `M8.10-despues.txt`). Confirma también la causa del punto abierto de la Task 8.2 (puntos 2 y 3) y la anota en
su informe.

### Task 8.9: aceptación (coordinador)

- [ ] **Step 1: Gate v3** sobre el candidato; Expected contra la línea `rerun` de 8.1: frontend `npm ci` ok con
  1 línea nueva (`eslint@9.39.5` deprecated, decisión de Nix 1); `test:ci` `tests 161 -> 164/164; suites 31`;
  `lint` 0 (era rc 1, "Missing script"); `typecheck` 2 -> 0; `build` 1 -> 0; `format:check` 0; backend igual.
  `grep -c DEP0176` en la salida: 0. En el prototipo, v3 da los 13 pasos con rc 0 en 67 s (M8.8).
- [ ] **Step 2: Pila** con `env-prueba-5` (el frontend se construye con `VITE_API_URL`): `STACK OK`; además
  `curl -s http://127.0.0.1:18080/ | grep -c 'lang="es"'` da 1 (los dos, en el prototipo: M8.9-P8).
- [ ] **Step 3: Capturas "después"** con el mismo guion; las compara el coordinador, lado a lado en
  `05-impl-a/inc8/capturas/`, y solo pasa a Nix la lista de diferencias con sus pares de capturas (decisión de
  Nix 10); sin diferencias, lo anota y sigue (spec 6: se comparan a ojo). Incluye el punto abierto de la
  Task 8.2.
- [ ] **Step 4: Codex**, **Step 5: OK de Nix, merge y línea `A4.inc8`**, como en el 7.
- [ ] **Step 6: `.claude/CLAUDE.md`** (coordinador, al cerrar el 8; decisión de Nix 8): en la copia de Nix, fuera de
  git, la línea del stack pasa a decir Vite, React 18 y TypeScript 5 en lugar de Next.js 14+, y la del correo deja
  de decir Nodemailer con AWS SES (spec, línea 171). No entra en ningún commit.

## Incremento 9: `scripts/gate.sh`, CI y e2e (`lavado-a/09-gate-e2e`)

### Task 9.1: `scripts/gate.sh` (commit 1)

Mismos pasos y cabeceras que el gate v3 (Anexo D), en el mismo orden:

```bash
#!/usr/bin/env bash
# Gate de lavado (pasos y cabeceras del gate v3). Uso: scripts/gate.sh [backend|frontend]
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
  # "npm run format:check" del backend va aquí solo si pasa en la base del 9 (decisión de Nix 6, M9.2)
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
```

`GATE_ROOT` lo pone `gate-run.sh` (`/w`, Anexo C); en CI y en local vale la raíz del repositorio. La base del 9 es la
punta de `lavado` con A4.inc8; si `backend: npm run format:check` no pasa en ella, se anota y queda fuera.
Prueba: el implementador lo corre una vez en `node:24` sobre su commit con un PostgreSQL propio
(`a4-gate-pg-<pid>`), y todos los pasos dan 0 (M9.2, con tiempos).

### Task 9.2: límites configurables (commit 2)

`env.ts`: `RATE_LIMIT_LOGIN_MAX`, `..._PASSWORD_RESET_MAX`, `..._PASSWORD_RESET_CONFIRM_MAX`, `..._GENERAL_MAX`,
`..._STRICT_MAX`, `..._CONTACT_MAX`, `..._REGISTER_MAX`, `..._UPLOADS_MAX`: `z.coerce.number().int().positive()`
opcional, con los máximos de hoy por defecto. `rateLimiter.ts` lee el valor validado. Tests: un valor por defecto
igual al de hoy en cada limitador; un valor puesto cambia el máximo; un valor `0`, negativo o no numérico hace
fallar `validateEnv`. Esquema: `optionalText(z.coerce.number().int().positive())` (`env.ts:26` trata `''` como
ausente). El `environment` del backend en `docker-compose.yml` es una lista cerrada: gana
`RATE_LIMIT_<X>_MAX: ${RATE_LIMIT_<X>_MAX:-}` por cada una (vacío = máximo de hoy). `.env.docker.example` y
`backend/.env.example` las listan sin comentar (`RATE_LIMIT_LOGIN_MAX=`): `config.envExamples.test.ts` solo cuenta
las líneas `^KEY=` y exige que coincidan con `ENV_KEYS` y con los `${VAR` de `docker-compose.yml`. Rojo y verde con
`jb npx jest src/__tests__/<fichero> src/__tests__/config.envExamples.test.ts`; además,
`"${DC[@]}" config | grep -c 'RATE_LIMIT_.*_MAX'` (Task 9.5) da 8. Commit: `feat(backend): máximos de los limitadores por variables de entorno`.

### Task 9.3: la pila e2e aislada (commit 3)

`docker-compose.e2e.yml`, override que solo se usa con `-p olympus-e2e` (`docker-compose.yml` no cambia aquí: sus
`container_name` fijos los quita el override, así que no choca con producción ni con la pila de A2):

```yaml
services:
  postgres: { container_name: !reset null }
  migrate: { container_name: !reset null }
  backend: { container_name: !reset null, ports: !reset [] }
  frontend: { container_name: !reset null, ports: !reset [] }
  mailpit:
    image: axllent/mailpit:v1.35.1
    ports: ['127.0.0.1:18026:8025']
    networks: [app]
  caddy-e2e:
    image: caddy:2.11.9-alpine
    ports: ['127.0.0.1:18443:443']
    volumes: ['./e2e/Caddyfile:/etc/caddy/Caddyfile:ro']
    depends_on: [backend, frontend]
    networks: [app]
```

`!reset` lo admite Compose 2.24 o posterior (en el anfitrión, 5.8.1). `e2e/Caddyfile`:

```caddyfile
{
	local_certs
}
https://localhost {
	tls internal
	@api path /api/* /uploads/* /note-images/*
	reverse_proxy @api backend:3001
	reverse_proxy frontend:80
}
```

Las rutas son las que la spec 3.4 atribuye al Caddy de producción, que no está en el repo; el coordinador las
coteja con él sin tocarlo (M9.3). `.env.ci`, con los nombres de `.env.docker.example` y solo valores de prueba:

```dotenv
DB_USER=e2e
DB_PASSWORD=e2e-solo-pruebas
DB_NAME=olympus_e2e
JWT_SECRET=e2e-jwt-secret-solo-pruebas-de-32-caracteres
API_URL=https://localhost:18443/api
APP_URL=https://localhost:18443
ALLOWED_ORIGINS=https://localhost:18443
SMTP_HOST=mailpit
SMTP_PORT=1025
SMTP_SECURE=false
MAIL_FROM=e2e@example.test
REACT_APP_API_URL=/api
TZ=Europe/Madrid
RATE_LIMIT_LOGIN_MAX=1000
RATE_LIMIT_PASSWORD_RESET_MAX=1000
RATE_LIMIT_PASSWORD_RESET_CONFIRM_MAX=1000
RATE_LIMIT_GENERAL_MAX=10000
RATE_LIMIT_STRICT_MAX=1000
RATE_LIMIT_CONTACT_MAX=1000
RATE_LIMIT_REGISTER_MAX=1000
RATE_LIMIT_UPLOADS_MAX=1000
```

Un solo origen, `https://localhost:18443`, en el navegador, los enlaces del correo, CORS y las URL de imágenes. Que
Caddy acepte `Host: localhost:18443` con la dirección `https://localhost` y que las cookies `Secure` vuelvan se
prueba en M9.4; si no, la dirección pasa a `https://localhost:18443` con `auto_https disable_redirects`. Commit: `test(e2e): pila e2e aislada con Mailpit y Caddy de prueba`.

### Task 9.4: `e2e/` y los recorridos (commit 4)

`e2e/package.json` con `@playwright/test` 1.66.0 y `typescript` 5.9.3, lock propio por `npm24 e2e install`.
`playwright.config.ts`: `baseURL` de `E2E_BASE_URL`, `ignoreHTTPSErrors: true`, dos proyectos: `chromium` (todo salvo
`tras-recrear.spec.ts`) y `tras-recrear` (`testMatch: 'tras-recrear.spec.ts'`), `retries: 0`, reporter `list` y `html` (a `e2e/playwright-report`). Ayudas: `helpers/users.ts` (usuario único por test vía la
API de registro), `helpers/mailpit.ts` (buscar el último correo para una dirección por la API de Mailpit en `MAILPIT_API`,
`http://127.0.0.1:18026/api/v1`). Recorridos (spec 3.4), un fichero cada uno: registro; login; nota crear, editar y
borrar; compartir solo lectura; recordatorio (crear, editar, completar, la hora mostrada es la guardada); imagen de
nota (subir, ver, sustituir, borrar) y otra vez tras recrear contenedores (proyecto `tras-recrear`, que
`scripts/e2e.sh` corre después de recrear backend y frontend: la imagen subida antes, con su id guardado en
`e2e/estado/antes.json`, fuera de `test-results/` porque Playwright vacía esa carpeta al empezar cada
ejecución; `e2e/estado/` va en `.gitignore`, sigue sirviéndose con 200 y el mismo tamaño); imagen de perfil e
imagen de nota de grupo con URL bajo `API_URL`; restablecer contraseña con el enlace del correo; Ajustes hace como
mucho 5 peticiones a `/api/account/settings` en 10 s. Tiempo total y recuento: se mide en el build (M9.5).

### Task 9.5: `scripts/e2e.sh` y CI nueva (commit 5)

`scripts/e2e.sh` (siempre con proyecto y `--env-file` explícitos; sin `container_name` fijos, Task 9.3):

```bash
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
  -v "$PWD/e2e":/e2e -w /e2e mcr.microsoft.com/playwright:v1.66.0-noble "$@"; }
pw npm ci
pw npx playwright test --project=chromium
"${DC[@]}" up -d --force-recreate --wait backend frontend
pw npx playwright test --project=tras-recrear
```

`ci.yml` según spec 3.3, solo los pasos clave (el YAML completo lo escribe el implementador):

- `permissions: contents: read` arriba; disparadores `push` y `pull_request`.
- `backend`: Node 24, servicio `postgres:16-alpine` (usuario, clave y base `test`, puerto 5432),
  `actions/checkout@v7`, `actions/setup-node@v7`, y `GATE_PG_HOST=localhost scripts/gate.sh backend`.
- `frontend`: los mismos `checkout` y `setup-node`, y `scripts/gate.sh frontend`.
- `docker`: `docker compose -p olympus-e2e --env-file .env.ci -f docker-compose.yml -f docker-compose.e2e.yml config -q`,
  `scripts/e2e.sh`, y `actions/upload-artifact@v7` de `e2e/playwright-report` con `if: always()`.
- `audit`: `npm audit --omit=dev --audit-level=high` en `backend` y `frontend`, con `continue-on-error: true` y un
  comentario que cita el item del pin de `zod` mientras falle en la base por él. Resultado en la base del 9: backend rc
  1 solo por `zod` 4.1.13 (GHSA-mrhx-c7xc-m3w5, 1 alto; el lock del backend no cambia en el 8,
  `mediciones/M9.7-backend.txt`), frontend rc 0 (0 hallazgos sin `react-scripts`, `mediciones/M8.10-despues.txt`),
  M9.7; decisión de Nix 9; si falla por otra causa, el coordinador lo lleva a Nix antes del build del 9. El
  coordinador abre ese item al aceptar el 9; cuando se cierre, el job pasa a bloquear. Puede esperar (se decide al
  construir el 9): estrechar la exención al aviso de `zod`, comparando los ids de `npm audit --json` con
  GHSA-mrhx-c7xc-m3w5 en vez de un `continue-on-error` general, para que otro aviso alto sí falle.
- Cobertura como artefacto.

Comprobación local de sintaxis: `docker run --rm rhysd/actionlint:1.7.12` (existe; mismo digest que `latest`,
`sha256:b1934ee5`, creada el 2026-03-30, `mediciones/M9.6-imagen.txt`); su resultado sobre `ci.yml` se mide en el
build (M9.6).

### Task 9.6: aceptación (coordinador)

- [ ] **Step 1**: Anexo C en `gate-run.sh` (usa `scripts/gate.sh` del candidato si existe) y README: "desde
  A4.inc9 el gate es el del candidato y la aceptación exige todo verde".
- [ ] **Step 2: `rerun`**: el `scripts/gate.sh` del candidato sobre `A4.inc8`
  (`GATE_SCRIPT=<árbol del candidato>/scripts/gate.sh`, Anexo C). Antes de escribir la línea `rerun`, se compara con
  la última línea aceptada (`A4.inc8`): `$E/lavado-gate/gate-compare.sh $D/node24-run.txt $D/compare-rerun.md`, más
  `--new-may-fail "backend: npm run format:check"` solo si ese paso entró (decisión de Nix 6) y falla en la base.
  Expected: `acceptable`; cualquier otro paso que falle, o un test perdido, rechaza.
- [ ] **Step 3: Gate del candidato**, comparación, y además `grep -c '^##### exit\[.*\]=[1-9]'` da 0.
- [ ] **Step 4**: `scripts/e2e.sh` sobre un `git archive`: todos los recorridos pasan (M9.5); pila de A2
  `STACK OK`.
- [ ] **Step 5**: revisión de Codex del 9, con sus hallazgos cerrados.
- [ ] **Step 6: Push** (coordinador, no el implementador; decisión de Nix 5). Antes, la pregunta 12 de Nix:
  `gh api repos/{owner}/{repo} --jq .security_and_analysis` muestra `secret_scanning` y
  `secret_scanning_push_protection` en `enabled`; si no, no hay push hasta que Nix decida. Después,
  `git -C "$WA" push -u origin
  lavado-a/09-gate-e2e` y esperar la CI del commit. Expected: jobs `backend`, `frontend` y `docker` en verde;
  `audit` puede fallar solo por el pin de `zod` (decisión de Nix 9).
- [ ] **Step 7**: OK de Nix con el enlace de la CI; merge y línea `A4.inc9`.

## Los cuatro fallos heredados

| Paso | Se arregla en | Prueba |
|---|---|---|
| `backend: npm run lint` (2) | 7, configuración plana y errores arreglados | exit 0 en el gate del 7 (M7.3: rc 0 y 128 avisos en el prototipo) |
| `frontend: npm run typecheck` (2) | 8, TypeScript 5.9.3 y errores arreglados | exit 0 en el gate del 8 (M8.3) |
| `frontend: interim typecheck` (2) | 8, se retira del gate con línea `rerun` | ausente en v3; informativo: su rc con el 8 (M8.7) |
| `frontend: npm run build` (1) | 8, Vite sin ESLint en el build; el lint va a su paso | exit 0 y DEP0176 0 (M8.5, en el prototipo) |

En el prototipo los cuatro salen como dice la tabla (M7.5 y M8.8; `interim typecheck` daría rc 0, M8.7); se dan
por arreglados con el gate de cada build.

## Para los incrementos 10 y 11

El 10 parte de `frontend/dist` y de `nginx.conf` con la caché de hoy; añade `security-headers.conf`, usuario `node`
y la limpieza de documentación (incluido el texto de "96 tests" de la spec si Nix lo pide). El 11 ensaya con la CI y
e2e ya en verde.

## Choques con B

- B está parado hasta A4 y no tiene ramas abiertas; nada que mezclar durante 7, 8 y 9.
- Al volver, el plan B necesita una pasada (coordinador, antes de reanudar): su cabecera (la línea 70 ya prevé
  todo verde desde el 9; el typecheck interino desaparece y B usa `npm run typecheck` y `npm run lint`), los tests del
  frontend de B se escriben con Vitest (`import { vi } from 'vitest'`, `vi.hoisted` en vez de nombres `mock*`; la
  nota de `babel-plugin-jest-hoist` 27.5.1 queda obsoleta), y los recorridos de navegador pendientes de A4 (por
  ejemplo, líneas 1746, 2917 y 4930; la lista completa sale de `grep -n A4` en ese plan) van a `e2e/tests/` con las ayudas de A (usuarios, Mailpit, límites). WebKit para
  `print()` (1746) es un proyecto nuevo de Playwright que añade B.
- Lo que B espera de A4 (6519 a 6599): e2e con varias pestañas (Playwright lo da), Caddy HTTPS, límites
  configurables y Mailpit, en el 9; `security-headers.conf` y nginx, en el 10, no aquí.
- Un solo origen en todo el e2e, también en B7: las pestañas y los tests de sesión y cookies de B usan
  `https://localhost:18443` (decisión 13); B no añade otro origen ni otra entrada a `ALLOWED_ORIGINS`.
- `.env.ci` y la pila e2e (`docker-compose.e2e.yml`) son de A; B añade variables con su propio prefijo.

## Decisiones de Nix (2026-12-15)

Respuestas de Nix a las diez preguntas de la fase 1 (1 a 10) y a la de `jsx-a11y` (11), transmitidas por el coordinador. Los pasos de arriba ya las
aplican.

1. **ESLint 9.39.5 en backend y frontend** (decisión 1). Se revisa cuando `jsx-a11y` acepte ESLint 10.
2. **`@types/react` 18** (decisión 8), no 19.
3. **Las 14 reglas del compilador de `react-hooks` 7 quedan fuera de A** y van a C (decisión 9).
4. **Aviso, sin recarga, ante un fragmento viejo en el incremento 8** (Task 8.7; revisada por Nix,
   `a4_stale_chunk_2026_12_15`, sustituye a la primera respuesta). La página no se recarga sola: muestra que hay
   una versión nueva y pide guardar y recargar. Es una desviación de la spec 6 aprobada por Nix, más segura; la
   recarga automática única con la comprobación de nota sin guardar pasa entera a C.
5. **Push de `lavado-a/09-gate-e2e` a GitHub** para ver la CI en verde antes del merge. Lo hace el coordinador, no
   el implementador, después de la revisión de Codex del 9 y antes del OK de merge de Nix (Task 9.6).
6. **`backend: npm run format:check` entra en `scripts/gate.sh` si pasa en la base** del 9; si no pasa, se anota y
   queda fuera (Task 9.1).
7. **Solo el máximo**: las 8 variables `RATE_LIMIT_*_MAX`; las ventanas siguen fijas (decisión 14).
8. **La línea del stack de `.claude/CLAUDE.md`** la corrige el coordinador en la copia de Nix, fuera de git, al
   cerrar el 8 (Task 8.9).
9. **El job `audit` de la CI no bloquea** mientras falle en la base por el pin de `zod`; se abre un item para
   resolverlo (Task 9.5). Si M9.7 muestra que falla en la base por otra causa, el coordinador lo lleva a Nix antes
   del build del 9.
10. **Capturas**: las compara el coordinador y solo pasa a Nix las diferencias (Task 8.9).
11. **`jsx-a11y`** (2026-12-15, `a4_jsx_a11y_2026_12_15`): las 7 reglas que dan los 79 errores se dejan en `off` en A
    y su arreglo pasa a C. El 8 sigue sin cambios de comportamiento.

**Pregunta para Nix (12, abierta)**: la spec 3.3 pide secret scanning y push protection en GitHub. Es un ajuste del
repositorio, no una herramienta nueva: ¿los activa Nix (o da permiso al coordinador para hacerlo) antes del push de
Task 9.6? Sin respuesta, el Step 6 de la 9.6 espera.

## Anexo A: evidencia de este plan

`05-impl-a/inc7-plan/`: `planner-brief.md`, `registry/npm-view.txt` (la consulta sin filtrar por fecha, que mostró
el problema), `registry/npm-view-fecha.txt`, `registry/npm-extra.txt`, `registry/images.txt`,
`registry/actions.txt`, `registry/tarballs-f1.txt`, `mediciones-pendientes.md`. Herramientas en `inc7-plan/herramientas/`
(`view2.sh`, `resolve.js`, `extra.sh`, `compare-gate-a4.py`, `capturas.mjs`, y desde la revisión de Codex
`compare-gate-a4-v2.py`, `compare-gate-a4-v2.diff` y `pruebas-v2/` con `resultado.txt`); mediciones en
`inc7-plan/mediciones/` (entre ellas `M8.1-verbose.txt` y `gate-script-v3-a4.sh`); la fecha anclada del comparador en
`inc7-plan/compare-gate-fecha/` (`compare-gate.py.propuesto.v2`, `propuesta-v2.diff`, `prueba-v2.py`,
`prueba-v2-resultado.txt`).

## Anexo B: `compare-gate.py` con Vitest e identidad por suite

El cambio entero es `inc7-plan/herramientas/compare-gate-a4-v2.diff` (contra `05-impl-a/tools/compare-gate.py`);
el fichero resultante, `compare-gate-a4-v2.py`. Reglas:

- Lee el resumen de Jest y el de Vitest (`Tests  N passed (N)`); la línea por fichero de Vitest (`✓ src/a.test.tsx
  (3 tests) 12ms`) es la suite y no cuenta como test con nombre.
- Un test es el par (suite, nombre) en los dos lados: la suite es la ruta del fichero (la misma en CRA y Vitest, las
  30 coinciden, M8.8). Un test que cambia de suite cuenta como perdido.
- `--require-names "<paso>"`: el paso debe dar tantos tests con nombre como pasan en su resumen; si no, rechaza.
- `--dropped "<paso>"`: el paso puede faltar en el candidato; `--new-may-fail "<paso>"`: un paso que no existe en
  la base puede fallar. Un nombre que no está en el lado que toca da `BAD ARGUMENTS` (rc 2).

Pruebas (`pruebas-v2/resultado.txt`, rc 0): T1 A3 contra sí mismo acepta; T2 M8.8 contra A3 rechaza solo por el
typecheck interino; T3a Vitest verbose acepta; T3b perder 3 y ganar 3 con el mismo total rechaza; T3c sin nombres
rechaza; T3d un test que cambia de suite rechaza (la v1 lo aceptaba); T4a el `rerun` correcto acepta; T4b un `rerun`
sin el lint del backend, validado contra la última línea aceptada, da `BAD ARGUMENTS`; T4c la cadena de Codex (164 a
161 aceptado, lint quitado y aceptado tras el nuevo `rerun`) la acepta la v1 si el `rerun` no se valida, y T4d muestra
que validarlo contra la línea aceptada la corta; T5 A3 con `--require-names "frontend: npm run test:ci"` rechaza
("named tests 0 < passed 161"), por eso el gate v3 corre CRA con `--verbose`.

## Anexo C: `gate-run.sh` con el gate del candidato

Contra `05-impl-a/a2/gate-run.sh` (líneas 33 y 40 de hoy):

```diff
-cp "${GATE_SCRIPT:-$E/lavado-gate/gate-script.sh}" "$OUT/gate-script.sh"
+if [ -n "${GATE_SCRIPT:-}" ]; then S=$GATE_SCRIPT
+elif [ -f "$W/scripts/gate.sh" ]; then S=$W/scripts/gate.sh
+else S=$E/lavado-gate/gate-script.sh; fi
+cp "$S" "$OUT/gate-script.sh"
@@
-docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp --network "$NET" -e GATE_PG_HOST="$PG" -v "$W":/w \
+docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp --network "$NET" -e GATE_PG_HOST="$PG" -e GATE_ROOT=/w -v "$W":/w \
   -v "$OUT/gate-script.sh":/s.sh:ro "$IMG" bash /s.sh > "$OUT/$RUN" 2>&1 || rc=$?
```

`GATE_ROOT=/w` hace falta porque el guion corre como `/s.sh`, fuera del árbol; los guiones v1 a v3 lo ignoran.
`GATE_SCRIPT` permite la línea `rerun` (el guion del candidato sobre la base, Task 9.6). Se aplica en Task 9.6 Step 1;
si `gate-run.sh` cambió para entonces, el coordinador rehace el diff sobre el vigente con las mismas dos piezas.

## Anexo D: gate v3

Es `inc7-plan/mediciones/gate-script-v3-a4.sh` (sobre `lavado-gate/gate-script.sh`: el frontend exporta también
`VITE_API_URL=http://localhost:3001/api`, se quita `frontend: interim typecheck` y se añade `frontend: npm run lint`
entre `npm ci` y `test:ci`), con el bucle del frontend partido para que CRA imprima los nombres (T5 del Anexo B):

```bash
for s in "npm ci" "npm run lint"; do run frontend "$s"; done
step frontend "npm run test:ci" 'if grep -q "\"react-scripts\"" package.json; then npm run test:ci -- --verbose; else npm run test:ci; fi'
run frontend "npm run typecheck"
for s in "npm run build" "npm run format:check"; do run frontend "$s"; done
```

`step` es la del propio guion v3 (la misma forma que en `scripts/gate.sh`): cabecera con el nombre del paso y orden
distinta. Con Vite el
`--verbose` sobra porque `test:ci` ya usa el reporter `verbose` (M8.1-verbose). Se guarda como
`lavado-gate/gate-script-v3.sh` y el README dice desde qué línea rige.
