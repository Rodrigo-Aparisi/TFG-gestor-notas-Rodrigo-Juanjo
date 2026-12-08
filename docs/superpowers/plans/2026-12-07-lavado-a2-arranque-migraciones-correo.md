# Lavado A2: arranque, migraciones y correo (plan de implementación)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar en `lavado` los incrementos 3, 4 y 5 del subproyecto A. El 3 hace que el repositorio arranque sin
override: los cinco fallos (K-09, K-10, K-11, K-20, K-53), la zona horaria, `UPLOADS_DIR`, `DB_SSL`, la salud real,
las variables validadas al arrancar y compose endurecido. El 4 pone el ejecutor de migraciones con adopción por
manifiesto, el servicio `migrate`, los tests contra Postgres real y el arnés `testDb`. El 5 hace el correo SMTP
configurable y carga las plantillas al arrancar.

**Architecture:** Tres ramas, una por incremento, cada una desde `lavado` cuando la anterior ha entrado:
`lavado-a/03-arranque`, `lavado-a/04-migraciones` y `lavado-a/05-correo`. El backend se parte en `app.ts` (la app
Express, sin escuchar ni conectar) e `index.ts` (valida el entorno, prepara los directorios, carga las plantillas,
espera a la base y sirve). La conexión a la base sale de un solo sitio, `config/dbConfig.ts`, que usan el pool y el
ejecutor. El ejecutor (`src/migrate.ts` y `src/migrator/`) no añade dependencias: usa `pg`, `crypto` y `fs`. Los
tests contra Postgres real van en `src/__tests__/pg/` con su propio script (`test:pg`, `jest.pg.config.js`), así que
`test:ci` sigue sin base. Cada incremento se acepta con el gate en vigor de `lavado`, comparado con la última
ejecución aceptada (`lavado-gate/` de la evidencia, la misma cadena para A y B), una comprobación de la pila desde un
`git archive`, la revisión de Codex y el OK de Nix.

**Tech Stack:** Node 18 (`node:18` para tests y gate, `node:18-alpine` en las imágenes), TypeScript 5.7.3,
Express 4.22.2, pg 8.13.1, zod 3.25.76, multer 2.1.1, nodemailer 8.0.10, ejs 3.1.10, dotenv 16.4.7, Jest 29.7.0
con ts-jest 29.4.9, supertest 7.2.2 y @types/supertest 6.0.3 (ya en `devDependencies`), ts-node 10.9.2. Docker
29.10.1 con Compose 5.8.1 (sin buildx), `postgres:16-alpine` y `axllent/mailpit:latest` (1.34.1 en la caché local).

**Spec:** `docs/superpowers/specs/2026-12-07-lavado-a-despliegue-y-herramientas-design.md`, secciones 3.1, 3.5
(K-46, K-50, K-52, K-88 y K-90), 3.6 (K-33, la parte del backend), 3.7, 4.4 (README de migraciones) y 5
(incrementos 3 a 5).

## Global Constraints

- Una rama por incremento, cada una desde `lavado` después de que la anterior haya entrado; cada incremento tiene
  su gate, su comprobación de la pila, su revisión de Codex y el OK de Nix (spec 4.1 y 5). Nada de push sin el
  permiso de Nix.
- Copia de trabajo: `.claude/worktrees/lavado-a`, con un solo dueño, el implementador. El coordinador corre el gate
  y la pila sobre un `git archive` del commit candidato, nunca sobre la copia.
- TDD en cada tarea con código: el test primero, verlo fallar con el error que dice el plan, el código, verlo pasar.
  Los recuentos esperados de este plan se han comprobado con un prototipo de los tres incrementos (ver "Hechos
  comprobados"); si un recuento no coincide, se para y se avisa, no se ajusta el plan a ojo.
- Node 18 se queda (Node 24 es el incremento 6). Ninguna dependencia nueva de ejecución; tampoco de desarrollo:
  supertest ya está.
- Fuera de este plan: lo del incremento 10 (usuario `node`, `uploads-perms`, K-55, K-83, K-89, K-127, K-128) y lo
  de B (URLs de imágenes y adjuntos, K-51; zod 4, K-58).
- Commits en castellano, pequeños, en el estilo del repo (`feat(...)`, `fix(...)`, `refactor(...)`,
  `test(...)`). Llevan `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` los que traen código escrito a mano;
  no lo lleva el `git mv` de `database.sql` (solo mueve un fichero).
- Una sola cadena de aceptación para `lavado` (A y B van en paralelo y entran los dos; `lavado-gate/README.md` de la
  evidencia). El coordinador corre todos los gates: el script en vigor, `lavado-gate/gate-script.sh`, sobre un
  `git archive` del candidato y con el usuario del host, y `compare-gate.py` contra la última línea de
  `lavado-gate/accepted.tsv` (puede ser un incremento de B), con `--must-pass` para cada paso que está en verde
  allí. Regla de la spec 3.2 y sección 8, punto 8: ningún fallo nuevo (la salida de un paso que falla no crece, un
  paso verde sigue verde, los tests nunca bajan) y cada paso nuevo sale con 0. Tras la aceptación, el coordinador
  añade la línea del candidato a `accepted.tsv`, que pasa a ser la línea base del siguiente, de A o de B. Un gate,
  una comparación o una pila con fallos para la aceptación: las órdenes del paso final de las tareas 9, 16 y 21
  comprueban `compare.md` y `stack-check.txt` antes de hacer el merge, y sin las dos cosas no hay merge ni línea.
- Cada ejecución de gate o de pila parte de un directorio nuevo y vacío (`gate-run.sh` extrae en un `mktemp -d`
  propio y se niega a escribir en una carpeta de evidencia con ficheros; la pila, en un `mktemp -d` de `$SCRATCH`), y
  la evidencia de cada candidato va a su propia carpeta, con el commit en el nombre (`05-impl-a/inc3/<commit>/`): la
  repetición tras un merge no hereda ficheros que el candidato borró. Los contenedores y redes de prueba se quitan al
  salir aunque algo falle o se interrumpa (`trap`): el Postgres y la red del gate, el Postgres de desarrollo y
  Mailpit. Lo único que queda a propósito son los volúmenes de la pila del incremento 3, que adopta el 4.
- Los incrementos entran en `lavado` de uno en uno. Si una rama de A y otra de B están listas a la vez, la segunda
  hace `git merge lavado` en su rama (sin rebase), vuelve a pasar sus tests, y su gate se corre otra vez sobre el
  resultado del merge. Ficheros que A2 comparte con los incrementos 1 a 4 de B: `backend/package.json`,
  `backend/src/config/env.ts`, `backend/src/controllers/accountController.ts`, `backend/src/services/emailService.ts`
  y `backend/src/index.ts` si los arreglos de logs de B lo tocan (A2 lo parte en `app.ts` e `index.ts`, tarea 6).
  Notas para el merge (revisión de Codex): el zod 4 del incremento 4 de B tiene que adaptar el `z.ZodTypeDef` y el
  `result.error.errors` de la función `parse` de `config/env.ts` de A2; el parámetro `g-1` del test de subidas
  (`app.uploads.test.ts`) pasa a ser un UUID válido cuando B valide los parámetros; y los cambios de B en la cuenta
  (`accountController.ts`, con sus restricciones al borrar la cuenta) y en el correo (escape y logs de
  `emailService.ts`) sobreviven al merge, con la raíz de subidas de A2 en los tests de cuenta de B.
- Datos de prueba solamente: el `.env` de la pila tiene valores inventados (Anexo D). Nunca se lee ni se copia el
  `.env` de producción.
- La pila de prueba usa el proyecto `olympus-a2` y los puertos 13001, 18080 y 18025 del host. Compose fija los
  nombres de contenedor `olympus_scribe_db`, `olympus_scribe_backend` y `olympus_scribe_frontend`: antes de levantarla,
  `docker ps -a --filter name=olympus_scribe --format '{{.Names}}'` tiene que salir vacío. El contenedor `velxio` no
  es de este trabajo y no se toca.

## Decisiones de este plan (para la revisión de Codex y el OK de Nix)

1. **K-90 entra en el incremento 3.** Es la misma línea de `ports` que K-46: el frontend se publica por defecto en
   `127.0.0.1:8080`, donde Caddy lo busca en la VM (spec 3.5).
2. **El test de humo de `App` del frontend (K-33) pasa al incremento 8.** El Jest 27 de react-scripts no resuelve
   react-router-dom 7 (`frontend/src/pages/__tests__/Home.test.tsx:13`, `settings.test.tsx:16`), y montar `App`
   carga el router real. Con Vitest (incremento 8) se puede montar; hacerlo ahora exigiría simular el router entero,
   que es justo lo que el test debe probar.
3. **Mensajes de validación en inglés**, como los de `config/env.ts` hoy y sus 4 tests, que buscan `JWT_SECRET`,
   `32` e `Invalid environment variables`. Los comentarios y los logs nuevos, en castellano, como el resto del
   backend.
4. **Vacío cuenta como ausente en las variables opcionales de texto** (`API_URL`, `DB_SSL_CA`, `UPLOADS_DIR`,
   `SMTP_HOST`, `MAIL_FROM`...), porque compose pasa `${VAR:-}` cuando no hay valor. Las obligatorias (`DB_*`,
   `JWT_SECRET`) y las numéricas rechazan el vacío (K-88: "sin aceptar valores vacíos"); por eso compose pasa
   `SMTP_PORT` y `SMTP_SECURE` con su valor por defecto (`${SMTP_PORT:-587}`, `${SMTP_SECURE:-false}`).
5. **Rangos de las numéricas:** `PORT`, `DB_PORT` y `SMTP_PORT` de 1 a 65535; `PG_POOL_MAX` de 1 a 100;
   `PG_IDLE_TIMEOUT` de 0 a 86400000 ms; `PG_CONN_TIMEOUT` de 1 a 60000 ms. Solo dígitos: `1.5`, `-1` o `80a` son
   error. Los valores por defecto son los de hoy (`database.ts:14-20`).
6. **El aviso de K-50 sale solo con `NODE_ENV=development`.** La spec pide avisar "si no está en producción fuera de
   los tests": `production` y `test` no avisan.
7. **`index.ts` se parte en `app.ts` (`createApp()`) y el arranque.** Los tests HTTP montan la app sin escuchar ni
   conectar (K-33). El arranque carga la base, las rutas y las tareas con `import()` después de validar el entorno:
   `database.ts` construye el pool al importarse y, con imports estáticos, un `PG_POOL_MAX` vacío reventaría con una
   traza en vez del mensaje de `[STARTUP]`.
8. **Espera a la base al arrancar: 10 intentos de `SELECT 1` con 2 s de límite y 2 s de pausa** (unos 40 s). Postgres
   ya está sano cuando compose arranca el backend; los reintentos cubren un reinicio de Postgres. El healthcheck de
   compose tiene 15 s de `start_period` y 3 reintentos de 30 s: si la base no vuelve, el backend sale con 1 y
   `restart: unless-stopped` lo vuelve a intentar. La salida está acotada también con una base colgada (acepta la
   conexión y no contesta): una consulta que no vuelve no se puede cancelar, así que la comprobación descarta su
   conexión (`release(true)`) en vez de dejarla sacada del pool, la conexión que no termina de abrirse la corta el
   pool a los `PG_CONN_TIMEOUT` ms, y el cierre del pool antes de `process.exit(1)` espera como mucho 5 s. Lo prueban
   tests unitarios con conexiones simuladas, uno contra Postgres real con un proxy que deja de pasar datos (tarea 14)
   y la pila con Postgres congelado (`docker compose pause`), no parado.
9. **Raíz de ficheros subidos:** `UPLOADS_DIR` o, si falta, `uploads` bajo el directorio de trabajo
   (`backend/uploads` con `npm run dev`, ya ignorado por `**/uploads/*` en `.gitignore`). La imagen fija
   `ENV UPLOADS_DIR=/app/uploads` y compose también. Se quita el montaje `/uploads/group-note-images`, que ya cubre
   `/uploads`, y se borran los dos `.gitkeep` de `backend/src/uploads/`, que dejan de usarse.
10. **Las plantillas se copian con un `postbuild` de Node** (`fs.cpSync`, Node 16.7 o posterior), sin dependencias.
    `emailService` ya las busca junto al módulo compilado (`dist/templates/emails`).
11. **`.dockerignore` del backend también excluye `uploads` y `logs`**: son datos locales que no deben entrar en la
    imagen; el frontend excluye `build` además de lo que pide la spec.
12. **El manifiesto compara los cuerpos de las funciones sin comentarios ni espacios de más.** 001 vuelve a crear
    `cleanup_expired_tokens()` con comentarios dentro, así que una base creada desde 000 y otra que pasó por 001 (la
    de producción) guardan textos distintos de la misma función ("Respuestas del coordinador", 1). Lo demás se
    compara con las definiciones de Postgres (`format_type`, `pg_get_expr`, `pg_get_constraintdef`, `pg_get_indexdef`,
    `pg_get_viewdef`, `pg_get_triggerdef`). Las extensiones también cuentan (`plpgsql` y `uuid-ossp`). El
    normalizador usa la misma lectura léxica que el análisis de transacciones (tarea 11), con el comentario `--`
    terminado en LF o CR como en PostgreSQL, y deja intactos `--` y `/*` dentro de cadenas, identificadores entre
    comillas y cadenas entre dólares: lo prueban tests unitarios (tarea 11) y uno contra Postgres que compara
    manifiestos de funciones que solo difieren ahí (tarea 13). `pg_get_triggerdef` no dice si un disparador está
    activo, así que su definición lleva `tgenabled` cuando no es el normal, y una restricción con disparadores
    internos no activos (`DISABLE TRIGGER ALL`) lo dice en la suya. Las tablas se enumeran aparte de sus columnas: una
    tabla de más sin columnas también se rechaza. Una cadena continuada en otra línea es una sola, como en PostgreSQL,
    y la forma normal la deja entera, con lo que haya entre sus partes: un comentario ahí da una diferencia de más,
    nunca una igualdad de más.
13. **El manifiesto vive en `backend/migrations/baseline-manifest.json`**, junto a las migraciones: el Dockerfile lo
    copia con ellas y el servicio `migrate` lo necesita para adoptar. Lo genera `npm run migrate:manifest` y lo
    comprueba `npm run migrate:manifest:check`, que el gate ejecuta en cada candidato desde el incremento 4. Al
    generarlo se comprueba además que 001 a 003 no cambian el esquema de 000.
14. **El ejecutor analiza todos los ficheros que va a ejecutar antes de ejecutar ninguno** (en una base vacía, 000 y
    los posteriores a 003; en una base al día, los pendientes): un 005 con `COMMIT` para también al 004. Las palabras
    de cada sentencia salen de los tokens, así que un comentario separa igual que un espacio (`COMMIT/*x*/;`,
    `PREPARE/*x*/TRANSACTION 'x';`). La segunda defensa, el marcador `SET LOCAL`, se mira justo después de ejecutar el
    fichero y antes de crear el registro o anotar nada: si un cierre se escapa del análisis, la versión no queda
    anotada (un `INSERT` posterior al cierre se confirmaría solo y el `ROLLBACK` ya no lo quitaría). Lo prueban dos
    tests a través del ejecutor, con el análisis simulado vacío. Al adoptar, el ejecutor anota 000 a 003 sin ejecutar
    nada y después analiza los pendientes, también antes de ejecutar ninguno. Una cadena continuada en otra línea es
    un solo token con las reglas de su primera parte, como en PostgreSQL: tras `E'a'` y un salto de línea,
    `'\'; COMMIT; --'` sigue siendo cadena, y un `COMMIT` después de la cadena se ve (lo prueban dos tests más de la
    tarea 13).
15. **El registro tiene las cuatro columnas de la spec**; las versiones 000 a 003 se anotan con su nombre y su
    sha256, y el log dice si se aplicó 000 o se adoptó el esquema (ver "Respuestas del coordinador", 2).
16. **Los tests contra Postgres usan una base por fichero** (y en `pg/migrate.test.ts`, una o varias por test, porque
    cada test prueba bases distintas), creadas en el servidor de las variables `DB_*` con permiso `CREATEDB`, y corren
    con `--runInBand`.
17. **En el gate, los pasos de Postgres se llaman `backend: npm run test:pg` y `backend: npm run
    migrate:manifest:check` y van después del build del backend.** El incremento 3 se pasa con el gate en vigor tal
    cual (aún no hay `test:pg`). El Anexo A es ese mismo script con los dos pasos; el incremento 4 se pasa con él y,
    al aceptarlo, el coordinador lo pone en `lavado-gate/gate-script.sh`. Como los dos pasos nuevos salen con 0, no
    hace falta volver a pasar la última línea aceptada con el script nuevo (README de `lavado-gate`). Desde entonces
    los gates de B también corren `test:pg` y el manifiesto.
18. **El formulario de contacto sigue llegando a `EMAIL_USER`, como hoy, sea cual sea `MAIL_FROM`.** La spec hace
    configurables el transporte y el remitente, no el destinatario; `MAIL_FROM` puede ser una dirección sin buzón
    (`no-reply`). El remitente del contacto sí pasa a ser `MAIL_FROM` o, si falta, `EMAIL_USER`, como el de los demás
    correos. Un destinatario configurable aparte sería otra decisión de diseño (revisión de Codex del borrador v2;
    esta decisión sustituye a la del v2, que cambiaba el destinatario).
19. **`SMTP_USER` y `SMTP_PASS` van juntas o ninguna**, y `MAIL_FROM` tiene que ser una dirección: el arranque falla
    con un mensaje claro en vez de en el primer correo.
20. **Las plantillas se cargan antes de esperar a la base y el transporte se crea con el primer correo.** Así un
    fallo de plantillas sale en el acto y los tests pueden importar `emailService` sin plantillas ni transporte.
21. **Documentación:** el incremento 4 corrige `README.md` (instalación con `database.sql`, líneas 74-83, y el árbol,
    línea 221) y reescribe `backend/migrations/README.md` (spec 4.4). `docs/documentation.md` (líneas 47-48, 51, 69 y
    488) y `docs/architecture.md` (81, 83, 332, 456 y 495) ya están desfasados en muchos puntos de despliegue y se
    corrigen enteros con K-119 y K-121 en el incremento 10.

## Hechos comprobados al escribir el plan (en ac7c95f, la punta de `lavado`)

- Gate en vigor: `lavado-gate/gate-script.sh`, el de A1 más el paso `frontend: interim typecheck` (tsc con el
  `tsconfig` corregido para TypeScript 4.9, escrito en la copia del archivo y borrado en el mismo paso), porque ni
  `npm run typecheck` ni el build de CRA comprueban los tipos del frontend (`06-impl-b/pb13/README.md`). Última línea
  de `accepted.tsv` al escribir el plan: su ejecución sobre ac7c95f (`lavado-gate/rerun-ac7c95f/node18-run.txt`).
  Backend `test:ci` 0 con 220 tests en 22 suites, `lint` 2 (ESLint 9 sin `eslint.config.*`), `typecheck` 0, `build`
  0; frontend `test:ci` 0 con 100 tests en 15 suites, `typecheck` 2 (3 errores), `interim typecheck` 2 (523 líneas
  `error TS`), `build` 1 (7 avisos), `format:check` 0.
- `05-impl-a/tools/compare-gate.py` ya cuenta los tests de los pasos cuyo nombre contiene `test:ci` o `test:pg`
  (líneas 112 y 186) y exige que un paso nuevo salga con 0.
- Los 12 ficheros de test que importan `../database` lo simulan con `jest.mock('../database')`: ninguno abre el pool
  real, así que el pool puede validar sus variables al importarse.
- `src/__tests__/setup.ts:13` pone `APP_URL_2=http://localhost:5000` en todos los tests; el test de ficheros
  subidos la borra para comprobar las URLs con `API_URL`.
- El backend lee hoy 19 variables (`grep -rhoE "process\.env\.[A-Z_0-9]+" backend/src --include='*.ts'
  --exclude-dir=__tests__`); `UPLOAD_DIR`, `MAX_FILE_SIZE`, `DEBUG` y `REACT_APP_API_URL` de `backend/.env.example`
  no las lee nadie.
- Rutas de hoy (todas relativas a `__dirname`): multer escribe en `dist/uploads` (`upload.ts:24`), el estático sirve
  `dist/uploads` (`index.ts:78-105`), el reemplazo de la foto de perfil borra en `/app/uploads`
  (`accountController.ts:45`), la limpieza tras un error busca en `dist/config/uploads` (`accountController.ts:61-68`
  y `89-96`) y el borrado de cuenta en `dist/uploads` (`accountController.ts:209`).
- `backend/Dockerfile:20` copia `/app/templates`, que no existe; `tsc` no emite los `.ejs`.
- 001 vuelve a crear `cleanup_expired_tokens()` con comentarios dentro del cuerpo (`001_add_token_tables.sql:33-42`
  frente a `database.sql:315-321`): en `postgres:16-alpine`, el md5 de `pg_get_functiondef` pasa de
  `db66714c37c63f837971bdfc2974e90d` (solo 000) a `a62ba63a4e080ba3b159ce3fae9ed4b6` (000 y 001). Con la comparación
  sin normalizar, `manifest --check` del prototipo dice `distinto función cleanup_expired_tokens()`; normalizada, nada.
- El manifiesto de 000 a 003 (prototipo, `postgres:16-alpine`): 2 extensiones, 15 tablas con 102 columnas, 43
  restricciones, 52 índices, 3 vistas, 2 funciones y 9 disparadores; 259 líneas, estable con Prettier.
- `database.sql` tiene 325 líneas; 002 y 003 traen `BEGIN` y `COMMIT` propios; 000 (con el `BEGIN` de PL/pgSQL de la
  línea 21) y 001 pasan el análisis.
- `frontend/src/pages/__tests__/Home.test.tsx:13`: "Jest 27 (react-scripts) no resuelve react-router-dom 7: mock
  virtual".
- `/api/groups/notes/upload-image` (`noteGroupRoutes.ts:23`) guarda en `note-images` y responde con una URL de
  `group-note-images` (404); el frontend usa `/api/user-groups/:id/notes/upload-image`. Fallo previo, no de A (lo
  arregla B, "Respuestas", 4): la pila prueba la ruta que usa el frontend.
- Prototipo de los tres incrementos sobre un `git archive` de ac7c95f, con el código de este plan (v4, tras las
  revisiones de Codex del v2 y del v3): `test:ci` 28 suites y 267 tests (incremento 3), 30 y 309 (4), 32 y 325 (5);
  `test:pg` 3 suites y 27 tests; `typecheck` y `build` 0; el gate en vigor (incremento 3) y el del Anexo A (4 y 5)
  aceptan los tres frente a su anterior, en cadena desde `lavado-gate/rerun-ac7c95f`; las comprobaciones de la pila de
  los Anexos C y E salen enteras (`STACK OK`, con la base congelada), también la adopción sobre los volúmenes del
  incremento 3 y el rechazo de un esquema con una tabla de más sin columnas (pasos de pila de las tareas 9, 16 y 21
  ensayados tal cual con el código de v3, en directorios nuevos, sin dejar contenedores, redes, volúmenes ni imágenes;
  v4 solo cambia `sqlStatements.ts` y dos ficheros de test, y la orden del servicio `migrate` se probó aparte con la
  imagen de v4). El estado antes y después de cada tarea se comprobó aplicando sus ficheros en orden: los errores de
  "ver que falla" y los recuentos intermedios de este plan salen de ahí (en v4 se contaron otra vez las tareas 11 y 18
  y las cabezas de los incrementos 4 y 5; después de las tareas 12 y 19 ningún test de `test:ci` cambia en su
  incremento), y el resultado final es idéntico al prototipo. `gate_compare` y `pg18` se probaron en bash y en zsh;
  `pg18`, también interrumpido con SIGINT (no deja nada).

## Ficheros

Incremento 3 (`lavado-a/03-arranque`):
- Crear: `backend/src/config/loadEnv.ts`, `backend/src/config/dbConfig.ts`, `backend/src/config/uploads.ts`,
  `backend/src/utils/dbHealth.ts`, `backend/src/app.ts`, `backend/.dockerignore`, `frontend/.dockerignore` y los
  tests `config.dbConfig`, `dbHealth`, `health.routes`, `config.uploads`, `app.uploads` y `config.envExamples`.
- Modificar: `backend/src/config/env.ts`, `backend/src/database.ts`, `backend/src/routes/healthRoutes.ts`,
  `backend/src/middleware/upload.ts`, `backend/src/controllers/accountController.ts`, `backend/src/index.ts`,
  `backend/src/__tests__/config.env.test.ts`, `backend/package.json`, `backend/Dockerfile`, `frontend/Dockerfile`,
  `docker-compose.yml`, `.env.docker.example`, `backend/.env.example`.
- Borrar: `backend/src/uploads/note-images/.gitkeep`, `backend/src/uploads/profile-images/.gitkeep`.

Incremento 4 (`lavado-a/04-migraciones`):
- Mover: `database.sql` a `backend/migrations/000_baseline.sql`.
- Crear: `backend/src/migrator/sqlStatements.ts`, `manifest.ts`, `runner.ts`, `baselineManifest.ts`,
  `backend/src/migrate.ts`, `backend/jest.pg.config.js`, `backend/migrations/baseline-manifest.json` (generado),
  `backend/src/__tests__/helpers/testDb.ts`, los tests `migrator.sqlStatements`, `migrator.manifest`,
  `pg/migrate`, `pg/app` y `pg/dbHealth`.
- Modificar: `backend/src/config/dbConfig.ts`, `backend/package.json`, `backend/jest.config.js`, `backend/Dockerfile`,
  `docker-compose.yml`, `README.md`, `backend/migrations/README.md` (reescrito).

Incremento 5 (`lavado-a/05-correo`):
- Crear: `backend/src/services/emailTransport.ts` y los tests `emailTransport` y `emailService.templates`.
- Modificar: `backend/src/config/env.ts`, `backend/src/services/emailService.ts`, `backend/src/index.ts`,
  `docker-compose.yml`, `.env.docker.example`, `backend/.env.example`.

Fuera del repo (evidencia del coordinador, `~/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul/`):
`05-impl-a/a2/gate-script.sh` (Anexo A, que al aceptar el incremento 4 pasa a `lavado-gate/gate-script.sh`),
`05-impl-a/a2/gate-run.sh` (Anexo B), `05-impl-a/a2/stack-check.sh` (Anexo C), `05-impl-a/a2/env-prueba` y
`env-prueba-5` (Anexo D), una carpeta por candidato dentro de la de su incremento (`05-impl-a/inc3/<commit>/`, igual
en `inc4/` e `inc5/`) y una línea por incremento aceptado en `lavado-gate/accepted.tsv`.

---

## Incremento 3: arranque (`lavado-a/03-arranque`)

### Task 1: Rama y entorno de pruebas

**Files:** ninguno del repo.

**Interfaces:**
- Produces: la rama `lavado-a/03-arranque` en `.claude/worktrees/lavado-a` y la función de shell `j18`, que corre una
  orden en `backend/` dentro de `node:18` con el entorno del gate. Las tareas siguientes la usan.

- [ ] **Step 1: Crear la rama desde `lavado`**

Desde la copia principal del repo:

```bash
cd .claude/worktrees/lavado-a
git status --porcelain
git switch -c lavado-a/03-arranque lavado
git log --oneline -1
export SCRATCH=$(mktemp -d "${TMPDIR:-/tmp}/lavado-a2.XXXXXX"); echo "$SCRATCH"
```

Expected: `git status` vacío, el último commit de `lavado` (hoy `ac7c95f docs(plan): A1, corrige el recuento de LF y
la comprobación de git blame`) y la ruta del directorio temporal, nuevo y vacío, fuera del repo. Los ficheros
temporales de este plan van a `$SCRATCH`, nunca al repo. Si la shell no conserva el estado entre órdenes (en Claude
Code, cada orden es una shell nueva), las definiciones de `SCRATCH` (con la ruta impresa aquí), `j18` y, desde la
tarea 10, `pg18` se guardan en `$SCRATCH/a2.sh` y cada bloque empieza con `. <ruta>/a2.sh`.

- [ ] **Step 2: La función `j18` y la línea base de los tests**

```bash
j18() {
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e NODE_ENV=test \
    -e JWT_SECRET=test-jwt-secret-key-for-ci-pipeline-only-32chars -e DB_HOST="${DB_HOST:-localhost}" \
    -e DB_USER=test -e DB_PASSWORD=test -e DB_NAME=test ${J18_NET:+--network=$J18_NET} \
    -v "$PWD":/w -w /w/backend node:18 "$@"
}
j18 npx jest 2>&1 | grep -E '^(Tests|Test Suites):'
```

Expected: `Test Suites: 22 passed, 22 total` y `Tests: 220 passed, 220 total`. `backend/node_modules` ya está
instalado desde A1 (si no, `j18 npm ci --no-audit --no-fund`). Se monta la raíz de la copia en `/w` porque el test de
los ficheros de ejemplo (tarea 8) lee `docker-compose.yml` y `.env.docker.example`.

### Task 2: Variables validadas al arrancar (K-88, K-20, K-11)

**Files:**
- Modify: `backend/src/config/env.ts` (reescrito)
- Modify: `backend/src/__tests__/config.env.test.ts` (se añaden dos `describe`; los 4 tests de hoy no cambian)

**Interfaces:**
- Produces: `validateEnv(source?): AppEnv`, `validateDbEnv(source?): DbEnv`, `startupWarnings(env): string[]` y
  `ENV_KEYS: string[]` en `config/env.ts`. `AppEnv` tiene `PORT`, `DB_PORT`, `PG_POOL_MAX`, `PG_IDLE_TIMEOUT` y
  `PG_CONN_TIMEOUT` como números y `DB_SSL` como booleano. Mensajes: `<VAR> must be an integer between <min> and
  <max>`, `<VAR> is required`, `DB_SSL must be true or false`, `DB_SSL_CA requires DB_SSL=true`, `DB_SSL_CA file not
  found: <ruta>`, `API_URL must be an absolute http(s) URL`, `API_URL is required in production`, dentro de
  `Invalid environment variables:` como hoy.
- Consumes: nada nuevo.

- [ ] **Step 1: Escribir los tests**

Al principio de `backend/src/__tests__/config.env.test.ts` y al final, tras el `describe('validateEnv')` de hoy:

```diff
diff --git a/backend/src/__tests__/config.env.test.ts b/backend/src/__tests__/config.env.test.ts
index c0ff447..438f6c3 100644
--- a/backend/src/__tests__/config.env.test.ts
+++ b/backend/src/__tests__/config.env.test.ts
@@ -1,3 +1,8 @@
+import fs from 'fs';
+import os from 'os';
+import path from 'path';
+import { startupWarnings, validateEnv } from '../config/env';
+
 describe('validateEnv', () => {
   const original = { ...process.env };
 
@@ -65,3 +70,102 @@ describe('validateEnv', () => {
     expect(() => validateEnv()).toThrow('Invalid environment variables');
   });
 });
+
+describe('validateEnv: variables del arranque (K-11, K-20, K-88)', () => {
+  const base = {
+    NODE_ENV: 'development',
+    DB_HOST: 'db',
+    DB_USER: 'u',
+    DB_PASSWORD: 'p',
+    DB_NAME: 'n',
+    JWT_SECRET: 'a'.repeat(32),
+  };
+
+  it('applies the defaults of the port, the pool and DB_SSL', () => {
+    expect(validateEnv(base)).toMatchObject({
+      PORT: 3001,
+      DB_PORT: 5432,
+      DB_SSL: false,
+      PG_POOL_MAX: 10,
+      PG_IDLE_TIMEOUT: 30000,
+      PG_CONN_TIMEOUT: 2000,
+    });
+  });
+
+  it.each([
+    ['DB_PORT', '0'],
+    ['DB_PORT', '70000'],
+    ['PG_POOL_MAX', ''],
+    ['PG_POOL_MAX', 'abc'],
+    ['PG_POOL_MAX', '0'],
+    ['PG_IDLE_TIMEOUT', '-1'],
+    ['PG_CONN_TIMEOUT', '1.5'],
+    ['PORT', '80a'],
+  ])('rejects %s=%p', (name, value) => {
+    expect(() => validateEnv({ ...base, [name]: value })).toThrow(
+      `${name} must be an integer between`
+    );
+  });
+
+  it.each(['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'])('rejects an empty %s', name => {
+    expect(() => validateEnv({ ...base, [name]: '' })).toThrow(`${name} is required`);
+  });
+
+  it('reads DB_SSL as a boolean and rejects other values', () => {
+    expect(validateEnv({ ...base, DB_SSL: 'true' }).DB_SSL).toBe(true);
+    expect(() => validateEnv({ ...base, DB_SSL: 'yes' })).toThrow('DB_SSL must be true or false');
+  });
+
+  it('accepts DB_SSL_CA only with DB_SSL=true and an existing file', () => {
+    const ca = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ca-')), 'ca.crt');
+    fs.writeFileSync(ca, 'CA');
+    expect(() => validateEnv({ ...base, DB_SSL_CA: ca })).toThrow('DB_SSL_CA requires DB_SSL=true');
+    expect(() => validateEnv({ ...base, DB_SSL: 'true', DB_SSL_CA: `${ca}.missing` })).toThrow(
+      'DB_SSL_CA file not found'
+    );
+    expect(validateEnv({ ...base, DB_SSL: 'true', DB_SSL_CA: ca }).DB_SSL_CA).toBe(ca);
+  });
+
+  it('takes an empty optional value as absent', () => {
+    const env = validateEnv({ ...base, DB_SSL_CA: '', UPLOADS_DIR: '', API_URL: '' });
+    expect(env.DB_SSL_CA).toBeUndefined();
+    expect(env.UPLOADS_DIR).toBeUndefined();
+    expect(env.API_URL).toBeUndefined();
+  });
+
+  it('requires API_URL to be an absolute http(s) URL', () => {
+    expect(() => validateEnv({ ...base, API_URL: '/api' })).toThrow(
+      'API_URL must be an absolute http(s) URL'
+    );
+    expect(() => validateEnv({ ...base, API_URL: 'ftp://notas.example.test' })).toThrow(
+      'API_URL must be an absolute http(s) URL'
+    );
+    expect(validateEnv({ ...base, API_URL: 'https://notas.example.test/api' }).API_URL).toBe(
+      'https://notas.example.test/api'
+    );
+  });
+
+  it('refuses to start in production without API_URL, also when it is empty', () => {
+    const production = { ...base, NODE_ENV: 'production' };
+    expect(() => validateEnv(production)).toThrow('API_URL is required in production');
+    expect(() => validateEnv({ ...production, API_URL: '' })).toThrow(
+      'API_URL is required in production'
+    );
+    expect(validateEnv({ ...production, API_URL: 'https://notas.example.test/api' }).NODE_ENV).toBe(
+      'production'
+    );
+  });
+});
+
+describe('startupWarnings (K-50)', () => {
+  it('warns when the backend runs in development', () => {
+    const warnings = startupWarnings({ NODE_ENV: 'development' });
+    expect(warnings).toHaveLength(1);
+    expect(warnings[0]).toContain('NODE_ENV=development');
+  });
+
+  it('says nothing in production or in the tests', () => {
+    expect(startupWarnings({ NODE_ENV: 'production' })).toEqual([]);
+    expect(startupWarnings({ NODE_ENV: 'test' })).toEqual([]);
+  });
+});
```

- [ ] **Step 2: Ver que fallan**

```bash
j18 npx jest src/__tests__/config.env.test.ts 2>&1 | grep -E 'TS2305|TS2554|^Tests:' | head -3
```

Expected: la suite no compila (ts-jest comprueba tipos): `error TS2305: Module '"../config/env"' has no exported member
'startupWarnings'.` y varias `error TS2554: Expected 0 arguments, but got 1.` (después vienen TS2339 por `DB_SSL`,
`DB_SSL_CA` y `UPLOADS_DIR` y TS2551 por `API_URL`).

- [ ] **Step 3: Escribir `backend/src/config/env.ts`**

```ts
import fs from 'fs';
import { z } from 'zod';

/**
 * Entero de una variable de entorno: si falta, vale `def`; si está, tiene que ser un entero en
 * [min, max]. Una cadena vacía es un error, no el valor por defecto (K-88).
 */
const intVar = (name: string, min: number, max: number, def: number) =>
  z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined) return def;
      const n = /^\d+$/.test(value) ? Number(value) : NaN;
      if (!Number.isInteger(n) || n < min || n > max) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `${name} must be an integer between ${min} and ${max}`,
        });
        return z.NEVER;
      }
      return n;
    });

/** Texto opcional: vacío cuenta como ausente (compose pasa `${VAR:-}` cuando no hay valor). */
const optionalText = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(value => (value === '' ? undefined : value), schema.optional());

const isAbsoluteHttpUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
};

/** Variables de la base de datos: las usan el pool de la app y el ejecutor de migraciones. */
const dbShape = {
  DB_HOST: z.string().min(1, 'DB_HOST is required'),
  DB_PORT: intVar('DB_PORT', 1, 65535, 5432),
  DB_USER: z.string().min(1, 'DB_USER is required'),
  DB_PASSWORD: z.string().min(1, 'DB_PASSWORD is required'),
  DB_NAME: z.string().min(1, 'DB_NAME is required'),
  DB_SSL: z
    .enum(['true', 'false'], { message: 'DB_SSL must be true or false' })
    .default('false')
    .transform(value => value === 'true'),
  DB_SSL_CA: optionalText(z.string()),
  PG_POOL_MAX: intVar('PG_POOL_MAX', 1, 100, 10),
  PG_IDLE_TIMEOUT: intVar('PG_IDLE_TIMEOUT', 0, 86_400_000, 30_000),
  PG_CONN_TIMEOUT: intVar('PG_CONN_TIMEOUT', 1, 60_000, 2_000),
};

const envShape = {
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: intVar('PORT', 1, 65535, 3001),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  ...dbShape,
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  API_URL: optionalText(
    z.string().refine(isAbsoluteHttpUrl, 'API_URL must be an absolute http(s) URL')
  ),
  APP_URL_2: optionalText(z.string()),
  UPLOADS_DIR: optionalText(z.string()),
  ALLOWED_ORIGINS: optionalText(z.string()),
  FRONTEND_URL: optionalText(z.string()),
  APP_URL: optionalText(z.string()),
  EMAIL_USER: optionalText(z.string()),
  EMAIL_APP_PASSWORD: optionalText(z.string()),
};

/** Claves que valida el arranque (las usa el test que compara con backend/.env.example). */
export const ENV_KEYS = Object.keys(envShape);

const checkDbSsl = (env: { DB_SSL: boolean; DB_SSL_CA?: string }, ctx: z.RefinementCtx) => {
  if (env.DB_SSL_CA === undefined) return;
  if (!env.DB_SSL) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['DB_SSL_CA'],
      message: 'DB_SSL_CA requires DB_SSL=true',
    });
  } else if (!fs.existsSync(env.DB_SSL_CA)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['DB_SSL_CA'],
      message: `DB_SSL_CA file not found: ${env.DB_SSL_CA}`,
    });
  }
};

const dbEnvSchema = z.object(dbShape).superRefine(checkDbSsl);

const envSchema = z.object(envShape).superRefine((env, ctx) => {
  checkDbSsl(env, ctx);
  // Una URL de imagen rota no se ve hasta que alguien la abre: en producción, sin API_URL el
  // backend no arranca (spec A 3.1, K-20).
  if (env.NODE_ENV === 'production' && env.API_URL === undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['API_URL'],
      message: 'API_URL is required in production',
    });
  }
});

export type AppEnv = z.infer<typeof envSchema>;
export type DbEnv = z.infer<typeof dbEnvSchema>;

function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, source: NodeJS.ProcessEnv): T {
  const result = schema.safeParse(source);
  if (!result.success) {
    const errors = result.error.errors.map(e => `  ${e.path.join('.')}: ${e.message}`).join('\n');
    throw new Error(`Invalid environment variables:\n${errors}`);
  }
  return result.data;
}

/** Todas las variables del backend; el arranque (index.ts) la llama antes de cargar nada más. */
export function validateEnv(source: NodeJS.ProcessEnv = process.env): AppEnv {
  return parse(envSchema, source);
}

/** Solo las de la base de datos (pool y ejecutor de migraciones). */
export function validateDbEnv(source: NodeJS.ProcessEnv = process.env): DbEnv {
  return parse(dbEnvSchema, source);
}

/** Avisos del arranque que no impiden servir (K-50): fuera de producción y de los tests. */
export function startupWarnings(env: Pick<AppEnv, 'NODE_ENV'>): string[] {
  if (env.NODE_ENV !== 'development') return [];
  return [
    'NODE_ENV=development: los límites de peticiones, las cookies Secure, HSTS y trust proxy ' +
      'están desactivados; en un despliegue tiene que ser production',
  ];
}
```

- [ ] **Step 4: Ver que pasan, y el resto también**

```bash
j18 npx jest src/__tests__/config.env.test.ts 2>&1 | grep -E '^Tests:'
j18 npx jest 2>&1 | grep -E '^(Tests|Test Suites):'
j18 npx tsc --noEmit; echo tsc=$?
backend/node_modules/.bin/prettier --check backend/src/config/env.ts backend/src/__tests__/config.env.test.ts
```

Expected: `Tests: 24 passed, 24 total`; luego 22 suites y 240 tests; `tsc=0`; Prettier sin avisos. `index.ts` sigue
llamando a `validateEnv()` sin argumentos, que lee `process.env`.

- [ ] **Step 5: Commit**

```bash
git add backend/src/config/env.ts backend/src/__tests__/config.env.test.ts
git commit -m "feat(config): valida al arrancar la base, el pool, DB_SSL y API_URL

Enteros en rango sin aceptar vacíos, DB_SSL y DB_SSL_CA, API_URL absoluta y
obligatoria en producción, y el aviso de NODE_ENV=development (K-88, K-20,
K-11, K-50).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 3: Conexión a Postgres con `DB_SSL` (K-11) y sin conectar al importar

**Files:**
- Create: `backend/src/config/loadEnv.ts`, `backend/src/config/dbConfig.ts`,
  `backend/src/__tests__/config.dbConfig.test.ts`
- Modify: `backend/src/database.ts` (reescrito)

**Interfaces:**
- Consumes: `validateDbEnv` (tarea 2).
- Produces: `buildPoolConfig(source?): PoolConfig`; `import './config/loadEnv'` carga `backend/.env`; `pool` de
  `database.ts` ya no se conecta al importarse (el arranque espera a la base en la tarea 6).

- [ ] **Step 1: Escribir el test** `backend/src/__tests__/config.dbConfig.test.ts`

```ts
import fs from 'fs';
import os from 'os';
import path from 'path';
import { buildPoolConfig } from '../config/dbConfig';

const base = { DB_HOST: 'db', DB_USER: 'u', DB_PASSWORD: 'p', DB_NAME: 'n' };

describe('buildPoolConfig (K-11, K-88)', () => {
  it('connects without TLS by default and takes the pool values', () => {
    expect(
      buildPoolConfig({
        ...base,
        DB_PORT: '6543',
        PG_POOL_MAX: '4',
        PG_IDLE_TIMEOUT: '1000',
        PG_CONN_TIMEOUT: '500',
      })
    ).toEqual({
      host: 'db',
      port: 6543,
      user: 'u',
      password: 'p',
      database: 'n',
      ssl: false,
      max: 4,
      idleTimeoutMillis: 1000,
      connectionTimeoutMillis: 500,
    });
  });

  it('NODE_ENV=production alone does not turn TLS on', () => {
    expect(buildPoolConfig({ ...base, NODE_ENV: 'production' }).ssl).toBe(false);
  });

  it('DB_SSL=true verifies the server certificate', () => {
    expect(buildPoolConfig({ ...base, DB_SSL: 'true' }).ssl).toEqual({ rejectUnauthorized: true });
  });

  it('DB_SSL_CA adds the CA from that file', () => {
    const ca = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ca-')), 'ca.crt');
    fs.writeFileSync(ca, '-----BEGIN CERTIFICATE-----\nprueba\n');
    expect(buildPoolConfig({ ...base, DB_SSL: 'true', DB_SSL_CA: ca }).ssl).toEqual({
      rejectUnauthorized: true,
      ca: '-----BEGIN CERTIFICATE-----\nprueba\n',
    });
  });

  it('fails with the variable and its range, not with NaN', () => {
    expect(() => buildPoolConfig({ ...base, PG_POOL_MAX: '' })).toThrow(
      'PG_POOL_MAX must be an integer between 1 and 100'
    );
  });
});
```

- [ ] **Step 2: Ver que falla**

```bash
j18 npx jest src/__tests__/config.dbConfig.test.ts 2>&1 | grep -E 'TS2307' | head -1
```

Expected: `error TS2307: Cannot find module '../config/dbConfig' or its corresponding type declarations.`

- [ ] **Step 3: Escribir `backend/src/config/loadEnv.ts`, `backend/src/config/dbConfig.ts` y `backend/src/database.ts`**

```ts
// Carga backend/.env, si existe, en process.env (sin pisar lo que ya trae el entorno). index.ts y
// migrate.ts lo importan antes que nada; en el contenedor las variables las pone compose.
import dotenv from 'dotenv';

dotenv.config();
```

```ts
import fs from 'fs';
import { PoolConfig } from 'pg';
import { validateDbEnv } from './env';

/**
 * Conexión a Postgres a partir de las variables DB_* y PG_* validadas (spec A 3.1, K-11, K-88).
 * La usan el pool de la app (database.ts) y el ejecutor de migraciones. DB_SSL=false (por
 * defecto): sin TLS, como el Postgres de compose en su red interna. DB_SSL=true: TLS verificando
 * el certificado del servidor, con la CA de DB_SSL_CA si se da.
 */
export function buildPoolConfig(source: NodeJS.ProcessEnv = process.env): PoolConfig {
  const env = validateDbEnv(source);
  return {
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    ssl: env.DB_SSL
      ? {
          rejectUnauthorized: true,
          ...(env.DB_SSL_CA ? { ca: fs.readFileSync(env.DB_SSL_CA, 'utf8') } : {}),
        }
      : false,
    max: env.PG_POOL_MAX,
    idleTimeoutMillis: env.PG_IDLE_TIMEOUT,
    connectionTimeoutMillis: env.PG_CONN_TIMEOUT,
  };
}
```

```ts
import { Pool } from 'pg';
import './config/loadEnv';
import { buildPoolConfig } from './config/dbConfig';
import { logger } from './config/logger';

// El pool no se conecta al importarse: el arranque (index.ts) espera a la base con reintentos y
// /api/health la comprueba en cada llamada (spec A 3.1, K-21).
export const pool = new Pool(buildPoolConfig());

pool.on('error', err => {
  logger.error('Unexpected error on idle PostgreSQL client', { message: err.message });
});
```

- [ ] **Step 4: Ver que pasa**

```bash
j18 npx jest src/__tests__/config.dbConfig.test.ts 2>&1 | grep -E '^Tests:'
j18 npx jest 2>&1 | grep -E '^(Tests|Test Suites):'
j18 npx tsc --noEmit; echo tsc=$?
backend/node_modules/.bin/prettier --check backend/src/config backend/src/database.ts backend/src/__tests__/config.dbConfig.test.ts
```

Expected: `Tests: 5 passed, 5 total`; 23 suites y 245 tests; `tsc=0`; Prettier sin avisos.

- [ ] **Step 5: Commit**

```bash
git add backend/src/config/loadEnv.ts backend/src/config/dbConfig.ts backend/src/database.ts \
  backend/src/__tests__/config.dbConfig.test.ts
git commit -m "fix(db): DB_SSL decide el TLS de Postgres, no NODE_ENV

El pool toma sus valores validados de config/dbConfig.ts y ya no se conecta al
importarse (K-11, K-88).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 4: Salud real (K-21)

**Files:**
- Create: `backend/src/utils/dbHealth.ts`, `backend/src/__tests__/dbHealth.test.ts`,
  `backend/src/__tests__/health.routes.test.ts`
- Modify: `backend/src/routes/healthRoutes.ts` (reescrito)

**Interfaces:**
- Consumes: `pool` de `database.ts`.
- Produces: `checkDatabase(pool, timeoutMs, onError?): Promise<boolean>` (nunca lanza; saca una conexión del pool,
  hace `SELECT 1` con tiempo límite y la devuelve, o la descarta con `release(true)` si falla o no contesta a
  tiempo, también la que llega tarde), `waitForDatabase(pool, { attempts, delayMs, timeoutMs, onRetry? })` (lanza
  `La base de datos no responde tras N intentos: <motivo>`), `closeWithin(close, timeoutMs): Promise<boolean>` (espera
  un cierre como mucho ese tiempo; lo usa el arranque, tarea 6), los tipos `HealthPool` y `HealthClient`, y
  `HEALTH_DB_TIMEOUT_MS = 2000`; `GET /api/health` responde 200 `{"status":"ok"}` o 503 `{"status":"degraded"}`,
  los dos con `timestamp`.

- [ ] **Step 1: Escribir los tests**

```ts
import { HealthClient, checkDatabase, closeWithin, waitForDatabase } from '../utils/dbHealth';

type Answer = 'answers' | 'stalls' | Error;
interface FakeClient extends HealthClient {
  query: jest.Mock;
  release: jest.Mock;
}

/** Pool simulado: cada `connect` da un cliente nuevo que responde, se cuelga o falla según `answers`. */
function fakePool(...answers: Answer[]) {
  const clients: FakeClient[] = [];
  const connect = jest.fn(async () => {
    const answer = answers[Math.min(clients.length, answers.length - 1)];
    const client: FakeClient = {
      query: jest.fn(() =>
        answer === 'answers'
          ? Promise.resolve({ rows: [{ '?column?': 1 }] })
          : answer === 'stalls'
            ? new Promise<never>(() => undefined)
            : Promise.reject(answer)
      ),
      release: jest.fn(),
    };
    clients.push(client);
    return client;
  });
  return { connect, clients };
}

describe('checkDatabase (K-21)', () => {
  it('is true when SELECT 1 answers, and gives the connection back to the pool', async () => {
    const pool = fakePool('answers');
    await expect(checkDatabase(pool, 100)).resolves.toBe(true);
    expect(pool.clients[0].query).toHaveBeenCalledWith('SELECT 1');
    expect(pool.clients[0].release).toHaveBeenCalledWith();
  });

  it('is false and gives the reason when the query fails, and discards the connection', async () => {
    const pool = fakePool(new Error('ECONNRESET'));
    const onError = jest.fn();
    await expect(checkDatabase(pool, 100, onError)).resolves.toBe(false);
    expect(onError).toHaveBeenCalledWith('ECONNRESET');
    expect(pool.clients[0].release).toHaveBeenCalledWith(true);
  });

  it('is false when no connection can be made', async () => {
    const onError = jest.fn();
    const pool = { connect: jest.fn().mockRejectedValue(new Error('ECONNREFUSED')) };
    await expect(checkDatabase(pool, 100, onError)).resolves.toBe(false);
    expect(onError).toHaveBeenCalledWith('ECONNREFUSED');
  });

  it('a connection that stalls: false in time, and the connection is discarded, not kept checked out', async () => {
    const pool = fakePool('stalls');
    const onError = jest.fn();
    await expect(checkDatabase(pool, 50, onError)).resolves.toBe(false);
    expect(onError).toHaveBeenCalledWith('sin respuesta en 50 ms');
    expect(pool.clients[0].release).toHaveBeenCalledWith(true);
  });

  it('a connection that arrives after the time limit is discarded as soon as it arrives', async () => {
    let arrive: (client: FakeClient) => void = () => undefined;
    const late: FakeClient = { query: jest.fn(), release: jest.fn() };
    const pool = { connect: jest.fn(() => new Promise<FakeClient>(resolve => (arrive = resolve))) };
    await expect(checkDatabase(pool, 20)).resolves.toBe(false);
    arrive(late);
    await new Promise(resolve => setImmediate(resolve));
    expect(late.release).toHaveBeenCalledWith(true);
    expect(late.query).not.toHaveBeenCalled();
  });
});

describe('waitForDatabase', () => {
  it('retries until the database answers', async () => {
    const pool = fakePool(
      new Error('the database system is starting up'),
      new Error('the database system is starting up'),
      'answers'
    );
    const onRetry = jest.fn();
    await waitForDatabase(pool, { attempts: 5, delayMs: 1, timeoutMs: 100, onRetry });
    expect(pool.connect).toHaveBeenCalledTimes(3);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });

  it('gives up after the last attempt with the last reason', async () => {
    const pool = fakePool(new Error('ECONNRESET'));
    await expect(
      waitForDatabase(pool, { attempts: 3, delayMs: 1, timeoutMs: 100 })
    ).rejects.toThrow('La base de datos no responde tras 3 intentos: ECONNRESET');
    expect(pool.connect).toHaveBeenCalledTimes(3);
  });

  it('with a stalled database, gives up and leaves no connection checked out', async () => {
    const pool = fakePool('stalls');
    await expect(waitForDatabase(pool, { attempts: 3, delayMs: 1, timeoutMs: 30 })).rejects.toThrow(
      'La base de datos no responde tras 3 intentos: sin respuesta en 30 ms'
    );
    expect(pool.clients).toHaveLength(3);
    for (const client of pool.clients) expect(client.release).toHaveBeenCalledWith(true);
  });
});

describe('closeWithin', () => {
  it('is true when the close ends in time', async () => {
    await expect(closeWithin(() => Promise.resolve(), 100)).resolves.toBe(true);
  });

  it('does not wait for a close that never ends', async () => {
    const start = Date.now();
    await expect(closeWithin(() => new Promise<void>(() => undefined), 50)).resolves.toBe(false);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('is false when the close fails', async () => {
    await expect(closeWithin(() => Promise.reject(new Error('x')), 100)).resolves.toBe(false);
  });
});
```

```ts
/**
 * /api/health con la base simulada (K-21): 200 si responde, 503 `degraded` si no.
 */
import express from 'express';
import request from 'supertest';
import { pool } from '../database';
import { logger } from '../config/logger';
import healthRoutes from '../routes/healthRoutes';

jest.mock('../database', () => ({ pool: { connect: jest.fn() } }));
jest.mock('../config/logger', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));

const connect = pool.connect as jest.Mock;
const client = { query: jest.fn(), release: jest.fn() };
const app = express();
app.use('/api/health', healthRoutes);

describe('GET /api/health', () => {
  it('answers 200 ok when SELECT 1 works', async () => {
    connect.mockResolvedValue(client);
    client.query.mockResolvedValue({ rows: [] });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(client.query).toHaveBeenCalledWith('SELECT 1');
  });

  it('answers 503 degraded and logs the reason when the database fails', async () => {
    connect.mockRejectedValue(new Error('ECONNREFUSED'));
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(logger.warn).toHaveBeenCalledWith('[HEALTH] La base de datos no responde', {
      reason: 'ECONNREFUSED',
    });
  });

  it('answers 503 when the database does not answer in time, and discards that connection', async () => {
    client.release.mockClear();
    connect.mockResolvedValue(client);
    client.query.mockReturnValue(new Promise(() => undefined));
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(client.release).toHaveBeenCalledWith(true);
  });
});
```

- [ ] **Step 2: Ver que fallan**

```bash
j18 npx jest src/__tests__/dbHealth.test.ts src/__tests__/health.routes.test.ts 2>&1 | grep -E 'TS2307|✕|^Tests:'
```

Expected: `dbHealth.test.ts` no compila (`TS2307: Cannot find module '../utils/dbHealth'`) y en
`health.routes.test.ts` fallan los 3 tests (`Tests: 3 failed, 3 total`): la ruta de hoy responde 200 sin consultar
la base. La conexión colgada se prueba con clientes simulados cuya consulta no vuelve nunca: la comprobación acaba a
tiempo y el cliente sale con `release(true)`; la tarea 14 lo repite con un Pool de pg real.

- [ ] **Step 3: Escribir `backend/src/utils/dbHealth.ts` y `backend/src/routes/healthRoutes.ts`**

```ts
/** Lo único que la salud necesita de un cliente de pg sacado del pool. */
export interface HealthClient {
  query(text: string): Promise<unknown>;
  /** `release(true)`: el pool lo cierra y lo descarta en lugar de guardarlo. */
  release(destroy?: boolean): void;
}

/** Lo único que la salud necesita del pool de pg. */
export interface HealthPool {
  connect(): Promise<HealthClient>;
}

/**
 * Conexión y `SELECT 1` con tiempo límite (spec A 3.1, K-21). Nunca lanza: devuelve si la base
 * respondió y pasa el motivo del fallo a `onError`. Una consulta que no vuelve no se puede
 * cancelar, así que su conexión se descarta (`release(true)`) en lugar de quedar sacada del pool
 * para siempre; la que llega después del límite se descarta al llegar. Una conexión que no
 * termina de abrirse la corta el pool a los PG_CONN_TIMEOUT ms (dbConfig.ts).
 */
export async function checkDatabase(
  pool: HealthPool,
  timeoutMs: number,
  onError?: (reason: string) => void
): Promise<boolean> {
  let client: HealthClient | undefined;
  let finished = false;
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`sin respuesta en ${timeoutMs} ms`)), timeoutMs);
  });
  const check = async (): Promise<void> => {
    const connected = await pool.connect();
    if (finished) {
      connected.release(true);
      return;
    }
    client = connected;
    await connected.query('SELECT 1');
  };
  let ok = false;
  try {
    await Promise.race([check(), timeout]);
    ok = true;
  } catch (error) {
    onError?.(error instanceof Error ? error.message : String(error));
  } finally {
    finished = true;
    clearTimeout(timer);
    if (ok) client?.release();
    else client?.release(true);
  }
  return ok;
}

export interface WaitOptions {
  attempts: number;
  delayMs: number;
  timeoutMs: number;
  onRetry?: (attempt: number, reason: string) => void;
}

/** Reintenta `checkDatabase`; si la base no responde en ningún intento, lanza con el último motivo. */
export async function waitForDatabase(pool: HealthPool, options: WaitOptions): Promise<void> {
  let reason = '';
  for (let attempt = 1; attempt <= options.attempts; attempt++) {
    const ok = await checkDatabase(pool, options.timeoutMs, r => {
      reason = r;
    });
    if (ok) return;
    if (attempt < options.attempts) {
      options.onRetry?.(attempt, reason);
      await new Promise(resolve => setTimeout(resolve, options.delayMs));
    }
  }
  throw new Error(`La base de datos no responde tras ${options.attempts} intentos: ${reason}`);
}

/**
 * Espera a `close` como mucho `timeoutMs`: el cierre antes de salir con error no puede dejar el
 * proceso esperando a una conexión colgada. Devuelve si terminó bien a tiempo.
 */
export async function closeWithin(close: () => Promise<void>, timeoutMs: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<boolean>(resolve => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  try {
    return await Promise.race([
      close().then(
        () => true,
        () => false
      ),
      limit,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
```

```ts
import { Router } from 'express';
import { pool } from '../database';
import { logger } from '../config/logger';
import { checkDatabase } from '../utils/dbHealth';

/** Tiempo límite del `SELECT 1`: por debajo de los 5 s del healthcheck de compose. */
export const HEALTH_DB_TIMEOUT_MS = 2000;

const router = Router();

// Salud real (spec A 3.1, K-21): 200 si la base responde, 503 `degraded` si no.
router.get('/', async (_req, res) => {
  const ok = await checkDatabase(pool, HEALTH_DB_TIMEOUT_MS, reason =>
    logger.warn('[HEALTH] La base de datos no responde', { reason })
  );
  res
    .status(ok ? 200 : 503)
    .json({ status: ok ? 'ok' : 'degraded', timestamp: new Date().toISOString() });
});

export default router;
```

- [ ] **Step 4: Ver que pasan**

```bash
j18 npx jest src/__tests__/dbHealth.test.ts src/__tests__/health.routes.test.ts 2>&1 | grep -E '^Tests:'
j18 npx jest 2>&1 | grep -E '^(Tests|Test Suites):'
j18 npx tsc --noEmit; echo tsc=$?
backend/node_modules/.bin/prettier --check backend/src/utils/dbHealth.ts backend/src/routes/healthRoutes.ts \
  backend/src/__tests__/dbHealth.test.ts backend/src/__tests__/health.routes.test.ts
```

Expected: `Tests: 14 passed, 14 total` (el de tiempo límite de la ruta tarda unos 2 s); 25 suites y 259 tests;
`tsc=0`; Prettier sin avisos.

- [ ] **Step 5: Commit**

```bash
git add backend/src/utils/dbHealth.ts backend/src/routes/healthRoutes.ts \
  backend/src/__tests__/dbHealth.test.ts backend/src/__tests__/health.routes.test.ts
git commit -m "fix(health): /api/health comprueba la base y responde 503 si no contesta

SELECT 1 con 2 s de límite; {\"status\":\"degraded\"} y aviso en el log si falla
(K-21). Una conexión que no contesta se descarta en vez de quedar sacada del
pool. waitForDatabase y closeWithin quedan listas para el arranque.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 5: Una sola raíz de ficheros subidos, `UPLOADS_DIR` (K-10)

**Files:**
- Create: `backend/src/config/uploads.ts`, `backend/src/__tests__/config.uploads.test.ts`
- Modify: `backend/src/middleware/upload.ts`, `backend/src/controllers/accountController.ts`
- Delete: `backend/src/uploads/note-images/.gitkeep`, `backend/src/uploads/profile-images/.gitkeep`

**Interfaces:**
- Produces: `getUploadsDir(): string` (se lee en cada llamada, así que los tests pueden cambiar `UPLOADS_DIR`),
  `ensureUploadDirs(root?)`, `UPLOAD_SUBDIRS`. multer, `deleteImage` y `accountController` escriben y borran bajo
  `getUploadsDir()`.

- [ ] **Step 1: Escribir el test**

```ts
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ensureUploadDirs, getUploadsDir } from '../config/uploads';

describe('uploads root (K-10)', () => {
  const saved = process.env.UPLOADS_DIR;
  afterEach(() => {
    if (saved === undefined) delete process.env.UPLOADS_DIR;
    else process.env.UPLOADS_DIR = saved;
  });

  it('is UPLOADS_DIR when it is set', () => {
    process.env.UPLOADS_DIR = '/app/uploads';
    expect(getUploadsDir()).toBe('/app/uploads');
  });

  it('is uploads under the working directory without UPLOADS_DIR', () => {
    delete process.env.UPLOADS_DIR;
    expect(getUploadsDir()).toBe(path.join(process.cwd(), 'uploads'));
  });

  it('ensureUploadDirs creates the three directories', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uploads-'));
    ensureUploadDirs(root);
    expect(fs.readdirSync(root).sort()).toEqual([
      'group-note-images',
      'note-images',
      'profile-images',
    ]);
  });
});
```

- [ ] **Step 2: Ver que falla**

```bash
j18 npx jest src/__tests__/config.uploads.test.ts 2>&1 | grep -E 'TS2307' | head -1
```

Expected: `error TS2307: Cannot find module '../config/uploads' or its corresponding type declarations.`

- [ ] **Step 3: Escribir `backend/src/config/uploads.ts` y cambiar los dos usuarios**

```ts
import fs from 'fs';
import path from 'path';

/** Subdirectorios de la raíz de ficheros subidos: perfil, notas y notas de grupo. */
export const UPLOAD_SUBDIRS = ['profile-images', 'note-images', 'group-note-images'] as const;

/**
 * Raíz única de los ficheros subidos (spec A 3.1, K-10): multer escribe ahí, el servidor de
 * estáticos sirve desde ahí y el borrado borra ahí. Es `UPLOADS_DIR` (en la imagen,
 * `/app/uploads`, el volumen) o, si falta, `uploads` bajo el directorio de trabajo (en
 * desarrollo, `backend/uploads`, ignorado por Git).
 */
export function getUploadsDir(): string {
  return path.resolve(process.env.UPLOADS_DIR || 'uploads');
}

export function ensureUploadDirs(root: string = getUploadsDir()): void {
  for (const dir of UPLOAD_SUBDIRS) fs.mkdirSync(path.join(root, dir), { recursive: true });
}
```

```diff
diff --git a/backend/src/middleware/upload.ts b/backend/src/middleware/upload.ts
index 35510d4..e62cb78 100644
--- a/backend/src/middleware/upload.ts
+++ b/backend/src/middleware/upload.ts
@@ -4,6 +4,7 @@ import fs from 'fs';
 import { Request, Response, NextFunction } from 'express';
 import { safeDeleteFile } from '../utils/pathHelpers';
 import { logger } from '../config/logger';
+import { getUploadsDir } from '../config/uploads';
 
 // ─── Types ────────────────────────────────────────────────────────────────────
 
@@ -21,7 +22,6 @@ const ALLOWED_MIME_TO_EXT: Record<string, string> = {
 };
 
 const MAX_FILE_SIZE = 25 * 1024 * 1024;
-const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');
 
 // ─── Helpers ──────────────────────────────────────────────────────────────────
 
@@ -42,8 +42,8 @@ function ensureDir(dir: string): void {
 const noteStorage = multer.diskStorage({
   destination: (req, _file, cb) => {
     const dir = req.originalUrl.includes('/user-groups')
-      ? path.join(UPLOADS_DIR, 'group-note-images')
-      : path.join(UPLOADS_DIR, 'note-images');
+      ? path.join(getUploadsDir(), 'group-note-images')
+      : path.join(getUploadsDir(), 'note-images');
     ensureDir(dir);
     cb(null, dir);
   },
@@ -65,7 +65,7 @@ export const upload = multer({
 
 const profileStorage = multer.diskStorage({
   destination: (_req, _file, cb) => {
-    const dir = path.join(UPLOADS_DIR, 'profile-images');
+    const dir = path.join(getUploadsDir(), 'profile-images');
     ensureDir(dir);
     cb(null, dir);
   },
@@ -115,7 +115,7 @@ export const handleMulterError = (
 export const deleteImage = async (imageUrl: string): Promise<void> => {
   try {
     const relativePath = imageUrl.startsWith('/') ? imageUrl.slice(1) : imageUrl;
-    const deleted = await safeDeleteFile(relativePath, UPLOADS_DIR);
+    const deleted = await safeDeleteFile(relativePath, getUploadsDir());
     if (!deleted) {
       logger.warn('No se pudo eliminar imagen (ruta insegura o archivo no encontrado)', {
         imageUrl,
```

```diff
diff --git a/backend/src/controllers/accountController.ts b/backend/src/controllers/accountController.ts
index b2c0dee..c949ac4 100644
--- a/backend/src/controllers/accountController.ts
+++ b/backend/src/controllers/accountController.ts
@@ -9,6 +9,7 @@ import { safeDeleteFile, extractSafeRelativePath } from '../utils/pathHelpers';
 import { getBaseServerUrl, getProfileImageUrl } from '../utils/urlHelpers';
 import { NotFoundError, UnauthorizedError, BadRequestError } from '../errors/AppError';
 import { RequestWithFile } from '../middleware/upload';
+import { getUploadsDir } from '../config/uploads';
 
 dotenv.config();
 
@@ -42,8 +43,7 @@ export const accountController = {
         const safePath = extractSafeRelativePath(previousImagePath, '/uploads/');
 
         if (safePath) {
-          const uploadsDir = path.join(__dirname, '..', '..', 'uploads');
-          await safeDeleteFile(safePath, uploadsDir);
+          await safeDeleteFile(safePath, getUploadsDir());
         } else {
           console.warn(`Path inseguro detectado en DB: ${previousImagePath}`);
         }
@@ -58,14 +58,7 @@ export const accountController = {
 
       if (result.rows.length === 0) {
         // Corregir la ruta para eliminar la imagen en caso de error
-        const uploadedImagePath = path.join(
-          __dirname,
-          '..',
-          'config',
-          'uploads',
-          'profile-images',
-          req.file.filename
-        );
+        const uploadedImagePath = path.join(getUploadsDir(), 'profile-images', req.file.filename);
         if (fs.existsSync(uploadedImagePath)) {
           await fs.promises.unlink(uploadedImagePath);
         }
@@ -86,14 +79,7 @@ export const accountController = {
     } catch (error) {
       // Corregir la ruta para eliminar la imagen en caso de error
       if (req.file) {
-        const uploadedImagePath = path.join(
-          __dirname,
-          '..',
-          'config',
-          'uploads',
-          'profile-images',
-          req.file.filename
-        );
+        const uploadedImagePath = path.join(getUploadsDir(), 'profile-images', req.file.filename);
         if (fs.existsSync(uploadedImagePath)) {
           await fs.promises.unlink(uploadedImagePath);
         }
@@ -206,8 +192,7 @@ export const accountController = {
       if (user.profile_image) {
         const safePath = extractSafeRelativePath(user.profile_image, '/uploads/');
         if (safePath) {
-          const uploadsDir = path.join(__dirname, '..', 'uploads');
-          await safeDeleteFile(safePath, uploadsDir);
+          await safeDeleteFile(safePath, getUploadsDir());
         }
       }
 
```

```bash
git rm -q backend/src/uploads/note-images/.gitkeep backend/src/uploads/profile-images/.gitkeep
grep -rn "__dirname" backend/src/middleware/upload.ts backend/src/controllers/accountController.ts
```

Expected del `grep`: nada.

- [ ] **Step 4: Ver que pasa**

```bash
j18 npx jest src/__tests__/config.uploads.test.ts 2>&1 | grep -E '^Tests:'
j18 npx jest 2>&1 | grep -E '^(Tests|Test Suites):'
j18 npx tsc --noEmit; echo tsc=$?
backend/node_modules/.bin/prettier --check backend/src/config/uploads.ts backend/src/middleware/upload.ts \
  backend/src/controllers/accountController.ts backend/src/__tests__/config.uploads.test.ts
```

Expected: `Tests: 3 passed, 3 total`; 26 suites y 262 tests; `tsc=0`; Prettier sin avisos. (Hasta la tarea 6, el
servidor de estáticos de `index.ts` aún sirve `dist/uploads`; la rama no se acepta antes de esa tarea.)

- [ ] **Step 5: Commit**

```bash
git add backend/src/config/uploads.ts backend/src/middleware/upload.ts \
  backend/src/controllers/accountController.ts backend/src/__tests__/config.uploads.test.ts
git commit -m "fix(uploads): multer y los borrados usan una sola raíz, UPLOADS_DIR

Antes había cuatro rutas distintas según el fichero (K-10). Fuera los .gitkeep
de src/uploads, que ya no se usa.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 6: `createApp()` y un arranque que espera a la base (K-21, K-50, K-33)

**Files:**
- Create: `backend/src/app.ts`, `backend/src/__tests__/app.uploads.test.ts`
- Modify: `backend/src/index.ts` (reescrito)

**Interfaces:**
- Consumes: `validateEnv` y `startupWarnings` (tarea 2), `pool` (tarea 3), `waitForDatabase` y `closeWithin`
  (tarea 4), `getUploadsDir` y `ensureUploadDirs` (tarea 5).
- Produces: `createApp(): express.Express`, la app entera sin `listen` (la usan los tests HTTP de A, B y C).
  `index.ts`: valida (`[STARTUP] Configuración de entorno inválida` y salida 1), avisa, crea los directorios, espera
  a la base (`[STARTUP] Sin base de datos, el backend no arranca` y salida 1 tras 10 intentos, con el cierre del pool
  acotado a 5 s) y sirve.

- [ ] **Step 1: Escribir el test**

```ts
/**
 * Ficheros subidos con la app entera (createApp, K-10, K-20): se escriben y se sirven bajo
 * UPLOADS_DIR, el reemplazo de la foto de perfil borra la anterior en esa misma raíz y las URLs
 * nuevas de perfil y de grupo salen con API_URL. Base de datos y autenticación simuladas.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import request from 'supertest';
import { pool } from '../database';
import { createApp } from '../app';

jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.user = { id: 'u-1', email: 'ana@example.test' };
    next();
  },
}));

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);
const H = { 'X-Requested-With': 'XMLHttpRequest' };
const query = pool.query as jest.Mock;
const saved = {
  UPLOADS_DIR: process.env.UPLOADS_DIR,
  API_URL: process.env.API_URL,
  APP_URL_2: process.env.APP_URL_2,
};
let root: string;
let app: express.Express;

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'uploads-'));
  process.env.UPLOADS_DIR = root;
  process.env.API_URL = 'https://notas.example.test/api';
  delete process.env.APP_URL_2;
  app = createApp();
});

afterAll(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(root, { recursive: true, force: true });
});

describe('uploads under UPLOADS_DIR', () => {
  it('stores a note image there and serves it at /uploads and /note-images', async () => {
    const res = await request(app)
      .post('/api/notes/upload-image')
      .set(H)
      .attach('image', PNG, { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(200);
    const url: string = res.body.data.imageUrl;
    expect(url).toMatch(/^\/uploads\/note-images\/\d+-\d+\.png$/);
    expect(fs.existsSync(path.join(root, url.replace('/uploads/', '')))).toBe(true);

    const viaUploads = await request(app).get(url);
    expect(viaUploads.status).toBe(200);
    expect(viaUploads.headers['content-type']).toBe('image/png');
    expect((await request(app).get(url.replace('/uploads', ''))).status).toBe(200);
  });

  it('replaces the profile image, deletes the old one and answers with an API_URL URL', async () => {
    fs.mkdirSync(path.join(root, 'profile-images'), { recursive: true });
    fs.writeFileSync(path.join(root, 'profile-images', 'profile-old.png'), PNG);
    query
      .mockResolvedValueOnce({
        rows: [{ profile_image: '/uploads/profile-images/profile-old.png' }],
      })
      .mockImplementationOnce(async (_sql: string, [image]: string[]) => ({
        rows: [{ id: 'u-1', username: 'ana', email: 'ana@example.test', profile_image: image }],
      }));

    const res = await request(app)
      .post('/api/account/upload-profile-image')
      .set(H)
      .attach('image', PNG, { filename: 'b.png', contentType: 'image/png' });
    expect(res.status).toBe(200);
    expect(res.body.profile_image).toMatch(
      /^https:\/\/notas\.example\.test\/uploads\/profile-images\/profile-\d+-\d+\.png$/
    );
    expect(fs.existsSync(path.join(root, 'profile-images', 'profile-old.png'))).toBe(false);
    const stored = new URL(res.body.profile_image).pathname;
    expect((await request(app).get(stored)).status).toBe(200);
  });

  it('stores a group note image there and answers with an API_URL URL', async () => {
    const res = await request(app)
      .post('/api/user-groups/g-1/notes/upload-image')
      .set(H)
      .attach('image', PNG, { filename: 'c.png', contentType: 'image/png' });
    expect(res.status).toBe(200);
    const url: string = res.body.data.imageUrl;
    expect(url).toMatch(
      /^https:\/\/notas\.example\.test\/uploads\/group-note-images\/\d+-\d+\.png$/
    );
    expect((await request(app).get(new URL(url).pathname)).status).toBe(200);
  });
});
```

- [ ] **Step 2: Ver que falla**

```bash
j18 npx jest src/__tests__/app.uploads.test.ts 2>&1 | grep -E 'TS2307' | head -1
```

Expected: `error TS2307: Cannot find module '../app' or its corresponding type declarations.`

- [ ] **Step 3: Escribir `backend/src/app.ts` e `backend/src/index.ts`**

`app.ts` es el cuerpo de `index.ts:43-191` de hoy dentro de `createApp()`, con dos cambios: los estáticos salen de
`getUploadsDir()` (antes `index.ts:77-105`, que también creaba los directorios: ahora lo hace el arranque) y ya no
hay montaje propio para `/uploads/group-note-images`. Las líneas movidas no cambian, comentarios incluidos.

```ts
import express from 'express';
import path from 'path';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import authRoutes from './routes/auth';
import notesRoutes from './routes/noteRoutes';
import groupRoutes from './routes/noteGroupRoutes';
import userGroupRoutes from './routes/userGroupsRoutes';
import accountRoutes from './routes/accountRoutes';
import reminderRoutes from './routes/reminderRoutes';
import contactRoutes from './routes/contact';
import passwordRoutes from './routes/passwordRoutes';
import healthRoutes from './routes/healthRoutes';
import { generalApiLimiter, uploadsLimiter } from './middleware/rateLimiter';
import { requireXRequestedWith } from './middleware/csrf';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { getUploadsDir } from './config/uploads';
import { logger } from './config/logger';

/**
 * La aplicación Express sin escuchar ni conectar nada: index.ts la sirve tras validar el entorno
 * y esperar a la base, y los tests la montan con supertest (spec A 3.6, K-33).
 */
export function createApp(): express.Express {
  const app = express();

  // Trust the first reverse proxy (Nginx/Cloudflare) to get real client IP for rate limiting
  if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
  }

  // Security headers with Helmet
  const isProduction = process.env.NODE_ENV === 'production';

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          // 'unsafe-inline' sólo en desarrollo (Tailwind/CRA lo necesita en dev)
          styleSrc: isProduction ? ["'self'"] : ["'self'", "'unsafe-inline'"],
          scriptSrc: ["'self'"],
          // Eliminar data: (exfiltración); mantener blob: (imágenes locales)
          imgSrc: ["'self'", 'blob:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          mediaSrc: ["'self'"],
          frameSrc: ["'none'"],
        },
      },
      // HSTS: 1 año, subdominios, preload — sólo en producción
      hsts: isProduction ? { maxAge: 31536000, includeSubDomains: true, preload: true } : false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  // Ficheros subidos: una sola raíz, UPLOADS_DIR (spec A 3.1, K-10). `/uploads` cubre también
  // `/uploads/group-note-images`; `/note-images` es la ruta de las imágenes de notas.
  const uploadsDir = getUploadsDir();
  app.use('/note-images', uploadsLimiter);
  app.use('/uploads', uploadsLimiter);
  app.use('/note-images', express.static(path.join(uploadsDir, 'note-images')));
  app.use('/uploads', express.static(uploadsDir));

  // CORS: always active; allowed origins controlled via ALLOWED_ORIGINS env var
  const rawOrigins =
    process.env.ALLOWED_ORIGINS || process.env.FRONTEND_URL || 'http://localhost:3000';
  const allowedOrigins = rawOrigins
    .split(',')
    .map((o: string) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: (
        origin: string | undefined,
        callback: (err: Error | null, allow?: boolean) => void
      ) => {
        // Allow requests without Origin header (mobile apps, curl, server-to-server)
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) return callback(null, true);
        logger.warn('[CORS] Request rejected from unlisted origin', { origin });
        callback(new Error(`CORS: Origin "${origin}" not in allowed list`));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    })
  );

  app.use(express.json());
  app.use(cookieParser());

  app.use('/api/health', healthRoutes); // sin rate limit — usada por healthchecks

  // Apply rate limiting to all API routes
  app.use('/api', generalApiLimiter);

  // Defensa CSRF: exige X-Requested-With en métodos mutantes de la API
  app.use('/api', requireXRequestedWith);

  app.use(
    '/uploads',
    (
      err: Error & { code?: string },
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err && err.code === 'EACCES') {
        logger.error('Error de permisos en el sistema de archivos', { error: err.message });
        return res.status(500).json({
          success: false,
          error: { message: 'Error de permisos al acceder a los archivos' },
        });
      }
      if (err && err.code === 'ENOENT') {
        return res.status(404).json({
          success: false,
          error: { message: 'Imagen no encontrada' },
        });
      }
      next(err);
    }
  );

  // Configurar rutas
  app.use('/api/auth', authRoutes); // Rutas de autenticación
  app.use('/api/notes', notesRoutes); // Rutas de notas
  app.use('/api/groups', groupRoutes);
  app.use('/api/user-groups', userGroupRoutes);
  app.use('/api/account', accountRoutes);
  app.use('/api/reminders', reminderRoutes);
  app.use('/api/contact', contactRoutes);
  app.use('/api/password', passwordRoutes);

  // Middleware de logging para depuración (solo en desarrollo)
  if (process.env.NODE_ENV !== 'production') {
    app.use((req, res, next) => {
      logger.debug(`${req.method} ${req.url}`);
      next();
    });
  }

  // Middleware para manejar rutas no encontradas (404)
  app.use(notFoundHandler);

  // Centralized error handler (MUST be last middleware)
  app.use(errorHandler);

  return app;
}
```

```ts
// Arranque del backend (spec A 3.1): valida el entorno, prepara los directorios de ficheros
// subidos, espera a la base de datos y sirve la app (app.ts). La base, las rutas y las tareas se
// cargan después de validar, porque database.ts construye el pool al importarse.
import './config/loadEnv';
import { logger } from './config/logger';
import { AppEnv, startupWarnings, validateEnv } from './config/env';
import { ensureUploadDirs, getUploadsDir } from './config/uploads';

/** Espera a la base al arrancar: 10 intentos de 2 s cada 2 s, unos 40 s antes de rendirse. */
const DB_WAIT = { attempts: 10, delayMs: 2000, timeoutMs: 2000 };
/** Lo más que espera el cierre del pool antes de salir con error: una conexión colgada no lo para. */
const POOL_END_TIMEOUT_MS = 5000;

async function main(): Promise<void> {
  let env: AppEnv;
  try {
    env = validateEnv();
  } catch (err) {
    logger.error('[STARTUP] Configuración de entorno inválida', {
      error: err instanceof Error ? err.message : err,
    });
    process.exit(1);
  }
  for (const warning of startupWarnings(env)) logger.warn(`[STARTUP] ${warning}`);

  const uploadsDir = getUploadsDir();
  ensureUploadDirs(uploadsDir);

  const { pool } = await import('./database');
  const { closeWithin, waitForDatabase } = await import('./utils/dbHealth');
  try {
    await waitForDatabase(pool, {
      ...DB_WAIT,
      onRetry: (attempt, reason) =>
        logger.warn(`[STARTUP] La base de datos no responde (intento ${attempt}): ${reason}`),
    });
  } catch (err) {
    logger.error('[STARTUP] Sin base de datos, el backend no arranca', {
      error: err instanceof Error ? err.message : err,
    });
    await closeWithin(() => pool.end(), POOL_END_TIMEOUT_MS);
    process.exit(1);
  }

  const { createApp } = await import('./app');
  const { setupTrashCleanup } = await import('./utils/cleanupTasks');
  const { setupEmailScheduler } = await import('./utils/emailTasks');
  const app = createApp();

  async function cleanupExpiredTokens() {
    try {
      const result = await pool.query(
        'DELETE FROM password_reset_tokens WHERE expires_at < NOW() OR used = TRUE'
      );
      if (result.rowCount && result.rowCount > 0) {
        logger.info(`Tokens expirados eliminados: ${result.rowCount}`);
      }
    } catch (error) {
      logger.error('Error al limpiar tokens', {
        error: error instanceof Error ? error.message : 'Unknown',
      });
    }
  }

  // Ejecutar cada día
  const cleanupIntervalId = setInterval(cleanupExpiredTokens, 24 * 60 * 60 * 1000);

  const server = app.listen(env.PORT, () => {
    logger.info(`Servidor ejecutándose en el puerto ${env.PORT}`);
    logger.info(`Directorio de uploads: ${uploadsDir}`);
    logger.info(`Entorno: ${env.NODE_ENV}`);

    // Iniciar tareas programadas
    setupTrashCleanup();
    setupEmailScheduler();
  });

  async function shutdown(signal: string): Promise<void> {
    logger.info(`Señal ${signal} recibida — iniciando apagado graceful`);
    clearInterval(cleanupIntervalId);
    server.close(() => {
      logger.info('Servidor HTTP cerrado');
    });
    try {
      await pool.end();
      logger.info('Pool de PostgreSQL cerrado correctamente');
    } catch (err) {
      logger.error('Error al cerrar el pool de PostgreSQL', { err });
    }
    process.exit(0);
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

void main();
```

- [ ] **Step 4: Ver que pasa**

```bash
j18 npx jest src/__tests__/app.uploads.test.ts 2>&1 | grep -E '^Tests:'
j18 npx jest 2>&1 | grep -E '^(Tests|Test Suites):'
j18 npx tsc --noEmit; echo tsc=$?
backend/node_modules/.bin/prettier --check backend/src/app.ts backend/src/index.ts backend/src/__tests__/app.uploads.test.ts
```

Expected: `Tests: 3 passed, 3 total`; 27 suites y 265 tests; `tsc=0`; Prettier sin avisos. La salida con la base
colgada se prueba en la pila (tarea 9, Anexo C): con Postgres congelado, el arranque sale con 1 en unos 40 s.

- [ ] **Step 5: Commit**

```bash
git add backend/src/app.ts backend/src/index.ts backend/src/__tests__/app.uploads.test.ts
git commit -m "fix(arranque): la app sale de createApp y el arranque espera a la base

index.ts valida el entorno, avisa fuera de producción, crea los directorios de
UPLOADS_DIR, espera a Postgres (10 intentos) y solo entonces sirve; si la base
no contesta, sale con 1 sin esperar más de 5 s al cierre del pool. Los
estáticos salen de UPLOADS_DIR (K-10, K-21, K-50, K-33).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 7: Imágenes: plantillas en `dist`, `UPLOADS_DIR`, healthcheck por IPv4 y `.dockerignore` (K-09, K-53)

**Files:**
- Modify: `backend/package.json` (script `postbuild`), `backend/Dockerfile`, `frontend/Dockerfile`
- Create: `backend/.dockerignore`, `frontend/.dockerignore`

**Interfaces:**
- Produces: `npm run build` deja `dist/templates/emails/reminder.ejs` y `reminder.txt.ejs`; la imagen del backend ya
  no copia `/app/templates` y fija `UPLOADS_DIR=/app/uploads`; el healthcheck de la imagen del frontend usa
  `127.0.0.1`.

- [ ] **Step 1: Ver el fallo de hoy**

```bash
j18 npm run build > /dev/null 2>&1; ls backend/dist/templates 2>&1 | head -1
```

Expected: `ls: cannot access 'backend/dist/templates': No such file or directory`.

- [ ] **Step 2: Los cambios**

```diff
diff --git a/backend/package.json b/backend/package.json
index a60f198..29a859b 100644
--- a/backend/package.json
+++ b/backend/package.json
@@ -6,6 +6,7 @@
     "start": "ts-node src/index.ts",
     "dev": "nodemon src/index.ts",
     "build": "tsc",
+    "postbuild": "node -e \"require('fs').cpSync('src/templates', 'dist/templates', { recursive: true })\"",
     "test": "jest",
     "lint": "eslint . --ext .ts",
     "lint:fix": "eslint . --ext .ts --fix",
```

```diff
diff --git a/backend/Dockerfile b/backend/Dockerfile
index a47806a..70172b3 100644
--- a/backend/Dockerfile
+++ b/backend/Dockerfile
@@ -17,8 +17,10 @@ ENV NODE_ENV=production
 COPY --from=builder /app/dist ./dist
 COPY --from=builder /app/node_modules ./node_modules
 COPY --from=builder /app/package.json ./
-COPY --from=builder /app/templates ./templates
 
+# Raíz de los ficheros subidos (K-10): compose monta aquí el volumen uploads_data. Las plantillas
+# de correo van en dist/templates (las copia el postbuild, K-09).
+ENV UPLOADS_DIR=/app/uploads
 RUN mkdir -p uploads/profile-images uploads/note-images uploads/group-note-images
 
 EXPOSE 3001
```

```diff
diff --git a/frontend/Dockerfile b/frontend/Dockerfile
index e53a8d4..da7b065 100644
--- a/frontend/Dockerfile
+++ b/frontend/Dockerfile
@@ -21,6 +21,6 @@ COPY nginx.conf /etc/nginx/conf.d/default.conf
 EXPOSE 80
 
 HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
-  CMD wget -qO- http://localhost:80/ 2>/dev/null || exit 1
+  CMD wget -qO- http://127.0.0.1:80/ 2>/dev/null || exit 1
 
 CMD ["nginx", "-g", "daemon off;"]
```

`backend/.dockerignore`:

```text
node_modules
.env*
coverage
dist
uploads
logs
```

`frontend/.dockerignore`:

```text
node_modules
.env*
coverage
build
dist
```

- [ ] **Step 3: Comprobar**

```bash
j18 npm run build 2>&1 | tail -2; ls backend/dist/templates/emails
j18 npx jest 2>&1 | grep -E '^(Tests|Test Suites):'
backend/node_modules/.bin/prettier --check backend/package.json
```

Expected: el `postbuild` se ejecuta y lista `reminder.ejs reminder.txt.ejs`; 27 suites y 265 tests. `backend/dist`
está en `.gitignore` (línea 17).

- [ ] **Step 4: Commit**

```bash
git add backend/package.json backend/Dockerfile frontend/Dockerfile backend/.dockerignore frontend/.dockerignore
git commit -m "fix(docker): plantillas en dist, UPLOADS_DIR en la imagen y healthcheck por 127.0.0.1

El build copia src/templates a dist/templates y el Dockerfile deja de copiar
/app/templates, que no existía (K-09). nginx solo escucha en IPv4 (K-53).
.dockerignore en backend y frontend.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 8: Compose endurecido y ficheros de ejemplo (K-19, K-20, K-46, K-52, K-88, K-90)

**Files:**
- Modify: `docker-compose.yml`, `.env.docker.example` (reescrito), `backend/.env.example` (reescrito)
- Create: `backend/src/__tests__/config.envExamples.test.ts`

**Interfaces:**
- Consumes: `ENV_KEYS` (tarea 2).
- Produces: compose con `name: olympus-scribe`, Postgres sin `ports`, `${DB_PASSWORD:?falta DB_PASSWORD}` y
  `${JWT_SECRET:?falta JWT_SECRET}`, `TZ` y `PGTZ`, `DB_SSL: 'false'`, `API_URL`, `APP_URL_2` y `UPLOADS_DIR`, y
  puertos en `127.0.0.1` (backend 3001, frontend 8080). `.env.docker.example` con las 16 variables que compose usa;
  `backend/.env.example` con las 22 que el backend valida o lee.

- [ ] **Step 1: Escribir el test**

```ts
/**
 * Los ficheros de ejemplo tienen todas las variables que se usan y ninguna más (K-52, K-88).
 */
import fs from 'fs';
import path from 'path';
import { ENV_KEYS } from '../config/env';

const ROOT = path.join(__dirname, '..', '..', '..');
const SRC = path.join(__dirname, '..');

/** Claves de un fichero de ejemplo: las líneas `CLAVE=valor`, en orden alfabético. */
function exampleKeys(file: string): string[] {
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .map(line => /^([A-Z][A-Z0-9_]*)=/.exec(line)?.[1])
    .filter((key): key is string => key !== undefined)
    .sort();
}

/** Ficheros .ts del código del backend, sin los tests. */
function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

const sortedUnique = (keys: string[]) => [...new Set(keys)].sort();

describe('env examples', () => {
  it('backend/.env.example lists exactly the variables the backend reads', () => {
    const read = sourceFiles(SRC).flatMap(file =>
      [...fs.readFileSync(file, 'utf8').matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)].map(m => m[1])
    );
    expect(exampleKeys(path.join(ROOT, 'backend', '.env.example'))).toEqual(
      sortedUnique([...ENV_KEYS, ...read])
    );
  });

  it('.env.docker.example lists exactly the variables docker-compose.yml takes', () => {
    const compose = fs.readFileSync(path.join(ROOT, 'docker-compose.yml'), 'utf8');
    const used = [...compose.matchAll(/\$\{([A-Z][A-Z0-9_]*)/g)].map(m => m[1]);
    expect(exampleKeys(path.join(ROOT, '.env.docker.example'))).toEqual(sortedUnique(used));
  });
});
```

- [ ] **Step 2: Ver que falla**

```bash
j18 npx jest src/__tests__/config.envExamples.test.ts 2>&1 | grep -E '✕|^Tests:'
```

Expected: `Tests: 2 failed, 2 total`. A `backend/.env.example` le faltan `DB_SSL`, `DB_SSL_CA` y `UPLOADS_DIR` y le
sobran `DEBUG`, `MAX_FILE_SIZE`, `REACT_APP_API_URL` y `UPLOAD_DIR`; a `.env.docker.example` (cuatro claves) le faltan
las 8 que el compose de hoy ya usa: `ALLOWED_ORIGINS`, `APP_URL`, `BACKEND_PORT`, `EMAIL_APP_PASSWORD`, `EMAIL_USER`,
`FRONTEND_PORT`, `JWT_SECRET` y `REACT_APP_API_URL`.

- [ ] **Step 3: Los ficheros**

```diff
diff --git a/docker-compose.yml b/docker-compose.yml
index 6d071c1..3568ae9 100644
--- a/docker-compose.yml
+++ b/docker-compose.yml
@@ -1,3 +1,7 @@
+# Nombre fijo del proyecto: el que la VM tiene hoy por su directorio, para que los volúmenes
+# sean los mismos aunque cambie el directorio (spec A 3.1).
+name: olympus-scribe
+
 services:
   postgres:
     image: postgres:16-alpine
@@ -5,10 +9,11 @@ services:
     restart: unless-stopped
     environment:
       POSTGRES_USER: ${DB_USER:-olympus}
-      POSTGRES_PASSWORD: ${DB_PASSWORD:-olympus_dev_password}
+      POSTGRES_PASSWORD: ${DB_PASSWORD:?falta DB_PASSWORD}
       POSTGRES_DB: ${DB_NAME:-olympus_scribe}
-    ports:
-      - '${DB_PORT:-5432}:5432'
+      TZ: ${TZ:-Europe/Madrid}
+      PGTZ: ${TZ:-Europe/Madrid}
+    # Sin ports: solo la red interna de compose llega a Postgres (K-19)
     volumes:
       - postgres_data:/var/lib/postgresql/data
       # Fuente única del esquema: el mismo database.sql que se usa en setup manual
@@ -34,18 +39,27 @@ services:
     environment:
       NODE_ENV: production
       PORT: 3001
+      TZ: ${TZ:-Europe/Madrid}
       DB_HOST: postgres
       DB_PORT: 5432
       DB_USER: ${DB_USER:-olympus}
-      DB_PASSWORD: ${DB_PASSWORD:-olympus_dev_password}
+      DB_PASSWORD: ${DB_PASSWORD:?falta DB_PASSWORD}
       DB_NAME: ${DB_NAME:-olympus_scribe}
-      JWT_SECRET: ${JWT_SECRET}
+      # Postgres de compose sin TLS: solo se habla por la red interna (K-11)
+      DB_SSL: 'false'
+      JWT_SECRET: ${JWT_SECRET:?falta JWT_SECRET}
+      # Obligatoria en producción: sin ella el backend no arranca (K-20)
+      API_URL: ${API_URL:-}
+      APP_URL_2: ${APP_URL_2:-}
       ALLOWED_ORIGINS: ${ALLOWED_ORIGINS:-http://localhost}
       APP_URL: ${APP_URL:-http://localhost}
       EMAIL_USER: ${EMAIL_USER:-}
       EMAIL_APP_PASSWORD: ${EMAIL_APP_PASSWORD:-}
+      # La raíz de los ficheros subidos es el volumen (K-10)
+      UPLOADS_DIR: /app/uploads
     ports:
-      - '${BACKEND_PORT:-3001}:3001'
+      # Solo en 127.0.0.1 por defecto: desde fuera se llega por Caddy (K-46)
+      - '${BACKEND_BIND:-127.0.0.1}:${BACKEND_PORT:-3001}:3001'
     volumes:
       - uploads_data:/app/uploads
     networks:
@@ -69,11 +83,13 @@ services:
       backend:
         condition: service_healthy
     ports:
-      - '${FRONTEND_PORT:-80}:80'
+      # 127.0.0.1:8080 por defecto, donde Caddy lo busca en la VM (K-90)
+      - '${FRONTEND_BIND:-127.0.0.1}:${FRONTEND_PORT:-8080}:80'
     networks:
       - app
     healthcheck:
-      test: ['CMD-SHELL', 'wget -qO- http://localhost:80/ 2>/dev/null || exit 1']
+      # 127.0.0.1 y no localhost: nginx solo escucha en IPv4 (K-53)
+      test: ['CMD-SHELL', 'wget -qO- http://127.0.0.1:80/ 2>/dev/null || exit 1']
       interval: 30s
       timeout: 5s
       retries: 3
```

`.env.docker.example`:

```text
# Variables de docker compose (spec A 3.5, K-52). Copia este fichero a .env en la raíz del repo
# (junto a docker-compose.yml) y pon valores propios. El .env real no se versiona.
# Las que llevan valor aquí tienen ese valor por defecto en compose; DB_PASSWORD y JWT_SECRET
# no tienen ninguno: sin ellas compose no arranca.

# Base de datos: usuario, contraseña y nombre de la base de Postgres (y del backend).
DB_USER=olympus
DB_PASSWORD=
DB_NAME=olympus_scribe

# Firma de los tokens de sesión, 32 caracteres como mínimo. Genérala con:
# node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
JWT_SECRET=

# URL pública de la API, absoluta y con /api (https://dominio/api). Con ella se construyen las
# URLs de las imágenes de perfil y de grupo; en producción el backend no arranca sin ella.
API_URL=
# Base de las URLs de las imágenes de notas de grupo, si no es la de API_URL sin /api. Vacía:
# la de API_URL.
APP_URL_2=

# Orígenes que CORS deja llamar a la API, separados por comas.
ALLOWED_ORIGINS=http://localhost
# URL pública del frontend: enlaces de los correos (recuperar contraseña, recordatorios).
APP_URL=http://localhost

# Cuenta de Gmail que envía los correos, con una contraseña de aplicación de Google.
EMAIL_USER=
EMAIL_APP_PASSWORD=

# URL de la API que el frontend lleva compilada (se fija al construir la imagen).
REACT_APP_API_URL=http://localhost:3001/api

# Dónde se publican el backend y el frontend en el host. Por defecto solo en 127.0.0.1 (desde
# fuera se llega por el proxy, Caddy en la VM); el frontend en el 8080.
BACKEND_BIND=127.0.0.1
BACKEND_PORT=3001
FRONTEND_BIND=127.0.0.1
FRONTEND_PORT=8080

# Zona horaria de Postgres y del backend: las horas de los recordatorios dependen de ella.
TZ=Europe/Madrid
```

`backend/.env.example`:

```text
# Variables del backend en desarrollo (spec A 3.5, K-88). Copia este fichero a backend/.env; el
# .env real no se versiona. El backend las valida al arrancar y no arranca si alguna no vale.
# Con docker compose no hace falta: las pone compose desde el .env de la raíz.

# Entorno: development, production o test. En un despliegue, siempre production (sin ella se
# desactivan los límites de peticiones, las cookies Secure, HSTS y trust proxy).
NODE_ENV=development
# Puerto HTTP del backend.
PORT=3001
# Nivel de log: debug, info, warn o error.
LOG_LEVEL=info

# Postgres. Ninguna puede ir vacía.
DB_HOST=localhost
DB_PORT=5432
DB_USER=olympus
DB_PASSWORD=cambia_esta_password
DB_NAME=olympus_scribe
# TLS hacia Postgres: false (por defecto) o true. Con true se verifica el certificado del
# servidor; DB_SSL_CA es la ruta de la CA que lo firma, si no es una CA pública.
DB_SSL=false
DB_SSL_CA=
# Pool de conexiones: máximo de conexiones (1 a 100), milisegundos de inactividad antes de
# cerrar una conexión y milisegundos de espera al conectar.
PG_POOL_MAX=10
PG_IDLE_TIMEOUT=30000
PG_CONN_TIMEOUT=2000

# Firma de los tokens de sesión, 32 caracteres como mínimo. Genérala con:
# node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
JWT_SECRET=cambia_este_secreto_de_al_menos_32_caracteres

# URL absoluta de la API (con /api): base de las URLs de las imágenes de perfil y de grupo.
# Obligatoria con NODE_ENV=production.
API_URL=http://localhost:3001/api
# Base de las URLs de las imágenes de notas de grupo, si no es la de API_URL sin /api.
APP_URL_2=
# Raíz de los ficheros subidos. Vacía: uploads bajo el directorio desde el que arranca el
# backend (backend/uploads con npm run dev).
UPLOADS_DIR=

# CORS: orígenes permitidos, separados por comas. Si falta, FRONTEND_URL.
ALLOWED_ORIGINS=http://localhost:3000
FRONTEND_URL=http://localhost:3000
# URL del frontend: enlaces de los correos (recuperar contraseña, recordatorios).
APP_URL=http://localhost:3000

# Cuenta de Gmail que envía los correos, con una contraseña de aplicación de Google
# (https://myaccount.google.com/apppasswords).
EMAIL_USER=
EMAIL_APP_PASSWORD=
```

- [ ] **Step 4: Ver que pasa, y comprobar compose**

```bash
j18 npx jest src/__tests__/config.envExamples.test.ts 2>&1 | grep -E '^Tests:'
j18 npm run test:ci 2>&1 | grep -E '^(Tests|Test Suites):'
j18 npx tsc --noEmit; echo tsc=$?
backend/node_modules/.bin/prettier --check docker-compose.yml backend/src
docker compose config --quiet 2>&1 | head -1
DB_PASSWORD=x JWT_SECRET=y docker compose config --format json | jq -r '.name, .services.postgres.ports, .services.backend.ports[0].host_ip'
```

Expected: `Tests: 2 passed, 2 total`; `test:ci` con 28 suites y 267 tests; `tsc=0`; Prettier sin avisos; sin `.env`,
`docker compose config` falla con `required variable DB_PASSWORD is missing a value: falta DB_PASSWORD`; con las dos
variables, `olympus-scribe`, `null` y `127.0.0.1`.

- [ ] **Step 5: Commit**

```bash
git add docker-compose.yml .env.docker.example backend/.env.example backend/src/__tests__/config.envExamples.test.ts
git commit -m "fix(compose): sin secretos de reserva, Postgres sin publicar y puertos en 127.0.0.1

Nombre de proyecto fijo, TZ y PGTZ, DB_SSL, API_URL, APP_URL_2 y UPLOADS_DIR
para el backend; los ficheros de ejemplo con todas las variables que se usan y
ninguna más, comprobado por un test (K-19, K-20, K-46, K-52, K-88, K-90).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 9: Aceptación del incremento 3 y entrada en `lavado` (coordinador)

**Files:** ninguno del repo. La evidencia va a
`~/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul/05-impl-a/inc3/<commit>/`, una carpeta nueva por
candidato (la repetición tras un merge va a la de su commit). Antes, el coordinador guarda en `05-impl-a/a2/` los
ficheros de los Anexos B, C y D (`gate-run.sh`, `stack-check.sh`, `pixel.png`, `env-prueba`, `env-prueba-5`). Las
órdenes de las tareas 9, 16 y 21 son de bash o zsh y van desde la raíz de la copia principal del repo (la que
contiene `.claude/worktrees/`), en la misma shell de un paso al siguiente (o con `E`, `C`, `V` y `gate_compare`
definidas otra vez).

- [ ] **Step 1: Gate en vigor sobre un `git archive` de la rama, dentro de `node:18`**

Con `lavado-gate/gate-script.sh` tal cual, el valor por defecto de `gate-run.sh` (el Postgres que levanta no se usa:
aún no hay `test:pg`):

```bash
E=~/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul
C=$(git rev-parse lavado-a/03-arranque)
V=$E/05-impl-a/inc3/$(git rev-parse --short=12 $C)
bash $E/05-impl-a/a2/gate-run.sh $C $V/gate; echo "gate-run=$?"
docker ps -a --filter name=gate-a2 --format '{{.Names}}'; docker network ls --filter name=gate-a2 --format '{{.Name}}'
```

Expected: 11 líneas `##### exit[...]`, con los mismos códigos que la última línea aceptada (Hechos); `gate-run=0`; y
los dos listados de Docker vacíos. `gate-run.sh` extrae el commit en un directorio temporal nuevo que borra al
salir, se niega a escribir en `$V/gate` si ya tiene ficheros (sale con 2 sin tocar nada) y, al salir, también por
un error o una interrupción, para su Postgres y borra su red.

- [ ] **Step 2: Comparar con la última ejecución aceptada de `lavado`**

La función `gate_compare` sirve también para las tareas 16 y 21: toma la última línea de `accepted.tsv`, pasa
`--must-pass` por cada paso que salió con 0 en ella y devuelve el código de `compare-gate.py` (0 aceptable, 1
rechazado, 2 entrada mala): la salida va al fichero y después a la pantalla, sin una tubería que tape el código.

```bash
gate_compare() {  # gate_compare <node18-run.txt del candidato> <compare.md>
  local base mp=() st rc
  base=$E/$(tail -n 1 $E/lavado-gate/accepted.tsv | cut -f3)
  while IFS= read -r st; do mp+=(--must-pass "$st"); done < <(sed -n 's/^##### exit\[\(.*\)\]=0$/\1/p' "$base")
  echo "línea base: $base"
  python3 -I $E/05-impl-a/tools/compare-gate.py "$base" "$1" "${mp[@]}" > "$2"; rc=$?
  cat "$2"
  return $rc
}
gate_compare $V/gate/node18-run.txt $V/gate/compare.md; echo "gate_compare=$?"
```

Expected, con la línea base de hoy (`lavado-gate/rerun-ac7c95f/node18-run.txt`; simulación sobre el prototipo), y
`gate_compare=0` al final:

```text
línea base: <evidencia>/lavado-gate/rerun-ac7c95f/node18-run.txt
| Step | Baseline exit | Candidate exit | Verdict | Notes |
|---|---|---|---|---|
| backend: npm ci | 0 | 0 | ok |  |
| backend: npm run test:ci | 0 | 0 | ok | tests 220 -> 267/267; suites 28, named tests 267 |
| backend: npm run lint | 2 | 2 | ok | same failure as baseline, nothing new in its output |
| backend: npm run typecheck | 0 | 0 | ok |  |
| backend: npm run build | 0 | 0 | ok |  |
| frontend: npm ci | 0 | 0 | ok |  |
| frontend: npm run test:ci | 0 | 0 | ok | tests 100 -> 100/100; suites 15, named tests 0 |
| frontend: npm run typecheck | 2 | 2 | ok | same failure as baseline, nothing new in its output |
| frontend: interim typecheck | 2 | 2 | ok | same failure as baseline, nothing new in its output |
| frontend: npm run build | 1 | 1 | ok | same failure as baseline, nothing new in its output |
| frontend: npm run format:check | 0 | 0 | ok |  |

VERDICT: acceptable (no new failure)
```

`test:ci` del backend pasa de 220 a 267 tests (28 suites). Los pasos que fallan son los de la línea base, sin nada nuevo
en su salida: `interim typecheck` sigue con sus 523 líneas `error TS`, porque A2 no toca `frontend/src`. Si antes ha
entrado un incremento de B, la base es su ejecución y los recuentos parten de los suyos.

- [ ] **Step 3: Pila desde un `git archive`** (Anexos C, D y E; unos 4 minutos)

```bash
T=$(mktemp -d "$SCRATCH/stack3.XXXXXX")
git archive --format=tar $C | tar -x -C $T && cp $E/05-impl-a/a2/env-prueba $T/.env
mkdir -p $V/stack
docker ps -a --filter name=olympus_scribe --format '{{.Names}}'
bash $E/05-impl-a/a2/stack-check.sh $T 3 $E/05-impl-a/a2/pixel.png > $V/stack/stack-check.txt 2>&1; echo "stack=$?"
cat $V/stack/stack-check.txt
docker ps -a --filter name=olympus_scribe --format '{{.Names}}'; docker volume ls -q --filter name=olympus-a2_
```

Expected: el primer `docker ps` vacío (compose fija los nombres de contenedor); `stack=0`; 22 líneas `ok` terminadas
en `STACK OK` (Anexo E); el segundo `docker ps` vacío; y los volúmenes `olympus-a2_postgres_data` y
`olympus-a2_uploads_data`. `stack-check.sh` sale con 1 si falla algo y, al salir, pase lo que pase, quita Mailpit y
su contenedor de arranque, quita la pausa de Postgres y para la pila con `down` sin `-v`: el incremento 4 adopta
esos volúmenes (tarea 16). La base colgada se prueba con `docker compose pause postgres`: `/api/health` responde 503
en unos 2 s y un arranque nuevo (`compose run`) sale con 1 en unos 40 s; un `124` sería el `timeout` de 150 s.

- [ ] **Step 4: Revisión de Codex** (sesión nueva, solo lectura): cumplimiento de este plan y de la spec 3.1, 3.5 y
  3.6 en el diff `lavado..lavado-a/03-arranque`, con la evidencia de `inc3/`. Los hallazgos vuelven al responsable
  (Claude).

- [ ] **Step 5: OK de Nix, entrada en `lavado` y línea en `accepted.tsv`**

Solo con el gate aceptado y la pila entera; si falta cualquiera de las dos cosas, o el fast-forward no es posible,
no hay merge ni línea:

```bash
if grep -qx 'VERDICT: acceptable (no new failure)' $V/gate/compare.md && grep -qx 'STACK OK' $V/stack/stack-check.txt \
  && git -C .claude/worktrees/lavado merge --ff-only lavado-a/03-arranque; then
  printf '%s\t%s\t%s\t%s\t%s\n' "$C" A2.inc3 "${V#$E/}/gate/node18-run.txt" "${V#$E/}/gate/gate-script.sh" \
    "$(date -Iseconds)" >> $E/lavado-gate/accepted.tsv
  git -C .claude/worktrees/lavado log --oneline -1; tail -n 1 $E/lavado-gate/accepted.tsv
else
  echo "NO ACEPTADO: ni merge ni línea en accepted.tsv"
fi
```

Expected: el último commit de `lavado` es `$C` y la línea nueva de `accepted.tsv` lo nombra, con las rutas de
`$V`. Si el fast-forward no es posible porque otro incremento (de B) entró antes, sale `NO ACEPTADO` sin tocar nada:
el implementador hace `git merge lavado` en `lavado-a/03-arranque` (sin rebase), vuelve a pasar `test:ci`, y se
repiten los pasos 1 a 3 sobre el commit del merge (con su propia carpeta `$V`), contra la nueva última línea.

---

## Incremento 4: migraciones (`lavado-a/04-migraciones`)

### Task 10: Rama y Postgres de desarrollo

**Files:** ninguno del repo.

**Interfaces:**
- Produces: la rama `lavado-a/04-migraciones` y la función `pg18`, que corre una orden con `j18` contra un
  `postgres:16-alpine` nuevo (`a2-dev-pg`, usuario, contraseña y base `test`, en la red `a2-dev-net`) y lo quita al
  salir, también si la orden falla o se interrumpe: no queda ningún Postgres de desarrollo de una tarea a otra.

- [ ] **Step 1: Rama y `pg18`** (con `SCRATCH` y `j18` de la tarea 1 definidos en la shell)

```bash
cd .claude/worktrees/lavado-a
git switch -c lavado-a/04-migraciones lavado
pg18() {  # pg18 <orden...>: j18 contra un Postgres nuevo, que se quita al salir pase lo que pase
  (
    trap 'docker stop a2-dev-pg > /dev/null 2>&1; docker network rm a2-dev-net > /dev/null 2>&1' EXIT
    trap 'exit 130' INT TERM
    docker network create a2-dev-net > /dev/null || exit 1
    docker run -d --rm --name a2-dev-pg --network a2-dev-net \
      -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=test postgres:16-alpine > /dev/null || exit 1
    for _ in $(seq 1 30); do docker exec a2-dev-pg pg_isready -h 127.0.0.1 -U test -d test > /dev/null 2>&1 && break; sleep 1; done
    J18_NET=a2-dev-net DB_HOST=a2-dev-pg j18 "$@"
  )
}
pg18 sh -c 'echo "DB_HOST=$DB_HOST"'; echo "pg18=$?"
docker ps -a --filter name=a2-dev --format '{{.Names}}'; docker network ls --filter name=a2-dev --format '{{.Name}}'
```

Expected: `DB_HOST=a2-dev-pg`, `pg18=0` y los dos listados vacíos. `pg18` devuelve el código de la orden; el
`pg_isready` va por TCP porque el servidor temporal de `initdb` solo escucha en el socket. Cada llamada arranca su
Postgres (unos segundos) y cada test crea su propia base, así que nada depende de una llamada anterior.

### Task 11: `database.sql` pasa a ser 000 y el análisis de sentencias

**Files:**
- Move: `database.sql` a `backend/migrations/000_baseline.sql`
- Create: `backend/src/migrator/sqlStatements.ts`, `backend/src/__tests__/migrator.sqlStatements.test.ts`

**Interfaces:**
- Produces: `findTransactionControl(sql): string[]` (primera línea de cada sentencia de primer nivel que controla la
  transacción; las dos primeras palabras salen de los tokens, así que un comentario separa como un espacio),
  `splitStatements`, `stripLeadingComments`, `normalizeSql` (sin comentarios ni espacios de más fuera de cadenas;
  la usa el manifiesto en la tarea 12) y `tokenize`, la lectura léxica que usan las dos, con el comentario `--`
  terminado en LF o CR como en PostgreSQL y la cadena continuada en otra línea leída como una sola, con las reglas de
  su primera parte.

- [ ] **Step 1: Mover el fichero, sin cambiar nada (commit propio)**

```bash
git mv database.sql backend/migrations/000_baseline.sql
git commit -m "refactor(db): database.sql pasa a ser la migración 000_baseline.sql"
git show --stat --summary HEAD | tail -1
```

Expected: ` rename database.sql => backend/migrations/000_baseline.sql (100%)`. Hasta la tarea 15, compose sigue
montando `./database.sql`, que ya no existe; la rama no se acepta antes.

- [ ] **Step 2: Escribir el test**

```ts
import fs from 'fs';
import path from 'path';
import {
  findTransactionControl,
  normalizeSql,
  splitStatements,
  stripLeadingComments,
} from '../migrator/sqlStatements';

const migration = (file: string) =>
  fs.readFileSync(path.join(__dirname, '..', '..', 'migrations', file), 'utf8');

describe('splitStatements', () => {
  it('splits only at top-level semicolons', () => {
    const sql = [
      "INSERT INTO t VALUES ('a;b', E'c\\';d');",
      '-- comentario; con punto y coma',
      'SELECT "x;y" FROM t; /* otro; */ SELECT 1;',
      'CREATE FUNCTION f() RETURNS void AS $body$ BEGIN PERFORM 1; END; $body$ LANGUAGE plpgsql;',
      'DO $$ BEGIN RAISE NOTICE $q$;$q$; END $$;',
    ].join('\n');
    const statements = splitStatements(sql);
    expect(statements.map(s => stripLeadingComments(s).split(/\s+/)[0])).toEqual([
      'INSERT',
      'SELECT',
      'SELECT',
      'CREATE',
      'DO',
    ]);
  });

  it('does not take $1 or a$b$c for dollar quotes', () => {
    expect(splitStatements('SELECT $1; SELECT a$b$c FROM t;')).toHaveLength(2);
  });
});

describe('findTransactionControl rejects', () => {
  it.each([
    ['BEGIN', 'BEGIN;'],
    ['BEGIN TRANSACTION in lower case', 'begin transaction;'],
    ['START TRANSACTION', 'START TRANSACTION ISOLATION LEVEL SERIALIZABLE;'],
    ['COMMIT', 'COMMIT;'],
    ['COMMIT WORK', 'COMMIT WORK;'],
    ['END', 'END;'],
    ['ROLLBACK', 'ROLLBACK;'],
    ['ABORT', 'ABORT;'],
    ['SAVEPOINT', 'SAVEPOINT s1;'],
    ['RELEASE SAVEPOINT', 'RELEASE SAVEPOINT s1;'],
    ['PREPARE TRANSACTION', "PREPARE TRANSACTION 'x';"],
    ['COMMIT on the line of another statement', 'CREATE TABLE t (id int); COMMIT;'],
    ['COMMIT after a line comment', '-- cierra la transacción\nCOMMIT;'],
    ['COMMIT after a block comment, without semicolon', '/* cierra */ COMMIT'],
    ['COMMIT followed by a block comment', 'COMMIT/*x*/;'],
    ['COMMIT followed by a line comment', 'COMMIT--x\n;'],
    ['PREPARE and TRANSACTION separated by a comment', "PREPARE/*x*/TRANSACTION 'x';"],
    ['COMMIT after a line comment that ends in CR', 'SELECT 1; -- fin\rCOMMIT;'],
    [
      'COMMIT after an E string continued on the next line',
      "CREATE TABLE t (id int);\nSELECT E'hello'\n'\\'world'; COMMIT;",
    ],
    [
      'COMMIT after an E string continued after a line comment',
      "SELECT E'hello' -- sigue\n'\\'world'; COMMIT;",
    ],
    [
      'COMMIT after a standard string continued, where \\ is a plain character',
      "SELECT 'a'\n'\\'; COMMIT;",
    ],
    [
      'COMMIT after an E string that a block comment does not continue',
      "SELECT E'a' /* sigue */\n'\\'; COMMIT; --'",
    ],
    [
      'COMMIT after an E string that spaces without a newline do not continue',
      "SELECT E'a' '\\'; COMMIT; --'",
    ],
  ])('%s', (_label, sql) => {
    expect(findTransactionControl(sql)).toHaveLength(1);
  });

  it('returns the first line of each statement it rejects', () => {
    expect(findTransactionControl('SELECT 1;\nCOMMIT WORK;\nROLLBACK\n  -- fin\n;')).toEqual([
      'COMMIT WORK',
      'ROLLBACK',
    ]);
  });
});

describe('findTransactionControl accepts', () => {
  it.each([
    ['COMMIT inside a comment', '-- COMMIT;\n/* ROLLBACK; */\nSELECT 1;'],
    ['COMMIT inside a string', "INSERT INTO log VALUES ('COMMIT;');"],
    ['a quoted identifier', 'CREATE TABLE "commit" (id int);'],
    [
      'a function with BEGIN and END in its body',
      'CREATE FUNCTION f() RETURNS void AS $$ BEGIN DELETE FROM t; END; $$ LANGUAGE plpgsql;',
    ],
    ['a DO block', 'DO $do$ BEGIN IF true THEN PERFORM 1; END IF; END $do$;'],
    ['PREPARE of a query', 'PREPARE q AS SELECT 1;'],
    ['COMMIT inside a continued E string', "SELECT E'a'\n'\\'; COMMIT; --';"],
  ])('%s', (_name, sql) => {
    expect(findTransactionControl(sql)).toEqual([]);
  });

  it('000_baseline.sql and 001_add_token_tables.sql', () => {
    expect(findTransactionControl(migration('000_baseline.sql'))).toEqual([]);
    expect(findTransactionControl(migration('001_add_token_tables.sql'))).toEqual([]);
  });

  it('finds the BEGIN and COMMIT of 002 and 003, which are never run', () => {
    expect(findTransactionControl(migration('002_note_groups_fk_index.sql'))).toEqual([
      'BEGIN',
      'COMMIT',
    ]);
    expect(findTransactionControl(migration('003_db_constraints.sql'))).toEqual([
      'BEGIN',
      'COMMIT',
    ]);
  });
});

describe('normalizeSql', () => {
  it('drops comments and extra spaces but keeps strings', () => {
    expect(normalizeSql("BEGIN\n    -- borra\n    DELETE FROM t  WHERE a = 'x  y';\nEND;")).toBe(
      "BEGIN DELETE FROM t WHERE a = 'x  y'; END;"
    );
  });

  it('keeps -- and /* inside strings, quoted identifiers and dollar quotes of a function body', () => {
    const body = [
      '',
      'BEGIN',
      '  -- comentario de verdad',
      "  RAISE NOTICE 'a -- b /* c */';",
      '  PERFORM "col--x/*y*/"; /* otro comentario */',
      '  EXECUTE $q$SELECT 1 -- dentro $q$;',
      'END;',
      '',
    ].join('\n');
    expect(normalizeSql(body)).toBe(
      'BEGIN RAISE NOTICE \'a -- b /* c */\'; PERFORM "col--x/*y*/"; EXECUTE $q$SELECT 1 -- dentro $q$; END;'
    );
  });

  it('ends a line comment at CR, as PostgreSQL does, so what follows it counts', () => {
    const body = (n: number) => `BEGIN\n  -- nota\r  RETURN ${n};\nEND;`;
    expect(normalizeSql(body(1))).toBe('BEGIN RETURN 1; END;');
    expect(normalizeSql(body(1))).not.toBe(normalizeSql(body(2)));
  });

  it('keeps a continued E string whole, comments in it included', () => {
    const body = (word: string) => `BEGIN RETURN E'a'\n'\\'--${word}\nz'; END;`;
    expect(normalizeSql(body('one'))).toBe(body('one'));
    expect(normalizeSql(body('one'))).not.toBe(normalizeSql(body('two')));
  });
});
```

- [ ] **Step 3: Ver que falla**

```bash
j18 npx jest src/__tests__/migrator.sqlStatements.test.ts 2>&1 | grep -E 'TS2307' | head -1
```

Expected: `error TS2307: Cannot find module '../migrator/sqlStatements' or its corresponding type declarations.`

- [ ] **Step 4: Escribir `backend/src/migrator/sqlStatements.ts`**

```ts
/**
 * Lectura léxica mínima de SQL de PostgreSQL, suficiente para partir un fichero en sentencias
 * de primer nivel (spec A 3.1): comentarios `--` (hasta LF o CR, como en PostgreSQL) y `/* *\/`
 * (anidables), cadenas '...' y E'...' (también las continuadas en otra línea, que son una sola),
 * identificadores "..." y cuerpos entre `$$` o `$etiqueta$`.
 * El análisis de transacciones y la forma normal del manifiesto usan esta misma lectura.
 */
type TokenKind = 'comment' | 'quoted' | 'semicolon' | 'space' | 'word';

interface Token {
  kind: TokenKind;
  text: string;
}

const IDENT_CHAR = /[A-Za-z0-9_$\u0080-\uffff]/;
const DOLLAR_TAG = /^\$([A-Za-z_\u0080-\uffff][A-Za-z0-9_\u0080-\uffff]*)?\$/;

function endOfBlockComment(sql: string, from: number): number {
  let depth = 1;
  let i = from + 2;
  while (i < sql.length && depth > 0) {
    if (sql.startsWith('/*', i)) {
      depth++;
      i += 2;
    } else if (sql.startsWith('*/', i)) {
      depth--;
      i += 2;
    } else {
      i++;
    }
  }
  return i;
}

/**
 * Dónde sigue una cadena '...' cuya comilla de cierre está justo antes de `from`, o -1 si no
 * sigue. Como en PostgreSQL (`quotecontinue` de scan.l): sigue si hasta la comilla siguiente
 * solo hay espacios, tabuladores, saltos de página y comentarios `--`, con al menos un LF o CR.
 * Un comentario `/* *\/` o un hueco sin salto de línea la terminan (en PostgreSQL 16, \v no es
 * espacio).
 */
function continuation(sql: string, from: number): number {
  let i = from;
  let newline = false;
  while (i < sql.length) {
    const c = sql[i];
    if (c === '\n' || c === '\r') {
      newline = true;
      i++;
    } else if (c === ' ' || c === '\t' || c === '\f') {
      i++;
    } else if (c === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n' && sql[i] !== '\r') i++;
    } else {
      return newline && c === "'" ? i + 1 : -1;
    }
  }
  return -1;
}

function endOfQuoted(sql: string, from: number, quote: string, backslash: boolean): number {
  let i = from + 1;
  while (i < sql.length) {
    if (backslash && sql[i] === '\\') i += 2;
    else if (sql[i] === quote && sql[i + 1] === quote) i += 2;
    else if (sql[i] === quote) {
      // La parte con que sigue una cadena continuada se lee con sus mismas reglas: tras E'...',
      // \' sigue siendo un escape (PostgreSQL vuelve al estado de la cadena que continúa).
      const next = quote === "'" ? continuation(sql, i + 1) : -1;
      if (next === -1) return i + 1;
      i = next;
    } else i++;
  }
  return i;
}

export function tokenize(sql: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < sql.length) {
    const c = sql[i];
    const prev = sql[i - 1];
    let end: number;
    let kind: TokenKind;
    if (c === '-' && sql[i + 1] === '-') {
      // Como en PostgreSQL: el comentario acaba en el primer LF o CR, que ya es espacio.
      end = i + 2;
      while (end < sql.length && sql[end] !== '\n' && sql[end] !== '\r') end++;
      kind = 'comment';
    } else if (c === '/' && sql[i + 1] === '*') {
      end = endOfBlockComment(sql, i);
      kind = 'comment';
    } else if (c === "'") {
      // E'...' admite \' como escape; en las demás cadenas solo '' escapa la comilla. Una cadena
      // continuada en otra línea es un solo token, con las reglas de su primera parte.
      const escape = (prev === 'E' || prev === 'e') && !IDENT_CHAR.test(sql[i - 2] ?? '');
      end = endOfQuoted(sql, i, "'", escape);
      kind = 'quoted';
    } else if (c === '"') {
      end = endOfQuoted(sql, i, '"', false);
      kind = 'quoted';
    } else if (c === '$' && !IDENT_CHAR.test(prev ?? '') && DOLLAR_TAG.test(sql.slice(i))) {
      const tag = DOLLAR_TAG.exec(sql.slice(i))![0];
      const close = sql.indexOf(tag, i + tag.length);
      end = close === -1 ? sql.length : close + tag.length;
      kind = 'quoted';
    } else if (c === ';') {
      end = i + 1;
      kind = 'semicolon';
    } else if (/\s/.test(c)) {
      end = i + 1;
      while (end < sql.length && /\s/.test(sql[end])) end++;
      kind = 'space';
    } else {
      end = i + 1;
      kind = 'word';
    }
    const last = tokens[tokens.length - 1];
    if (kind === 'word' && last?.kind === 'word') last.text += sql.slice(i, end);
    else tokens.push({ kind, text: sql.slice(i, end) });
    i = end;
  }
  return tokens;
}

const significant = (t: Token) => t.kind === 'word' || t.kind === 'quoted';

/** Los tokens de cada sentencia de primer nivel, sin las vacías (solo espacios y comentarios). */
function statementTokens(sql: string): Token[][] {
  const statements: Token[][] = [[]];
  for (const token of tokenize(sql)) {
    if (token.kind === 'semicolon') statements.push([]);
    else statements[statements.length - 1].push(token);
  }
  return statements.filter(tokens => tokens.some(significant));
}

/** Sentencias de primer nivel, sin las vacías (solo espacios y comentarios). */
export function splitStatements(sql: string): string[] {
  return statementTokens(sql).map(tokens => tokens.map(t => t.text).join(''));
}

/** El texto de una sentencia desde su primera palabra (sin espacios ni comentarios delante). */
export function stripLeadingComments(statement: string): string {
  const tokens = tokenize(statement);
  const first = tokens.findIndex(significant);
  return first === -1
    ? ''
    : tokens
        .slice(first)
        .map(t => t.text)
        .join('');
}

/**
 * Forma normal para comparar cuerpos de funciones: sin comentarios y con cada tramo de espacios
 * y comentarios fuera de cadenas reducido a un espacio. Las cadenas y los identificadores entre
 * comillas no cambian; una cadena continuada tampoco, con lo que haya entre sus partes (así, dos
 * cuerpos que solo difieren en un comentario entre esas partes dan formas distintas: una
 * diferencia de más, nunca una igualdad de más).
 */
export function normalizeSql(sql: string): string {
  const parts: string[] = [];
  for (const token of tokenize(sql)) {
    if (token.kind !== 'comment' && token.kind !== 'space') parts.push(token.text);
    else if (parts.length > 0 && parts[parts.length - 1] !== ' ') parts.push(' ');
  }
  return parts.join('').trim();
}

const TRANSACTION_CONTROL = new Set([
  'BEGIN',
  'START',
  'COMMIT',
  'END',
  'ROLLBACK',
  'ABORT',
  'SAVEPOINT',
  'RELEASE',
]);

/**
 * Sentencias de primer nivel que controlan la transacción (spec A 3.1): BEGIN, START, COMMIT,
 * END, ROLLBACK, ABORT, SAVEPOINT, RELEASE y PREPARE TRANSACTION, con o sin WORK/TRANSACTION.
 * Las palabras salen de los tokens, así que un comentario las separa igual que un espacio
 * (`COMMIT/*x*\/;`). Los BEGIN de los cuerpos PL/pgSQL quedan dentro de sus `$$` y no cuentan.
 * Devuelve la primera línea de cada una.
 */
export function findTransactionControl(sql: string): string[] {
  const found: string[] = [];
  for (const tokens of statementTokens(sql)) {
    const start = tokens.findIndex(significant);
    const words = tokens
      .filter(significant)
      .slice(0, 2)
      .map(t => (t.kind === 'word' ? t.text.toUpperCase() : ''));
    if (
      TRANSACTION_CONTROL.has(words[0]) ||
      (words[0] === 'PREPARE' && words[1] === 'TRANSACTION')
    ) {
      const text = tokens
        .slice(start)
        .map(t => t.text)
        .join('');
      found.push(text.split(/\r\n|\r|\n/)[0].trim());
    }
  }
  return found;
}
```

- [ ] **Step 5: Ver que pasa**

```bash
j18 npx jest src/__tests__/migrator.sqlStatements.test.ts 2>&1 | grep -E '^Tests:'
j18 npx jest 2>&1 | grep -E '^(Tests|Test Suites):'
backend/node_modules/.bin/prettier --check backend/src/migrator backend/src/__tests__/migrator.sqlStatements.test.ts
```

Expected: `Tests: 39 passed, 39 total`; 29 suites y 306 tests; Prettier sin avisos. Entre los 39 se rechazan
`COMMIT/*x*/;`, `COMMIT--x` con salto de línea, `PREPARE/*x*/TRANSACTION 'x';`, un `COMMIT` detrás de un comentario
terminado en CR, uno detrás de una `E'...'` continuada en otra línea (también con un comentario `--` antes del salto)
y uno detrás de una cadena normal continuada, en la que `\` es un carácter más; también cuando un `/* */` o unos
espacios sin salto de línea no dejan continuar la `E'...'`. Se aceptan `PREPARE q AS SELECT 1;` y un `COMMIT` dentro
de una `E'...'` continuada. Dos cuerpos que solo difieren detrás de un comentario terminado en CR no dan la misma
forma normal (PostgreSQL ejecuta lo que sigue al CR), y una `E'...'` continuada queda entera en la forma normal, con
el comentario que haya entre sus partes.

- [ ] **Step 6: Commit**

```bash
git add backend/src/migrator/sqlStatements.ts backend/src/__tests__/migrator.sqlStatements.test.ts
git commit -m "feat(migrate): análisis de sentencias de primer nivel de un fichero SQL

Respeta comentarios (-- hasta LF o CR), cadenas (también las continuadas en
otra línea), identificadores y cuerpos entre dólares, y encuentra el control
de transacción que el ejecutor rechaza, con las palabras sacadas de los tokens
(spec A 3.1).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 12: Manifiesto del esquema

**Files:**
- Create: `backend/src/migrator/manifest.ts`, `backend/src/__tests__/migrator.manifest.test.ts`

**Interfaces:**
- Consumes: `normalizeSql` (tarea 11).
- Produces: `SchemaManifest` (secciones `extensions`, `tables`, `constraints`, `indexes`, `views`, `functions`,
  `triggers`, cada una nombre a definición y ordenada), `readManifest(client)`, `isEmptyManifest(m)`,
  `diffManifests(expected, actual): string[]` (`falta`, `sobra` o `distinto` más tipo y nombre; columnas como
  `tabla.columna`), `serializeManifest(m)` y `LEDGER_TABLE = 'schema_migrations'`, que no entra en el manifiesto.
  Las tablas salen de su propia consulta (una tabla sin columnas está en `tables` con `{}`); la definición de un
  disparador lleva ` (tgenabled X)` si no está en su estado normal (`O`), y la de una restricción, ` (con
  disparadores internos no activos)` si alguno de los suyos no lo está. Con todo activo, las definiciones son las
  mismas de antes.

- [ ] **Step 1: Escribir el test**

```ts
import { SchemaManifest, diffManifests, isEmptyManifest } from '../migrator/manifest';

const empty: SchemaManifest = {
  extensions: {},
  tables: {},
  constraints: {},
  indexes: {},
  views: {},
  functions: {},
  triggers: {},
};

const base: SchemaManifest = {
  ...empty,
  extensions: { plpgsql: 'pg_catalog' },
  tables: { users: { id: 'uuid NOT NULL', email: 'character varying(255) NOT NULL' } },
  indexes: { idx_users_email: 'CREATE INDEX idx_users_email ON public.users USING btree (email)' },
};

describe('diffManifests', () => {
  it('finds no difference between equal schemas, whatever the column order', () => {
    const reordered: SchemaManifest = {
      ...base,
      tables: { users: { email: 'character varying(255) NOT NULL', id: 'uuid NOT NULL' } },
    };
    expect(diffManifests(base, reordered)).toEqual([]);
  });

  it('names what is missing, extra or different, without data', () => {
    const actual: SchemaManifest = {
      ...base,
      tables: { users: { id: 'uuid' }, extra: { id: 'integer' } },
      indexes: {},
    };
    expect(diffManifests(base, actual)).toEqual([
      'sobra tabla extra',
      'distinto columna users.id',
      'falta columna users.email',
      'falta índice idx_users_email',
    ]);
  });
});

describe('isEmptyManifest', () => {
  it('only extensions count as empty', () => {
    expect(isEmptyManifest({ ...empty, extensions: { plpgsql: 'pg_catalog' } })).toBe(true);
    expect(isEmptyManifest(base)).toBe(false);
  });
});
```

- [ ] **Step 2: Ver que falla**

```bash
j18 npx jest src/__tests__/migrator.manifest.test.ts 2>&1 | grep -E 'TS2307' | head -1
```

Expected: `error TS2307: Cannot find module '../migrator/manifest' or its corresponding type declarations.`

- [ ] **Step 3: Escribir `backend/src/migrator/manifest.ts`**

```ts
import { ClientBase } from 'pg';
import { normalizeSql } from './sqlStatements';

/**
 * Manifiesto del esquema `public`: lo que la adopción compara (spec A 3.1). Cada sección es un
 * objeto nombre -> definición, ordenado por nombre; las columnas van por nombre, así que el
 * orden de las columnas no cuenta. Quedan fuera los objetos de las extensiones y el registro
 * `schema_migrations`.
 */
export interface SchemaManifest {
  extensions: Record<string, string>;
  tables: Record<string, Record<string, string>>;
  constraints: Record<string, string>;
  indexes: Record<string, string>;
  views: Record<string, string>;
  functions: Record<string, string>;
  triggers: Record<string, string>;
}

export const LEDGER_TABLE = 'schema_migrations';

const sortedObject = <T>(entries: [string, T][]): Record<string, T> =>
  Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

export async function readManifest(client: ClientBase): Promise<SchemaManifest> {
  const q = async (sql: string) => (await client.query(sql)).rows as Record<string, string>[];
  const notExtension = (oid: string, catalog: string) =>
    `NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = ${oid}
       AND d.classid = '${catalog}'::regclass AND d.deptype = 'e')`;

  const extensions = await q(`
    SELECT e.extname AS name, n.nspname AS def
    FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace`);

  // Las tablas, aparte de sus columnas: una tabla sin columnas también cuenta.
  const tableRows = await q(`
    SELECT c.relname AS tbl
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    WHERE c.relkind IN ('r', 'p') AND c.relname <> '${LEDGER_TABLE}'
      AND ${notExtension('c.oid', 'pg_class')}`);

  const columns = await q(`
    SELECT c.relname AS tbl, a.attname AS col,
           format_type(a.atttypid, a.atttypmod)
             || CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END
             || COALESCE(' DEFAULT ' || pg_get_expr(ad.adbin, ad.adrelid), '') AS def
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    LEFT JOIN pg_attrdef ad ON ad.adrelid = c.oid AND ad.adnum = a.attnum
    WHERE c.relkind IN ('r', 'p') AND c.relname <> '${LEDGER_TABLE}'
      AND ${notExtension('c.oid', 'pg_class')}`);

  // Una clave ajena funciona con disparadores internos; si alguno está desactivado (DISABLE
  // TRIGGER ALL), la restricción ya no se cumple y su definición lo dice.
  const constraints = await q(`
    SELECT c.relname || '.' || con.conname AS name,
           pg_get_constraintdef(con.oid)
             || CASE WHEN EXISTS (SELECT 1 FROM pg_trigger t
                                  WHERE t.tgconstraint = con.oid AND t.tgenabled <> 'O')
                     THEN ' (con disparadores internos no activos)' ELSE '' END AS def
    FROM pg_constraint con
    JOIN pg_class c ON c.oid = con.conrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    WHERE c.relname <> '${LEDGER_TABLE}'`);

  const indexes = await q(`
    SELECT i.relname AS name, pg_get_indexdef(i.oid) AS def
    FROM pg_index x
    JOIN pg_class i ON i.oid = x.indexrelid
    JOIN pg_class t ON t.oid = x.indrelid
    JOIN pg_namespace n ON n.oid = i.relnamespace AND n.nspname = 'public'
    WHERE t.relname <> '${LEDGER_TABLE}'`);

  const views = await q(`
    SELECT c.relname AS name, pg_get_viewdef(c.oid, true) AS def
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    WHERE c.relkind IN ('v', 'm')`);

  // El cuerpo de una función se guarda como se escribió, comentarios incluidos, y 001 vuelve a
  // crear cleanup_expired_tokens con comentarios: se compara en forma normal (sin comentarios ni
  // espacios de más), así que 000 sola y 000 más 001 dan lo mismo.
  const functionRows = await q(`
    SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS name,
           replace(pg_get_functiondef(p.oid), p.prosrc, '') AS header, p.prosrc AS body
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace AND n.nspname = 'public'
    WHERE ${notExtension('p.oid', 'pg_proc')}`);
  const functions = functionRows.map(r => ({
    name: r.name,
    def: `${normalizeSql(r.header)} ${normalizeSql(r.body)}`,
  }));

  // pg_get_triggerdef no dice si el disparador está activo: tgenabled 'O' es el normal.
  const triggers = await q(`
    SELECT c.relname || '.' || t.tgname AS name,
           pg_get_triggerdef(t.oid)
             || CASE WHEN t.tgenabled = 'O' THEN '' ELSE ' (tgenabled ' || t.tgenabled::text || ')' END AS def
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
    WHERE NOT t.tgisinternal`);

  const tables = new Map<string, [string, string][]>(tableRows.map(r => [r.tbl, []]));
  for (const { tbl, col, def } of columns) {
    tables.set(tbl, [...(tables.get(tbl) ?? []), [col, def]]);
  }

  const pairs = (rows: Record<string, string>[]) =>
    sortedObject(rows.map(r => [r.name, r.def] as [string, string]));

  return {
    extensions: pairs(extensions),
    tables: sortedObject([...tables].map(([t, cols]) => [t, sortedObject(cols)])),
    constraints: pairs(constraints),
    indexes: pairs(indexes),
    views: pairs(views),
    functions: pairs(functions),
    triggers: pairs(triggers),
  };
}

/** Un esquema vacío: ninguna tabla, vista, función ni disparador propios en `public`. */
export function isEmptyManifest(m: SchemaManifest): boolean {
  return [m.tables, m.constraints, m.indexes, m.views, m.functions, m.triggers].every(
    section => Object.keys(section).length === 0
  );
}

/**
 * Diferencias por nombre de objeto, sin datos: `falta` (en el esperado y no en la base),
 * `sobra` (al revés) y `distinto` (mismo nombre, otra definición). Las columnas van como
 * `tabla.columna`, solo de las tablas que están en los dos.
 */
export function diffManifests(expected: SchemaManifest, actual: SchemaManifest): string[] {
  const out: string[] = [];
  const compare = (label: string, e: Record<string, string>, a: Record<string, string>) => {
    for (const name of Object.keys(e)) {
      if (!(name in a)) out.push(`falta ${label} ${name}`);
      else if (e[name] !== a[name]) out.push(`distinto ${label} ${name}`);
    }
    for (const name of Object.keys(a)) {
      if (!(name in e)) out.push(`sobra ${label} ${name}`);
    }
  };
  const tableNames = (tables: SchemaManifest['tables']) =>
    Object.fromEntries(Object.keys(tables).map(t => [t, '']));
  const columns = (tables: SchemaManifest['tables'], other: SchemaManifest['tables']) =>
    Object.fromEntries(
      Object.entries(tables)
        .filter(([t]) => t in other)
        .flatMap(([t, cols]) => Object.entries(cols).map(([c, def]) => [`${t}.${c}`, def]))
    );
  compare('extensión', expected.extensions, actual.extensions);
  compare('tabla', tableNames(expected.tables), tableNames(actual.tables));
  compare(
    'columna',
    columns(expected.tables, actual.tables),
    columns(actual.tables, expected.tables)
  );
  compare('restricción', expected.constraints, actual.constraints);
  compare('índice', expected.indexes, actual.indexes);
  compare('vista', expected.views, actual.views);
  compare('función', expected.functions, actual.functions);
  compare('disparador', expected.triggers, actual.triggers);
  return out;
}

/** JSON estable: dos espacios y salto de línea final (lo que Prettier deja igual). */
export function serializeManifest(m: SchemaManifest): string {
  return `${JSON.stringify(m, null, 2)}\n`;
}
```

- [ ] **Step 4: Ver que pasa**

```bash
j18 npx jest src/__tests__/migrator.manifest.test.ts 2>&1 | grep -E '^Tests:'
j18 npx jest 2>&1 | grep -E '^(Tests|Test Suites):'
j18 npx tsc --noEmit; echo tsc=$?
backend/node_modules/.bin/prettier --check backend/src/migrator backend/src/__tests__/migrator.manifest.test.ts
```

Expected: `Tests: 3 passed, 3 total`; 30 suites y 309 tests; `tsc=0`; Prettier sin avisos. `readManifest` se prueba
contra Postgres en la tarea 13.

- [ ] **Step 5: Commit**

```bash
git add backend/src/migrator/manifest.ts backend/src/__tests__/migrator.manifest.test.ts
git commit -m "feat(migrate): manifiesto del esquema y sus diferencias por nombre

Columnas por nombre (el orden no cuenta), tablas aunque no tengan columnas,
disparadores activos o no y cuerpos de función sin comentarios (spec A 3.1).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 13: El ejecutor, el manifiesto versionado y sus tests contra Postgres (K-22)

**Files:**
- Create: `backend/src/migrator/runner.ts`, `backend/src/migrator/baselineManifest.ts`, `backend/src/migrate.ts`,
  `backend/jest.pg.config.js`, `backend/src/__tests__/helpers/testDb.ts`, `backend/src/__tests__/pg/migrate.test.ts`,
  `backend/migrations/baseline-manifest.json` (generado)
- Modify: `backend/src/config/dbConfig.ts` (añade `buildClientConfig`), `backend/package.json` (scripts),
  `backend/jest.config.js` (deja fuera `__tests__/pg/`)

**Interfaces:**
- Consumes: `findTransactionControl` (tarea 11), `readManifest`, `diffManifests`, `isEmptyManifest` (tarea 12),
  `validateDbEnv` (tarea 2 del incremento 3).
- Produces: `runMigrations({ connection, migrationsDir, manifestPath, log?, beforeCommit? }): Promise<{ mode:
  'fresh' | 'adopted' | 'existing', applied: string[] }>`, `MigrationError`, `MIGRATION_LOCK_KEY`, `BASELINE_LAST =
  '003'`, `loadMigrations`; `buildBaselineManifest(connection, dir)`; `buildClientConfig(source?)`;
  los scripts `test:pg`, `migrate`, `migrate:manifest` y `migrate:manifest:check`; y el arnés `testDb`
  (`createEmptyDb`, `createTestDb`, `withClient`, `migrationsWith`, `applyHistorically`, `MIGRATIONS_DIR`,
  `MANIFEST_PATH`), que B y C usan para sus tests HTTP. Cada transacción del ejecutor ejecuta el fichero, mira el
  marcador y solo después crea el registro y anota. `createTestDb` borra su base si la migración falla antes de
  devolver el manejador de limpieza.

- [ ] **Step 1: Configuración de Jest y scripts**

```diff
diff --git a/backend/jest.config.js b/backend/jest.config.js
index 10274a4..9e64285 100644
--- a/backend/jest.config.js
+++ b/backend/jest.config.js
@@ -9,6 +9,8 @@ module.exports = {
     '/__tests__/setup\\.ts$',
     '/__tests__/testUtils\\.ts$',
     '/__tests__/mocks/',
+    // Necesitan Postgres real: corren con `npm run test:pg` (jest.pg.config.js)
+    '/__tests__/pg/',
   ],
   moduleFileExtensions: ['ts', 'js', 'json'],
   collectCoverageFrom: ['src/**/*.ts', '!src/**/*.d.ts', '!src/index.ts', '!src/**/__tests__/**'],
```

```js
/**
 * Tests contra Postgres real (`npm run test:pg`): los de `src/__tests__/pg/`. Usan el servidor
 * de las variables DB_* (con permiso CREATEDB) y una base propia por fichero
 * (`src/__tests__/helpers/testDb.ts`). `npm run test:ci` los deja fuera y no necesita base.
 */
const base = require('./jest.config');

module.exports = {
  ...base,
  testMatch: ['<rootDir>/src/__tests__/pg/**/*.test.ts'],
  testPathIgnorePatterns: ['/node_modules/'],
  testTimeout: 30000,
};
```

```diff
diff --git a/backend/package.json b/backend/package.json
index 29a859b..d5043e9 100644
--- a/backend/package.json
+++ b/backend/package.json
@@ -13,7 +13,11 @@
     "format": "prettier --write . --ignore-path ../.prettierignore",
     "format:check": "prettier --check . --ignore-path ../.prettierignore",
     "typecheck": "tsc --noEmit",
-    "test:ci": "jest --coverage --passWithNoTests"
+    "test:ci": "jest --coverage --passWithNoTests",
+    "test:pg": "jest -c jest.pg.config.js --runInBand",
+    "migrate": "ts-node src/migrate.ts",
+    "migrate:manifest": "ts-node src/migrate.ts manifest --write",
+    "migrate:manifest:check": "ts-node src/migrate.ts manifest --check"
   },
   "keywords": [],
   "author": "",
```

- [ ] **Step 2: Escribir el arnés y los tests contra Postgres**

```ts
/**
 * Arnés de Postgres real para los tests (spec A 3.6, K-33): cada fichero de test crea su propia
 * base en el servidor de las variables DB_* (con permiso CREATEDB), la deja al día con el
 * ejecutor de migraciones y la borra al terminar. Lo usan los tests de `src/__tests__/pg/`, que
 * corren con `npm run test:pg`; `npm run test:ci` no necesita base.
 */
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Client, ClientConfig, Pool } from 'pg';
import { buildClientConfig } from '../../config/dbConfig';
import { runMigrations } from '../../migrator/runner';

export const MIGRATIONS_DIR = path.join(__dirname, '..', '..', '..', 'migrations');
export const MANIFEST_PATH = path.join(MIGRATIONS_DIR, 'baseline-manifest.json');
const BASELINE_FILES = [
  '000_baseline.sql',
  '001_add_token_tables.sql',
  '002_note_groups_fk_index.sql',
  '003_db_constraints.sql',
];

export interface EmptyDb {
  name: string;
  connection: ClientConfig;
  drop(): Promise<void>;
}

export interface TestDb extends EmptyDb {
  pool: Pool;
}

export async function withClient<T>(
  connection: ClientConfig,
  work: (client: Client) => Promise<T>
): Promise<T> {
  const client = new Client(connection);
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/** Base vacía, sin migraciones, con nombre único; `drop` la borra aunque tenga conexiones. */
export async function createEmptyDb(): Promise<EmptyDb> {
  const admin = buildClientConfig();
  const name = `t_${crypto.randomBytes(6).toString('hex')}`;
  await withClient(admin, client => client.query(`CREATE DATABASE ${name}`));
  return {
    name,
    connection: { ...admin, database: name },
    drop: async () => {
      await withClient(admin, client =>
        client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
      );
    },
  };
}

/** Base al día con el ejecutor, como una instalación nueva, y un pool para el test. */
export async function createTestDb(): Promise<TestDb> {
  const db = await createEmptyDb();
  try {
    await runMigrations({
      connection: db.connection,
      migrationsDir: MIGRATIONS_DIR,
      manifestPath: MANIFEST_PATH,
    });
  } catch (error) {
    // Sin el manejador de limpieza todavía en manos del test: la base se borra aquí.
    await db.drop();
    throw error;
  }
  const pool = new Pool({ ...db.connection, max: 5 });
  return {
    ...db,
    pool,
    drop: async () => {
      await pool.end();
      await db.drop();
    },
  };
}

/** Copia de las migraciones de backend/migrations en un directorio temporal, más `extra`. */
export function migrationsWith(extra: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'migrations-'));
  for (const file of fs.readdirSync(MIGRATIONS_DIR)) {
    if (file.endsWith('.sql')) {
      fs.copyFileSync(path.join(MIGRATIONS_DIR, file), path.join(dir, file));
    }
  }
  for (const [file, sql] of Object.entries(extra)) fs.writeFileSync(path.join(dir, file), sql);
  return dir;
}

/** 000 a 003 ejecutadas tal cual y sin registro: como llegó producción a su esquema. */
export async function applyHistorically(connection: ClientConfig): Promise<void> {
  await withClient(connection, async client => {
    for (const file of BASELINE_FILES) {
      await client.query(fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8'));
    }
  });
}
```

```ts
/**
 * Ejecutor de migraciones contra Postgres real (spec A 3.1). Cada test usa su propia base.
 */
import fs from 'fs';
import path from 'path';
import { ClientConfig } from 'pg';
import { MIGRATION_LOCK_KEY, RunOptions, runMigrations } from '../../migrator/runner';
import { SchemaManifest, diffManifests, readManifest } from '../../migrator/manifest';
import * as sqlStatements from '../../migrator/sqlStatements';
import {
  EmptyDb,
  MANIFEST_PATH,
  MIGRATIONS_DIR,
  applyHistorically,
  createEmptyDb,
  migrationsWith,
  withClient,
} from '../helpers/testDb';

const ADD_TAGS = 'CREATE TABLE tags (id serial PRIMARY KEY, name text NOT NULL);\n';
const BASELINE = ['000', '001', '002', '003'];
const expected: SchemaManifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

/** Versiones anotadas, o null si no hay registro. */
const ledger = (connection: ClientConfig) =>
  withClient(connection, async c => {
    const exists = await c.query("SELECT to_regclass('public.schema_migrations') AS t");
    if (exists.rows[0].t === null) return null;
    const { rows } = await c.query('SELECT version FROM schema_migrations ORDER BY version');
    return rows.map(r => r.version as string);
  });

const manifestOf = (connection: ClientConfig) => withClient(connection, readManifest);
const tablesOf = async (connection: ClientConfig) =>
  Object.keys((await manifestOf(connection)).tables);

const options = (db: EmptyDb, extra: Partial<RunOptions> = {}): RunOptions => ({
  connection: db.connection,
  migrationsDir: MIGRATIONS_DIR,
  manifestPath: MANIFEST_PATH,
  ...extra,
});

let dbs: EmptyDb[] = [];
async function newDb(): Promise<EmptyDb> {
  const db = await createEmptyDb();
  dbs.push(db);
  return db;
}

afterEach(async () => {
  await Promise.all(dbs.map(db => db.drop()));
  dbs = [];
});

/** El error con el que se rechaza `promise` (falla el test si no se rechaza). */
const rejection = (promise: Promise<unknown>): Promise<Error> =>
  promise.then(
    () => new Error('no se rechazó'),
    (e: Error) => e
  );

/** 000 con unas columnas de `table` movidas justo detrás de `id`, como las tiene producción. */
function withColumnsFirst(sql: string, table: string, columns: string[]): string {
  const start = sql.indexOf(`CREATE TABLE ${table} (`);
  const end = sql.indexOf(');', start);
  const lines = sql.slice(start, end).split('\n');
  const moved = lines.filter(l => columns.some(c => l.trimStart().startsWith(`${c} `)));
  const rest = lines.filter(l => !moved.includes(l));
  rest.splice(2, 0, ...moved);
  return sql.slice(0, start) + rest.join('\n') + sql.slice(end);
}

describe('empty database', () => {
  it('applies 000, records 000 to 003 and leaves the schema of the manifest', async () => {
    const db = await newDb();
    await expect(runMigrations(options(db))).resolves.toEqual({ mode: 'fresh', applied: [] });
    expect(await ledger(db.connection)).toEqual(BASELINE);
    expect(diffManifests(expected, await manifestOf(db.connection))).toEqual([]);
    const statuses = await withClient(db.connection, c =>
      c.query('SELECT count(*)::int AS n FROM reminder_status')
    );
    expect(statuses.rows[0].n).toBe(3);
  });

  it('an interrupted first transaction leaves nothing, and the repetition succeeds', async () => {
    const db = await newDb();
    const cut = runMigrations(
      options(db, {
        beforeCommit: async (_step, client) => {
          const { rows } = await client.query('SELECT pg_backend_pid() AS pid');
          await withClient(db.connection, c =>
            c.query('SELECT pg_terminate_backend($1)', [rows[0].pid])
          );
        },
      })
    );
    await expect(cut).rejects.toThrow();
    expect(await ledger(db.connection)).toBeNull();
    expect(await tablesOf(db.connection)).toEqual([]);
    await runMigrations(options(db));
    expect(await ledger(db.connection)).toEqual(BASELINE);
  });
});

describe('adoption of an existing database without ledger', () => {
  it('adopts a complete schema (000 to 003 run by hand) without running anything', async () => {
    const db = await newDb();
    await applyHistorically(db.connection);
    await withClient(db.connection, c =>
      c.query(
        "INSERT INTO users (username, email, password) VALUES ('ana', 'ana@example.test', 'x')"
      )
    );
    await expect(runMigrations(options(db))).resolves.toEqual({ mode: 'adopted', applied: [] });
    expect(await ledger(db.connection)).toEqual(BASELINE);
    const users = await withClient(db.connection, c =>
      c.query('SELECT count(*)::int AS n FROM users')
    );
    expect(users.rows[0].n).toBe(1);
  });

  it('ignores the order of the columns (production has them earlier in notes and note_groups)', async () => {
    const db = await newDb();
    const baseline = fs.readFileSync(path.join(MIGRATIONS_DIR, '000_baseline.sql'), 'utf8');
    const reordered = withColumnsFirst(
      withColumnsFirst(baseline, 'notes', ['created_at', 'updated_at']),
      'note_groups',
      ['created_at']
    );
    await withClient(db.connection, c => c.query(reordered));
    const positions = await withClient(db.connection, c =>
      c.query(
        `SELECT attrelid::regclass || '.' || attname || ' ' || attnum AS p FROM pg_attribute
         WHERE attrelid IN ('notes'::regclass, 'note_groups'::regclass)
           AND attname IN ('created_at', 'updated_at') ORDER BY 1`
      )
    );
    expect(positions.rows.map(r => r.p)).toEqual([
      'note_groups.created_at 2',
      'note_groups.updated_at 7',
      'notes.created_at 2',
      'notes.updated_at 3',
    ]);
    await expect(runMigrations(options(db))).resolves.toMatchObject({ mode: 'adopted' });
    expect(await ledger(db.connection)).toEqual(BASELINE);
  });

  it('an interrupted adoption leaves no ledger, and the repetition succeeds', async () => {
    const db = await newDb();
    await applyHistorically(db.connection);
    const cut = runMigrations(
      options(db, {
        beforeCommit: async () => {
          throw new Error('corte simulado');
        },
      })
    );
    await expect(cut).rejects.toThrow('corte simulado');
    expect(await ledger(db.connection)).toBeNull();
    await expect(runMigrations(options(db))).resolves.toMatchObject({ mode: 'adopted' });
  });

  it('refuses an incomplete schema, lists the differences by name and records nothing', async () => {
    const db = await newDb();
    await applyHistorically(db.connection);
    await withClient(db.connection, c =>
      c.query('DROP INDEX idx_notes_trash; ALTER TABLE users DROP COLUMN profile_image')
    );
    const error = await rejection(runMigrations(options(db)));
    expect(error.message).toContain('El esquema no coincide con 000 a 003');
    expect(error.message).toContain('falta índice idx_notes_trash');
    expect(error.message).toContain('falta columna users.profile_image');
    expect(await ledger(db.connection)).toBeNull();
  });

  it.each([
    [
      'a disabled trigger',
      'ALTER TABLE notes DISABLE TRIGGER update_notes_updated_at',
      ['distinto disparador notes.update_notes_updated_at'],
    ],
    [
      'disabled internal foreign-key triggers',
      'ALTER TABLE note_groups DISABLE TRIGGER ALL',
      [
        'distinto restricción note_groups.note_groups_user_id_fkey',
        'distinto disparador note_groups.update_note_groups_updated_at',
      ],
    ],
    [
      'an extra table without columns',
      'CREATE TABLE sin_columnas ()',
      ['sobra tabla sin_columnas'],
    ],
  ])('refuses %s by name and records nothing', async (_label, change, differences) => {
    const db = await newDb();
    await applyHistorically(db.connection);
    await withClient(db.connection, c => c.query(change));
    const error = await rejection(runMigrations(options(db)));
    expect(error.message).toContain('El esquema no coincide con 000 a 003');
    for (const difference of differences) expect(error.message).toContain(difference);
    expect(await ledger(db.connection)).toBeNull();
  });

  it('a public.users table alone is not enough', async () => {
    const db = await newDb();
    await withClient(db.connection, c => c.query('CREATE TABLE users (id uuid PRIMARY KEY)'));
    await expect(runMigrations(options(db))).rejects.toThrow('El esquema no coincide');
    expect(await ledger(db.connection)).toBeNull();
  });
});

describe('manifest of function bodies', () => {
  interface Body {
    comment: string;
    text: string;
    ident: string;
    dollar: string;
  }
  const createF = (b: Body) =>
    'CREATE FUNCTION f() RETURNS text AS $f$\n' +
    'BEGIN\n' +
    `  -- ${b.comment}\n` +
    `  PERFORM "${b.ident}"; /* ${b.comment} */\n` +
    `  RETURN '${b.text}' || $q$${b.dollar}$q$;\n` +
    'END;\n' +
    '$f$ LANGUAGE plpgsql';
  const manifestWith = async (b: Body) => {
    const db = await newDb();
    await withClient(db.connection, c => c.query(createF(b)));
    return manifestOf(db.connection);
  };
  const base: Body = { comment: 'uno', text: 'a -- uno', ident: 'b--uno', dollar: ' /* uno */ ' };

  it('ignores comments but not -- or /* inside strings, quoted identifiers or dollar quotes', async () => {
    const reference = await manifestWith(base);
    expect(diffManifests(reference, await manifestWith({ ...base, comment: 'dos' }))).toEqual([]);
    for (const change of [{ text: 'a -- dos' }, { ident: 'b--dos' }, { dollar: ' /* dos */ ' }]) {
      expect(diffManifests(reference, await manifestWith({ ...base, ...change }))).toEqual([
        'distinto función f()',
      ]);
    }
  });
});

describe('later migrations', () => {
  it('a failure in the middle of a file leaves nothing of it', async () => {
    const db = await newDb();
    const dir = migrationsWith({
      '004_tags.sql': ADD_TAGS,
      '005_broken.sql': 'CREATE TABLE half (id int);\nINSERT INTO no_such_table VALUES (1);\n',
    });
    await expect(runMigrations(options(db, { migrationsDir: dir }))).rejects.toThrow(
      'no_such_table'
    );
    expect(await ledger(db.connection)).toEqual([...BASELINE, '004']);
    const tables = await tablesOf(db.connection);
    expect(tables).toContain('tags');
    expect(tables).not.toContain('half');
  });

  it.each([
    ['COMMIT', 'COMMIT;', 'COMMIT'],
    ['COMMIT followed by a comment', 'COMMIT/*fin*/;', 'COMMIT/*fin*/'],
    ['COMMIT after a continued E string', "SELECT E'hello'\n'\\'world'; COMMIT;", 'COMMIT'],
    [
      'COMMIT after an E string continued after a line comment',
      "SELECT E'hello' -- sigue\n'\\'world'; COMMIT;",
      'COMMIT',
    ],
  ])(
    'refuses a file with its own transaction control (%s) before running anything',
    async (_label, closing, shown) => {
      const db = await newDb();
      await runMigrations(options(db));
      const dir = migrationsWith({
        '004_tags.sql': ADD_TAGS,
        '005_own_tx.sql': `CREATE TABLE x (id int); ${closing}\n`,
      });
      await expect(runMigrations(options(db, { migrationsDir: dir }))).rejects.toThrow(
        `005_own_tx.sql trae control de transacción propio (${shown})`
      );
      expect(await ledger(db.connection)).toEqual(BASELINE);
      expect(await tablesOf(db.connection)).not.toContain('tags');
      expect(await tablesOf(db.connection)).not.toContain('x');
    }
  );

  it('stops when an applied migration changed (checksum)', async () => {
    const db = await newDb();
    const dir = migrationsWith({ '004_tags.sql': ADD_TAGS });
    await runMigrations(options(db, { migrationsDir: dir }));
    fs.writeFileSync(path.join(dir, '004_tags.sql'), `${ADD_TAGS}-- editada\n`);
    fs.writeFileSync(path.join(dir, '005_more.sql'), 'CREATE TABLE more (id int);\n');
    await expect(runMigrations(options(db, { migrationsDir: dir }))).rejects.toThrow(
      '004_tags.sql cambió después de aplicarse'
    );
    expect(await tablesOf(db.connection)).not.toContain('more');
  });

  it('a repetition without changes does nothing', async () => {
    const db = await newDb();
    const dir = migrationsWith({ '004_tags.sql': ADD_TAGS });
    await expect(runMigrations(options(db, { migrationsDir: dir }))).resolves.toEqual({
      mode: 'fresh',
      applied: ['004'],
    });
    await expect(runMigrations(options(db, { migrationsDir: dir }))).resolves.toEqual({
      mode: 'existing',
      applied: [],
    });
    expect(await ledger(db.connection)).toEqual([...BASELINE, '004']);
  });

  describe('a file that closes the transaction behind the analysis', () => {
    // Simula un cierre que el análisis no ve: con el análisis vacío, el COMMIT del fichero se
    // ejecuta. El marcador lo detecta antes de anotar la versión, así que no queda anotada.
    let analysis: jest.SpyInstance;
    beforeEach(() => {
      analysis = jest.spyOn(sqlStatements, 'findTransactionControl').mockReturnValue([]);
    });
    afterEach(() => analysis.mockRestore());

    it('a later migration: stops and does not record it', async () => {
      const db = await newDb();
      await runMigrations(options(db));
      const dir = migrationsWith({ '004_escape.sql': 'CREATE TABLE escaped (id int); COMMIT;\n' });
      await expect(runMigrations(options(db, { migrationsDir: dir }))).rejects.toThrow(
        '004_escape.sql cerró la transacción por su cuenta'
      );
      expect(await ledger(db.connection)).toEqual(BASELINE);
    });

    it('000 on an empty database: stops and creates no ledger', async () => {
      const db = await newDb();
      const baseline = fs.readFileSync(path.join(MIGRATIONS_DIR, '000_baseline.sql'), 'utf8');
      const dir = migrationsWith({ '000_baseline.sql': `${baseline}\nCOMMIT;\n` });
      await expect(runMigrations(options(db, { migrationsDir: dir }))).rejects.toThrow(
        '000_baseline.sql cerró la transacción por su cuenta'
      );
      expect(await ledger(db.connection)).toBeNull();
    });
  });
});

describe('concurrency and convergence', () => {
  it('two runners at once: the second waits for the lock and finds nothing to do', async () => {
    const db = await newDb();
    await withClient(db.connection, async holder => {
      await holder.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
      const first = runMigrations(options(db));
      const second = runMigrations(options(db));
      let waiting = 0;
      for (let i = 0; i < 50 && waiting < 2; i++) {
        await new Promise(resolve => setTimeout(resolve, 100));
        const { rows } = await holder.query(
          "SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted"
        );
        waiting = rows[0].n;
      }
      expect(waiting).toBe(2);
      await holder.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY]);
      const results = await Promise.all([first, second]);
      expect(results.map(r => r.mode).sort()).toEqual(['existing', 'fresh']);
    });
    expect(await ledger(db.connection)).toEqual(BASELINE);
  });

  it('000 to N on an empty database and adoption plus N end with the same schema', async () => {
    const dir = migrationsWith({ '004_tags.sql': ADD_TAGS });
    const fresh = await newDb();
    await runMigrations(options(fresh, { migrationsDir: dir }));
    const adopted = await newDb();
    await applyHistorically(adopted.connection);
    await runMigrations(options(adopted, { migrationsDir: dir }));
    expect(
      diffManifests(await manifestOf(fresh.connection), await manifestOf(adopted.connection))
    ).toEqual([]);
    expect(await ledger(adopted.connection)).toEqual([...BASELINE, '004']);
  });
});
```

- [ ] **Step 3: Ver que fallan**

```bash
pg18 npm run test:pg 2>&1 | grep -E 'TS2307' | head -1
```

Expected: `error TS2307: Cannot find module '../../migrator/runner' or its corresponding type declarations.`

- [ ] **Step 4: Escribir `dbConfig.ts`, el ejecutor y la orden `migrate`**

`backend/src/config/dbConfig.ts` (el ejecutor usa una conexión suelta, sin los valores del pool):

```ts
import fs from 'fs';
import { ClientConfig, PoolConfig } from 'pg';
import { validateDbEnv } from './env';

/**
 * Conexión a Postgres a partir de las variables DB_* y PG_CONN_TIMEOUT validadas (spec A 3.1,
 * K-11, K-88). La usan el ejecutor de migraciones y, con el pool, la app. DB_SSL=false (por
 * defecto): sin TLS, como el Postgres de compose en su red interna. DB_SSL=true: TLS
 * verificando el certificado del servidor, con la CA de DB_SSL_CA si se da.
 */
export function buildClientConfig(source: NodeJS.ProcessEnv = process.env): ClientConfig {
  const env = validateDbEnv(source);
  return {
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    ssl: env.DB_SSL
      ? {
          rejectUnauthorized: true,
          ...(env.DB_SSL_CA ? { ca: fs.readFileSync(env.DB_SSL_CA, 'utf8') } : {}),
        }
      : false,
    connectionTimeoutMillis: env.PG_CONN_TIMEOUT,
  };
}

/** Lo mismo más el tamaño y la inactividad del pool (PG_POOL_MAX, PG_IDLE_TIMEOUT). */
export function buildPoolConfig(source: NodeJS.ProcessEnv = process.env): PoolConfig {
  const env = validateDbEnv(source);
  return {
    ...buildClientConfig(source),
    max: env.PG_POOL_MAX,
    idleTimeoutMillis: env.PG_IDLE_TIMEOUT,
  };
}
```

```ts
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Client, ClientConfig } from 'pg';
import { findTransactionControl } from './sqlStatements';
import {
  LEDGER_TABLE,
  SchemaManifest,
  diffManifests,
  isEmptyManifest,
  readManifest,
} from './manifest';

/** Clave del cerrojo consultivo: la misma para cualquier ejecutor de esta app. */
export const MIGRATION_LOCK_KEY = 727_274_001;

/** 000 a 003: el esquema base y las tres migraciones históricas ya incluidas en él. */
export const BASELINE_LAST = '003';

const FILE_PATTERN = /^(\d{3})_([a-z0-9_]+)\.sql$/;

export interface MigrationFile {
  version: string;
  name: string;
  file: string;
  sql: string;
  checksum: string;
}

export interface RunOptions {
  connection: ClientConfig;
  migrationsDir: string;
  manifestPath: string;
  log?: (line: string) => void;
  /** Solo para los tests: se llama justo antes del COMMIT de cada transacción. */
  beforeCommit?: (step: string, client: Client) => Promise<void>;
}

export interface RunResult {
  mode: 'fresh' | 'adopted' | 'existing';
  applied: string[];
}

export class MigrationError extends Error {}

export function loadMigrations(dir: string): MigrationFile[] {
  const files = fs
    .readdirSync(dir)
    .filter(f => f.endsWith('.sql'))
    .sort();
  const seen = new Set<string>();
  return files.map(file => {
    const m = FILE_PATTERN.exec(file);
    if (!m) throw new MigrationError(`Nombre de migración no válido: ${file} (NNN_nombre.sql)`);
    if (seen.has(m[1])) throw new MigrationError(`Versión repetida: ${m[1]}`);
    seen.add(m[1]);
    const raw = fs.readFileSync(path.join(dir, file));
    return {
      version: m[1],
      name: m[2],
      file,
      sql: raw.toString('utf8'),
      checksum: crypto.createHash('sha256').update(raw).digest('hex'),
    };
  });
}

/**
 * Comprueba, antes de tocar nada, que los ficheros que se van a ejecutar no traen control de
 * transacción propio (spec A 3.1). 001 a 003 nunca se ejecutan: los cubre 000.
 */
function assertNoTransactionControl(files: MigrationFile[]): void {
  for (const f of files) {
    const found = findTransactionControl(f.sql);
    if (found.length > 0) {
      throw new MigrationError(
        `${f.file} trae control de transacción propio (${found.join(', ')}); ` +
          'el ejecutor envuelve cada fichero en su transacción'
      );
    }
  }
}

async function ledgerExists(client: Client): Promise<boolean> {
  const { rows } = await client.query(`SELECT to_regclass('public.${LEDGER_TABLE}') AS t`);
  return rows[0].t !== null;
}

const CREATE_LEDGER = `CREATE TABLE ${LEDGER_TABLE} (
  version text PRIMARY KEY,
  name text NOT NULL,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
)`;

async function record(client: Client, f: MigrationFile): Promise<void> {
  await client.query(`INSERT INTO ${LEDGER_TABLE} (version, name, checksum) VALUES ($1, $2, $3)`, [
    f.version,
    f.name,
    f.checksum,
  ]);
}

/**
 * Segunda defensa (spec A 3.1): un valor fijado con SET LOCAL al empezar la transacción tiene
 * que seguir ahí al terminar; si no, algo cerró la transacción por el camino.
 */
async function setMarker(client: Client): Promise<string> {
  const token = crypto.randomBytes(8).toString('hex');
  await client.query(`SET LOCAL olympus.migration_marker = '${token}'`);
  return token;
}

async function assertMarker(client: Client, token: string, step: string): Promise<void> {
  const { rows } = await client.query(
    "SELECT current_setting('olympus.migration_marker', true) AS marker"
  );
  if (rows[0].marker !== token) {
    throw new MigrationError(
      `${step} cerró la transacción por su cuenta; no se anota y se detiene ` +
        '(lo que ejecutó hasta ahí puede haber quedado hecho)'
    );
  }
}

/** Lo que hace una transacción del ejecutor: un fichero (o nada, al adoptar) y sus anotaciones. */
interface Step {
  sql?: string;
  createLedger?: boolean;
  record: MigrationFile[];
}

/**
 * Una transacción: ejecuta el fichero, mira el marcador y solo entonces crea el registro y anota.
 * El orden importa: si el fichero cerró la transacción, lo que viniera después se confirmaría
 * por su cuenta y el ROLLBACK ya no lo quitaría.
 */
async function inTransaction(
  client: Client,
  name: string,
  options: RunOptions,
  step: Step
): Promise<void> {
  await client.query('BEGIN');
  try {
    const token = await setMarker(client);
    if (step.sql !== undefined) await client.query(step.sql);
    await assertMarker(client, token, name);
    if (step.createLedger) await client.query(CREATE_LEDGER);
    for (const f of step.record) await record(client, f);
    await options.beforeCommit?.(name, client);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

export async function runMigrations(options: RunOptions): Promise<RunResult> {
  const log = options.log ?? (() => undefined);
  const files = loadMigrations(options.migrationsDir);
  const baseline = files.filter(f => f.version <= BASELINE_LAST);
  if (baseline.map(f => f.version).join() !== '000,001,002,003') {
    throw new MigrationError('Faltan ficheros del esquema base (000 a 003)');
  }
  const later = files.filter(f => f.version > BASELINE_LAST);

  const client = new Client(options.connection);
  // Si la conexión se corta, la consulta en curso falla y ese error es el que sale; sin este
  // manejador, pg además lo lanzaría como evento sin atender.
  client.on('error', error => log(`Conexión perdida: ${error.message}`));
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY]);
    let mode: RunResult['mode'] = 'existing';

    if (!(await ledgerExists(client))) {
      const current = await readManifest(client);
      if (isEmptyManifest(current)) {
        assertNoTransactionControl([baseline[0], ...later]);
        await inTransaction(client, baseline[0].file, options, {
          sql: baseline[0].sql,
          createLedger: true,
          record: baseline,
        });
        log(`Base vacía: aplicado ${baseline[0].file}; 000 a ${BASELINE_LAST} anotadas`);
        mode = 'fresh';
      } else {
        const expected: SchemaManifest = JSON.parse(fs.readFileSync(options.manifestPath, 'utf8'));
        const differences = diffManifests(expected, current);
        if (differences.length > 0) {
          throw new MigrationError(
            'El esquema no coincide con 000 a 003; no se adopta ni se anota nada:\n  ' +
              differences.join('\n  ')
          );
        }
        await inTransaction(client, 'adopción', options, { createLedger: true, record: baseline });
        log(`Esquema existente adoptado: 000 a ${BASELINE_LAST} anotadas como base`);
        mode = 'adopted';
      }
    }

    const { rows } = await client.query(`SELECT version, checksum FROM ${LEDGER_TABLE}`);
    const applied = new Map<string, string>(rows.map(r => [r.version, r.checksum]));
    for (const f of files) {
      const checksum = applied.get(f.version);
      if (checksum !== undefined && checksum !== f.checksum) {
        throw new MigrationError(`${f.file} cambió después de aplicarse (checksum distinto)`);
      }
    }
    for (const version of applied.keys()) {
      if (!files.some(f => f.version === version)) {
        throw new MigrationError(`La versión ${version} está anotada y su fichero no existe`);
      }
    }
    const pending = files.filter(f => !applied.has(f.version));
    if (pending.some(f => f.version <= BASELINE_LAST)) {
      throw new MigrationError('El registro no tiene todas las versiones de 000 a 003');
    }
    const lastApplied = [...applied.keys()].sort().pop() ?? '';
    if (pending.some(f => f.version < lastApplied)) {
      throw new MigrationError(`Hay migraciones pendientes anteriores a ${lastApplied}`);
    }
    assertNoTransactionControl(pending);

    for (const f of pending) {
      await inTransaction(client, f.file, options, { sql: f.sql, record: [f] });
      log(`Aplicada ${f.file}`);
    }
    return { mode, applied: pending.map(f => f.version) };
  } finally {
    await client
      .query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY])
      .catch(() => undefined);
    await client.end();
  }
}
```

```ts
import crypto from 'crypto';
import { Client, ClientConfig } from 'pg';
import { BASELINE_LAST, MigrationError, loadMigrations } from './runner';
import { SchemaManifest, diffManifests, readManifest } from './manifest';

/**
 * Manifiesto de 000 a 003 aplicadas en limpio, en una base temporal del mismo servidor (hace
 * falta permiso CREATEDB). Comprueba de paso que 001 a 003 no cambian el esquema de 000: es lo
 * que permite anotarlas sin ejecutarlas en una base vacía.
 */
export async function buildBaselineManifest(
  connection: ClientConfig,
  migrationsDir: string
): Promise<SchemaManifest> {
  const files = loadMigrations(migrationsDir).filter(f => f.version <= BASELINE_LAST);
  const database = `olympus_manifest_${crypto.randomBytes(6).toString('hex')}`;
  const admin = new Client(connection);
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${database}`);
    const client = new Client({ ...connection, database });
    await client.connect();
    try {
      await client.query(files[0].sql);
      const after000 = await readManifest(client);
      for (const f of files.slice(1)) await client.query(f.sql);
      const afterAll = await readManifest(client);
      const differences = diffManifests(after000, afterAll);
      if (differences.length > 0) {
        throw new MigrationError(
          `001 a ${BASELINE_LAST} cambian el esquema de 000:\n  ${differences.join('\n  ')}`
        );
      }
      return afterAll;
    } finally {
      await client.end();
    }
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    await admin.end();
  }
}
```

```ts
// Ejecutor de migraciones (spec A 3.1). En el contenedor, `node dist/migrate.js` (servicio
// migrate de compose); en desarrollo, `npm run migrate`. Con `manifest --write` o
// `manifest --check` genera o comprueba backend/migrations/baseline-manifest.json.
import './config/loadEnv';
import fs from 'fs';
import path from 'path';
import { buildClientConfig } from './config/dbConfig';
import { MigrationError, runMigrations } from './migrator/runner';
import { buildBaselineManifest } from './migrator/baselineManifest';
import { SchemaManifest, diffManifests, serializeManifest } from './migrator/manifest';

export const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');
export const MANIFEST_PATH = path.join(MIGRATIONS_DIR, 'baseline-manifest.json');

const log = (line: string) => console.log(`[migrate] ${line}`);

async function main(args: string[]): Promise<number> {
  const connection = buildClientConfig();

  if (args[0] === 'manifest') {
    const manifest = await buildBaselineManifest(connection, MIGRATIONS_DIR);
    if (args[1] === '--write') {
      fs.writeFileSync(MANIFEST_PATH, serializeManifest(manifest));
      log(`Escrito ${path.relative(process.cwd(), MANIFEST_PATH)}`);
      return 0;
    }
    if (args[1] === '--check') {
      const saved: SchemaManifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
      const differences = diffManifests(manifest, saved);
      if (differences.length > 0) {
        log(`baseline-manifest.json no coincide con 000 a 003:\n  ${differences.join('\n  ')}`);
        return 1;
      }
      log('baseline-manifest.json coincide con 000 a 003 aplicadas en limpio');
      return 0;
    }
    log('Uso: migrate manifest --write | --check');
    return 2;
  }

  const result = await runMigrations({
    connection,
    migrationsDir: MIGRATIONS_DIR,
    manifestPath: MANIFEST_PATH,
    log,
  });
  log(`Listo (${result.mode}); nuevas: ${result.applied.join(', ') || 'ninguna'}`);
  return 0;
}

main(process.argv.slice(2))
  .then(code => process.exit(code))
  .catch(error => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[migrate] ${error instanceof MigrationError ? '' : 'Error: '}${message}`);
    process.exit(1);
  });
```

- [ ] **Step 5: Generar el manifiesto y ver que todo pasa**

```bash
pg18 npm run migrate:manifest 2>&1 | grep '\[migrate\]'
jq -c '{extensions: (.extensions|length), tables: (.tables|length), columns: ([.tables[]|length]|add),
  constraints: (.constraints|length), indexes: (.indexes|length), views: (.views|length),
  functions: (.functions|length), triggers: (.triggers|length)}' backend/migrations/baseline-manifest.json
backend/node_modules/.bin/prettier --check backend/migrations/baseline-manifest.json
pg18 npm run test:pg 2>&1 | grep -E '✕|^(Tests|Test Suites):'
pg18 npm run migrate:manifest:check 2>&1 | grep '\[migrate\]'
j18 npm run test:ci 2>&1 | grep -E '^(Tests|Test Suites):'
j18 npx tsc --noEmit; echo tsc=$?
backend/node_modules/.bin/prettier --check backend/src backend/jest.config.js backend/jest.pg.config.js backend/package.json
```

Expected, por orden: `[migrate] Escrito migrations/baseline-manifest.json`;
`{"extensions":2,"tables":15,"columns":102,"constraints":43,"indexes":52,"views":3,"functions":2,"triggers":9}`;
Prettier sin avisos; `test:pg` con `Test Suites: 1 passed, 1 total` y `Tests: 22 passed, 22 total`, sin `✕`;
`[migrate] baseline-manifest.json coincide con 000 a 003 aplicadas en limpio`; `test:ci` con 30 suites y 309 tests
(sin Postgres); `tsc=0`; Prettier sin avisos.

- [ ] **Step 6: Comprobar que `manifest:check` detecta un manifiesto desfasado**

```bash
cp backend/migrations/baseline-manifest.json "$SCRATCH/manifest.json"
jq 'del(.indexes.idx_notes_trash)' "$SCRATCH/manifest.json" > backend/migrations/baseline-manifest.json
pg18 sh -c 'npm run migrate:manifest:check; echo "salida=$?"' 2>&1 | grep -E '\[migrate\]|falta|salida'
cp "$SCRATCH/manifest.json" backend/migrations/baseline-manifest.json
git diff --stat -- backend/migrations/baseline-manifest.json
```

Expected: `[migrate] baseline-manifest.json no coincide con 000 a 003:`, `  falta índice idx_notes_trash` y
`salida=1`; el último `git diff` vacío.

- [ ] **Step 7: Commit**

```bash
git add backend/src/config/dbConfig.ts backend/src/migrator/runner.ts backend/src/migrator/baselineManifest.ts \
  backend/src/migrate.ts backend/jest.config.js backend/jest.pg.config.js backend/package.json \
  backend/src/__tests__/helpers/testDb.ts backend/src/__tests__/pg/migrate.test.ts \
  backend/migrations/baseline-manifest.json
git commit -m "feat(migrate): ejecutor de migraciones con adopción por manifiesto

Base vacía: aplica 000 y anota 000 a 003 en una transacción. Base sin registro:
la adopta solo si su esquema coincide con baseline-manifest.json. Después, cada
fichero en su transacción, con cerrojo, sha256 y marcador, que se mira antes
de anotar. Tests contra Postgres real con npm run test:pg y el arnés testDb
(K-22, K-33).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 14: La app entera contra Postgres real (arnés de K-33 para B y C)

**Files:**
- Create: `backend/src/__tests__/pg/app.test.ts`, `backend/src/__tests__/pg/dbHealth.test.ts`

**Interfaces:**
- Consumes: `createTestDb` (tarea 13), `createApp` (tarea 6 del incremento 3), `checkDatabase` y `closeWithin`
  (tarea 4), `buildClientConfig` (tarea 13).
- Produces: el patrón para los tests HTTP de B y C: una base por fichero, `DB_NAME` apuntando a ella y un
  `UPLOADS_DIR` temporal antes de cargar `database.ts` y `app.ts` con `jest.resetModules()`, y `db.pool` para mirar
  las tablas. Cubre contra Postgres las rutas de cuenta que A2 cambia (spec 3.6): el reemplazo de la foto de perfil
  y el borrado de la cuenta, con el estado de la base y el fichero de `UPLOADS_DIR`.

- [ ] **Step 1: Escribir los tests**

```ts
/**
 * La app entera (createApp) contra una base Postgres real creada con el ejecutor: el arnés con
 * el que B y C escriben sus tests HTTP (spec A 3.6, K-33). Los ficheros subidos van a un
 * UPLOADS_DIR temporal propio.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import type { Express } from 'express';
import type { Pool } from 'pg';
import { TestDb, createTestDb } from '../helpers/testDb';

let db: TestDb;
let app: Express;
let appPool: Pool;
let uploads: string;
const saved = { DB_NAME: process.env.DB_NAME, UPLOADS_DIR: process.env.UPLOADS_DIR };

beforeAll(async () => {
  db = await createTestDb();
  uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'uploads-pg-'));
  process.env.UPLOADS_DIR = uploads;
  // database.ts construye el pool al importarse: con DB_NAME apuntando a la base de este fichero
  // y los módulos cargados de nuevo.
  process.env.DB_NAME = db.name;
  jest.resetModules();
  ({ pool: appPool } = await import('../../database'));
  const { createApp } = await import('../../app');
  app = createApp();
});

afterAll(async () => {
  await appPool.end();
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(uploads, { recursive: true, force: true });
  await db.drop();
});

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

/** Registra y entra; devuelve la cabecera de autorización y el id del usuario. */
async function signUp(name: string): Promise<{ auth: { Authorization: string }; id: string }> {
  const email = `${name}@example.test`;
  const register = await request(app)
    .post('/api/auth/register')
    .set(H)
    .send({ username: name, email, password: 'Prueba123' });
  expect(register.status).toBe(201);
  const login = await request(app)
    .post('/api/auth/login')
    .set(H)
    .send({ email, password: 'Prueba123' });
  expect(login.status).toBe(200);
  const { rows } = await db.pool.query('SELECT id FROM users WHERE email = $1', [email]);
  return { auth: { Authorization: `Bearer ${login.body.token}` }, id: rows[0].id };
}

const uploadProfileImage = (auth: { Authorization: string }) =>
  request(app)
    .post('/api/account/upload-profile-image')
    .set(H)
    .set(auth)
    .attach('image', PNG, { filename: 'a.png', contentType: 'image/png' });

/** La foto de perfil guardada en la base y si su fichero está en UPLOADS_DIR. */
async function profileImage(id: string): Promise<{ stored: string | null; onDisk: boolean }> {
  const { rows } = await db.pool.query('SELECT profile_image FROM users WHERE id = $1', [id]);
  const stored: string | null = rows[0]?.profile_image ?? null;
  const onDisk =
    stored !== null && fs.existsSync(path.join(uploads, stored.replace('/uploads/', '')));
  return { stored, onDisk };
}

describe('app against real PostgreSQL', () => {
  it('GET /api/health answers 200 with the database up', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('registers a user, logs in and reads the profile', async () => {
    const register = await request(app)
      .post('/api/auth/register')
      .set(H)
      .send({ username: 'ana_pg', email: 'ana_pg@example.test', password: 'Prueba123' });
    expect(register.status).toBe(201);

    const login = await request(app)
      .post('/api/auth/login')
      .set(H)
      .send({ email: 'ana_pg@example.test', password: 'Prueba123' });
    expect(login.status).toBe(200);

    const profile = await request(app)
      .get('/api/account/profile')
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(profile.status).toBe(200);
    expect(profile.body.user.username).toBe('ana_pg');

    const { rows } = await db.pool.query('SELECT count(*)::int AS n FROM refresh_tokens');
    expect(rows[0].n).toBe(1);
  });

  it('replaces the profile image: the row points to the new file and the old one leaves UPLOADS_DIR', async () => {
    const { auth, id } = await signUp('luis_pg');
    expect((await uploadProfileImage(auth)).status).toBe(200);
    const first = await profileImage(id);
    expect(first.stored).toMatch(/^\/uploads\/profile-images\/profile-\d+-\d+\.png$/);
    expect(first.onDisk).toBe(true);

    expect((await uploadProfileImage(auth)).status).toBe(200);
    const second = await profileImage(id);
    expect(second.stored).not.toBe(first.stored);
    expect(second.onDisk).toBe(true);
    expect(fs.existsSync(path.join(uploads, first.stored!.replace('/uploads/', '')))).toBe(false);
  });

  it('deletes the account only with its password: the row, its sessions and its image go', async () => {
    const { auth, id } = await signUp('eva_pg');
    expect((await uploadProfileImage(auth)).status).toBe(200);
    const image = await profileImage(id);
    expect(image.onDisk).toBe(true);
    const sessions = async () =>
      (
        await db.pool.query('SELECT count(*)::int AS n FROM refresh_tokens WHERE user_id = $1', [
          id,
        ])
      ).rows[0].n;
    expect(await sessions()).toBe(1);

    const wrong = await request(app)
      .delete('/api/account/delete')
      .set(H)
      .set(auth)
      .send({ password: 'otra' });
    expect(wrong.status).toBe(401);
    expect(await profileImage(id)).toEqual(image);

    const res = await request(app)
      .delete('/api/account/delete')
      .set(H)
      .set(auth)
      .send({ password: 'Prueba123' });
    expect(res.status).toBe(200);
    const { rows } = await db.pool.query('SELECT count(*)::int AS n FROM users WHERE id = $1', [
      id,
    ]);
    expect(rows[0].n).toBe(0);
    expect(await sessions()).toBe(0);
    expect(fs.existsSync(path.join(uploads, image.stored!.replace('/uploads/', '')))).toBe(false);
  });
});
```

`pg/dbHealth.test.ts` repite la conexión colgada de la tarea 4 con un Pool de pg real: un proxy TCP entre el pool y el
Postgres de los tests deja de pasar datos sin cerrar nada.

```ts
/**
 * Base colgada de verdad (spec A 3.1, K-21): un Pool de pg contra el Postgres de los tests a
 * través de un proxy TCP que, a mitad, deja de pasar datos sin cerrar nada. La comprobación
 * acaba a tiempo, su conexión no queda sacada del pool y el pool se puede cerrar.
 */
import net from 'net';
import { Pool } from 'pg';
import { buildClientConfig } from '../../config/dbConfig';
import { checkDatabase, closeWithin } from '../../utils/dbHealth';

let frozen = false;
let proxy: net.Server;
const sockets = new Set<net.Socket>();

beforeAll(async () => {
  const target = buildClientConfig();
  proxy = net.createServer(client => {
    const upstream = net.connect(target.port ?? 5432, target.host ?? 'localhost');
    const pipe = (from: net.Socket, to: net.Socket) => {
      sockets.add(from);
      from.on('data', data => {
        if (!frozen) to.write(data);
      });
      from.on('error', () => undefined);
      from.on('close', () => to.destroy());
    };
    pipe(client, upstream);
    pipe(upstream, client);
  });
  await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve));
});

afterAll(async () => {
  for (const socket of sockets) socket.destroy();
  await new Promise(resolve => proxy.close(resolve));
});

it('a connection that stops answering is discarded, and the pool still ends', async () => {
  const { port } = proxy.address() as net.AddressInfo;
  const pool = new Pool({ ...buildClientConfig(), host: '127.0.0.1', port, max: 2 });
  expect(await checkDatabase(pool, 2000)).toBe(true);
  expect(pool.idleCount).toBe(1);

  frozen = true;
  const reasons: string[] = [];
  expect(await checkDatabase(pool, 300, reason => reasons.push(reason))).toBe(false);
  expect(reasons).toEqual(['sin respuesta en 300 ms']);
  expect(pool.totalCount).toBe(0);
  await expect(closeWithin(() => pool.end(), 2000)).resolves.toBe(true);
});
```

- [ ] **Step 2: Verlos fallar una vez** (no hay código nuevo que escribir: prueban contra una base real lo que ya
  existe, así que se rompe a propósito y se deja como estaba)

```bash
cp backend/src/__tests__/pg/app.test.ts "$SCRATCH/app.test.ts"
sed -i 's|^\(\s*\)process.env.DB_NAME = db.name;|\1// process.env.DB_NAME = db.name;|' backend/src/__tests__/pg/app.test.ts
sed -i 's|^\(\s*\)else client?.release(true);|\1else client?.release();|' backend/src/utils/dbHealth.ts
pg18 npx jest -c jest.pg.config.js src/__tests__/pg/app.test.ts src/__tests__/pg/dbHealth.test.ts 2>&1 \
  | grep -E '✕|^Tests:'
cp "$SCRATCH/app.test.ts" backend/src/__tests__/pg/app.test.ts
git checkout -- backend/src/utils/dbHealth.ts
git status --porcelain
```

Expected: `Tests: 4 failed, 1 passed, 5 total`. Sin `DB_NAME` la app usa la base `test`, que no tiene tablas: fallan
el registro y los dos de cuenta, y solo pasa `/api/health`. Devolviendo al pool la conexión colgada en vez de
descartarla, falla `a connection that stops answering is discarded, and the pool still ends` (`pool.totalCount`
sigue en 1). El `git status` solo muestra los dos tests nuevos sin añadir (`?? backend/src/__tests__/pg/...`).

- [ ] **Step 3: Ver que pasan**

```bash
pg18 npm run test:pg 2>&1 | grep -E '✕|^(Tests|Test Suites):'
backend/node_modules/.bin/prettier --check backend/src/__tests__/pg/app.test.ts backend/src/__tests__/pg/dbHealth.test.ts
```

Expected: `Test Suites: 3 passed, 3 total` y `Tests: 27 passed, 27 total`, sin `✕`; Prettier sin avisos.

- [ ] **Step 4: Commit**

```bash
git add backend/src/__tests__/pg/app.test.ts backend/src/__tests__/pg/dbHealth.test.ts
git commit -m "test(api): cuenta y salud contra Postgres real con testDb

Registro, login, perfil, reemplazo de la foto de perfil y borrado de la cuenta,
con la base y UPLOADS_DIR; y una conexión colgada de verdad que se descarta. El
patrón para los tests HTTP de B y C (K-33, spec A 3.6).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 15: Servicio `migrate`, imagen y documentación

**Files:**
- Modify: `docker-compose.yml`, `backend/Dockerfile`, `README.md`, `backend/migrations/README.md` (reescrito)

**Interfaces:**
- Produces: el servicio `migrate` de un solo uso (`node dist/migrate.js`, misma imagen que el backend), del que el
  backend depende con `service_completed_successfully`; Postgres ya no monta `database.sql` en
  `docker-entrypoint-initdb.d`; la imagen lleva `migrations/`.

- [ ] **Step 1: Los cambios**

```diff
diff --git a/docker-compose.yml b/docker-compose.yml
index 3568ae9..875f504 100644
--- a/docker-compose.yml
+++ b/docker-compose.yml
@@ -13,11 +13,10 @@ services:
       POSTGRES_DB: ${DB_NAME:-olympus_scribe}
       TZ: ${TZ:-Europe/Madrid}
       PGTZ: ${TZ:-Europe/Madrid}
-    # Sin ports: solo la red interna de compose llega a Postgres (K-19)
+    # Sin ports: solo la red interna de compose llega a Postgres (K-19). El esquema no lo crea
+    # Postgres al arrancar: lo crea el servicio migrate (K-22).
     volumes:
       - postgres_data:/var/lib/postgresql/data
-      # Fuente única del esquema: el mismo database.sql que se usa en setup manual
-      - ./database.sql:/docker-entrypoint-initdb.d/01_schema.sql:ro
     networks:
       - app
     healthcheck:
@@ -27,6 +26,31 @@ services:
       retries: 5
       start_period: 10s
 
+  # Un solo uso, con la imagen del backend: deja el esquema al día antes de que el backend
+  # arranque (backend/migrations/README.md). Adopta una base sin registro solo si su esquema es
+  # el de 000 a 003.
+  migrate:
+    build:
+      context: ./backend
+      dockerfile: Dockerfile
+    restart: 'no'
+    command: ['node', 'dist/migrate.js']
+    depends_on:
+      postgres:
+        condition: service_healthy
+    environment:
+      NODE_ENV: production
+      DB_HOST: postgres
+      DB_PORT: 5432
+      DB_USER: ${DB_USER:-olympus}
+      DB_PASSWORD: ${DB_PASSWORD:?falta DB_PASSWORD}
+      DB_NAME: ${DB_NAME:-olympus_scribe}
+      DB_SSL: 'false'
+    networks:
+      - app
+    healthcheck:
+      disable: true
+
   backend:
     build:
       context: ./backend
@@ -36,6 +60,8 @@ services:
     depends_on:
       postgres:
         condition: service_healthy
+      migrate:
+        condition: service_completed_successfully
     environment:
       NODE_ENV: production
       PORT: 3001
```

```diff
diff --git a/backend/Dockerfile b/backend/Dockerfile
index 70172b3..ad13b00 100644
--- a/backend/Dockerfile
+++ b/backend/Dockerfile
@@ -17,6 +17,8 @@ ENV NODE_ENV=production
 COPY --from=builder /app/dist ./dist
 COPY --from=builder /app/node_modules ./node_modules
 COPY --from=builder /app/package.json ./
+# Migraciones y manifiesto de adopción para el servicio migrate (node dist/migrate.js, K-22)
+COPY --from=builder /app/migrations ./migrations
 
 # Raíz de los ficheros subidos (K-10): compose monta aquí el volumen uploads_data. Las plantillas
 # de correo van en dist/templates (las copia el postbuild, K-09).
```

````diff
diff --git a/README.md b/README.md
index c786f12..a53612a 100644
--- a/README.md
+++ b/README.md
@@ -73,14 +73,14 @@ Crear `backend/.env` con las variables necesarias (ver sección [Variables de en
 
 ### 3. Inicializar la base de datos
 
-`database.sql` es la **única fuente del esquema** (el mismo archivo que Docker monta y ejecuta). Crea la base de datos y aplica el esquema:
+El esquema lo crea el ejecutor de migraciones de `backend/migrations/` (`000_baseline.sql` es el esquema base). Crea la base de datos y, con `backend/.env` listo, aplica las migraciones:
 
 ```bash
 createdb olympus_scribe
-psql -d olympus_scribe -f database.sql
+cd backend && npm run migrate
 ```
 
-> El archivo no incluye `CREATE DATABASE` (en Docker la crea `POSTGRES_DB`). Los cambios incrementales posteriores al esquema base viven en `backend/migrations/`.
+> Repetir `npm run migrate` no cambia nada: solo aplica lo que no está en la tabla `schema_migrations`. Con Docker lo hace el servicio `migrate`. Cómo funciona y cómo escribir una migración nueva: [`backend/migrations/README.md`](backend/migrations/README.md).
 
 ### 4. Configurar el frontend
 
@@ -182,6 +182,7 @@ REACT_APP_API_URL=http://localhost:3001/api
 ```
 TFG-gestor-notas-Rodrigo-Juanjo/
 ├── backend/
+│   ├── migrations/          # Esquema: 000 (base) en adelante y su manifiesto de adopción
 │   └── src/
 │       ├── config/          # Multer, logger, configuraciones
 │       ├── controllers/     # Lógica de negocio
@@ -218,7 +219,7 @@ TFG-gestor-notas-Rodrigo-Juanjo/
 │   ├── architecture.md      # Arquitectura técnica y decisiones de diseño
 │   ├── documentation.md     # Referencia de la API REST y guía funcional
 │   └── pending-tasks.md     # Tareas pendientes y deuda técnica
-└── database.sql             # Schema PostgreSQL completo
+└── docker-compose.yml       # postgres, migrate, backend y frontend
 ```
 
 ---
````

`backend/migrations/README.md` (reescrito; el de hoy explicaba cómo aplicar 001 a mano y nombraba un rol de base de
datos, spec 3.5):

```markdown
# Migraciones de la base de datos

El esquema de Postgres lo crea y lo pone al día un ejecutor propio (`backend/src/migrate.ts`, sin
dependencias nuevas). Lee los ficheros `NNN_nombre.sql` de este directorio en orden numérico,
aplica los que faltan y anota cada uno en la tabla `schema_migrations` (versión, nombre, sha256 del
fichero y fecha).

## Cómo se ejecuta

- Con Docker: el servicio `migrate` de `docker-compose.yml` corre `node dist/migrate.js` con la
  imagen del backend en cada `docker compose up`, cuando Postgres está sano, y el backend no arranca
  hasta que termina con código 0.
- En desarrollo, con `backend/.env` (las mismas variables `DB_*` que el backend):
  `npm run migrate`.
- Repetirlo no cambia nada: solo se aplica lo que no está en `schema_migrations`.

## Qué hace

1. Toma un cerrojo de Postgres (`pg_advisory_lock`) durante toda la ejecución: si dos ejecutores
   arrancan a la vez, el segundo espera y luego no encuentra nada pendiente.
2. Base vacía: aplica `000_baseline.sql` y anota 000 a 003 en una sola transacción. 001 a 003 son
   las migraciones históricas; su efecto ya está en 000, así que no se ejecutan.
3. Base con tablas y sin `schema_migrations` (la de producción antes del lavado): compara su esquema
   con `baseline-manifest.json` (tablas, aunque no tengan columnas; columnas con tipo, nulidad y
   valor por defecto; restricciones, con sus disparadores internos activos; índices, vistas,
   funciones y disparadores, activos o no; el orden de las columnas no cuenta).
   Si coincide, crea el registro y anota 000 a 003 en una sola transacción, sin ejecutar nada. Si
   no, se detiene, lista lo que falta, sobra o es distinto, y no anota nada: decide una persona.
4. Después aplica 004 en adelante, cada fichero en su propia transacción. Si un fichero falla, no
   queda nada de él y el ejecutor sale con error. Antes de anotar un fichero comprueba que su
   transacción sigue abierta (un valor fijado con `SET LOCAL` al empezar): si el fichero la cerró
   por su cuenta, no lo anota y se detiene.
5. Se detiene con error si el sha256 de una migración ya aplicada cambió, si una versión anotada
   ya no tiene fichero o si hay una pendiente anterior a la última aplicada.

## Cómo escribir una migración nueva

- Un fichero `NNN_nombre.sql` con el número siguiente (`004_...`), nombre en minúsculas con `_`.
- Sin `BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT` ni ningún otro control de transacción: el
  ejecutor envuelve el fichero en su transacción y rechaza, antes de ejecutar nada, cualquier
  fichero que traiga uno en una sentencia de primer nivel, también con comentarios en medio
  (`COMMIT/*x*/;`). Los `BEGIN ... END` de los cuerpos de funciones y bloques `DO` (entre `$$`)
  sí valen.
- Idempotente cuando sea posible (`IF NOT EXISTS`, `IF EXISTS`).
- Nunca se edita una migración ya aplicada: un cambio es un fichero nuevo.
- Su test corre contra Postgres real (`npm run test:pg`, `src/__tests__/pg/`), con una base propia
  creada por `src/__tests__/helpers/testDb.ts`.

## El manifiesto de adopción

`baseline-manifest.json` es el esquema que dejan 000 a 003 aplicadas en limpio. Se genera en una
base temporal del servidor de `DB_*` (hace falta permiso `CREATEDB`), y al generarlo se comprueba
que 001 a 003 no cambian el esquema de 000:

- `npm run migrate:manifest` lo escribe.
- `npm run migrate:manifest:check` comprueba que el fichero versionado sigue siendo el que sale de
  000 a 003; el gate lo ejecuta en cada candidato.

Los cuerpos de las funciones se comparan sin comentarios ni espacios de más: 001 vuelve a crear
`cleanup_expired_tokens()` con comentarios dentro, y una base que pasó por 001 (producción) tiene
ese texto, mientras que una creada desde 000 tiene el de 000.
```

- [ ] **Step 2: Comprobar**

```bash
backend/node_modules/.bin/prettier --check docker-compose.yml
DB_PASSWORD=x JWT_SECRET=y docker compose config --format json \
  | jq -c '[.services.migrate.command, .services.backend.depends_on.migrate.condition, (.services.postgres.volumes | length)]'
grep -rn "database\.sql" README.md docker-compose.yml backend/Dockerfile
j18 npm run test:ci 2>&1 | grep -E '^(Tests|Test Suites):'
```

Expected: Prettier sin avisos; `[["node","dist/migrate.js"],"service_completed_successfully",1]`; el `grep` vacío;
30 suites y 309 tests.

- [ ] **Step 3: Commit**

```bash
git add docker-compose.yml backend/Dockerfile README.md backend/migrations/README.md
git commit -m "feat(compose): servicio migrate antes del backend; fuera el esquema en initdb

La imagen lleva migrations/ y el backend espera a que migrate termine bien.
README y README de migraciones explican el ejecutor y la adopción (K-22, spec
A 4.4).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 16: Aceptación del incremento 4 y entrada en `lavado` (coordinador)

**Files:** ninguno del repo. La evidencia va a `05-impl-a/inc4/<commit>/`, como en la tarea 9. Antes, el
coordinador guarda en `05-impl-a/a2/` el Anexo A (el gate en vigor más los dos pasos de Postgres).

- [ ] **Step 1: Gate con el Anexo A y Postgres**

```bash
E=~/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul
C=$(git rev-parse lavado-a/04-migraciones)
V=$E/05-impl-a/inc4/$(git rev-parse --short=12 $C)
diff $E/lavado-gate/gate-script.sh $E/05-impl-a/a2/gate-script.sh
GATE_SCRIPT=$E/05-impl-a/a2/gate-script.sh bash $E/05-impl-a/a2/gate-run.sh $C $V/gate; echo "gate-run=$?"
docker ps -a --filter name=gate-a2 --format '{{.Names}}'; docker network ls --filter name=gate-a2 --format '{{.Name}}'
```

Expected: el `diff` muestra solo las dos líneas de comentario y las dos de los pasos de Postgres que añade el Anexo A
(si `lavado-gate/gate-script.sh` cambió desde que se escribió el plan, se rehace el Anexo A sobre el nuevo antes de
seguir); 13 líneas `##### exit[...]`, las 11 de antes más `backend: npm run test:pg` y `backend: npm run
migrate:manifest:check`, las dos con 0; `gate-run=0`; y los dos listados vacíos: `gate-run.sh` para su Postgres y
borra su red al salir.

- [ ] **Step 2: Comparar con la última ejecución aceptada de `lavado`** (`gate_compare` de la tarea 9)

```bash
gate_compare $V/gate/node18-run.txt $V/gate/compare.md; echo "gate_compare=$?"
```

Expected, si la última línea es la del incremento 3 (simulación sobre el prototipo), y `gate_compare=0`:

```text
línea base: <evidencia>/05-impl-a/inc3/<commit>/gate/node18-run.txt
| Step | Baseline exit | Candidate exit | Verdict | Notes |
|---|---|---|---|---|
| backend: npm ci | 0 | 0 | ok |  |
| backend: npm run test:ci | 0 | 0 | ok | tests 267 -> 309/309; suites 30, named tests 309 |
| backend: npm run lint | 2 | 2 | ok | same failure as baseline, nothing new in its output |
| backend: npm run typecheck | 0 | 0 | ok |  |
| backend: npm run build | 0 | 0 | ok |  |
| frontend: npm ci | 0 | 0 | ok |  |
| frontend: npm run test:ci | 0 | 0 | ok | tests 100 -> 100/100; suites 15, named tests 0 |
| frontend: npm run typecheck | 2 | 2 | ok | same failure as baseline, nothing new in its output |
| frontend: interim typecheck | 2 | 2 | ok | same failure as baseline, nothing new in its output |
| frontend: npm run build | 1 | 1 | ok | same failure as baseline, nothing new in its output |
| frontend: npm run format:check | 0 | 0 | ok |  |
| backend: npm run test:pg | (new) | 0 | ok | new step, tests 27/27 |
| backend: npm run migrate:manifest:check | (new) | 0 | ok | new step |

VERDICT: acceptable (no new failure)
```

Los dos pasos nuevos salen con 0 (`test:pg` con 27 tests en 3 suites); `test:ci` del backend pasa de 267 a 309 tests
(30 suites). Al aceptar el incremento, el Anexo A pasa a ser el gate en vigor y esos pasos quedan en verde en la
línea base de lo que venga después, de A o de B.

- [ ] **Step 3: Adopción sobre los volúmenes del incremento 3**

Con los volúmenes que dejó la tarea 9 (base creada por `initdb` con `database.sql`, sin registro, y la imagen de nota
que subió la comprobación):

```bash
T=$(mktemp -d "$SCRATCH/stack4.XXXXXX")
git archive --format=tar $C | tar -x -C $T && cp $E/05-impl-a/a2/env-prueba $T/.env
mkdir -p $V/stack && cd $T
p() { docker compose -p olympus-a2 "$@"; }
p up -d --build --wait > $V/stack/adopcion-up.txt 2>&1; echo "up=$?"
p logs migrate 2>&1 | grep '\[migrate\]'
p exec -T postgres psql -U olympus -d olympus_scribe -Atc \
  "SELECT string_agg(version || ' ' || name, ', ' ORDER BY version) FROM schema_migrations"
p exec -T postgres psql -U olympus -d olympus_scribe -Atc "SELECT username FROM users"
NOTE=$(p exec -T backend ls /app/uploads/note-images | head -1)
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:13001/uploads/note-images/$NOTE
p run --rm migrate 2>&1 | grep '\[migrate\]'
```

(`p` es una función y no una variable con la orden: en zsh, `$P` sin comillas no se parte en palabras.)

Expected:

```text
up=0
migrate-1  | [migrate] Esquema existente adoptado: 000 a 003 anotadas como base
migrate-1  | [migrate] Listo (adopted); nuevas: ninguna
000 baseline, 001 add_token_tables, 002 note_groups_fk_index, 003 db_constraints
ana_a2
200
[migrate] Listo (existing); nuevas: ninguna
```

- [ ] **Step 4: Rechazo de un esquema que no coincide**

```bash
p exec -T postgres psql -U olympus -d olympus_scribe -qc "DROP TABLE schema_migrations; CREATE TABLE sobrante ();"
p stop backend frontend > /dev/null 2>&1
p up -d > $V/stack/rechazo-up.txt 2>&1; echo "up=$?"
tail -1 $V/stack/rechazo-up.txt
p logs migrate 2>&1 | tail -2
p ps --format '{{.Service}} {{.State}}'
p down -v
cd -
```

La tabla de más no tiene columnas a propósito: el manifiesto enumera las tablas aparte de sus columnas (decisión 12).

Expected:

```text
up=1
service "migrate" didn't complete successfully: exit 1
migrate-1  | [migrate] El esquema no coincide con 000 a 003; no se adopta ni se anota nada:
migrate-1  |   sobra tabla sobrante
postgres running
```

El backend y el frontend no arrancan (`rechazo-up.txt` dice `not started: condition "service_completed_successfully"
of service "migrate" not met`).

- [ ] **Step 5: Pila nueva desde cero** (Anexos C y E)

```bash
bash $E/05-impl-a/a2/stack-check.sh $T 4 $E/05-impl-a/a2/pixel.png > $V/stack/stack-check.txt 2>&1; echo "stack=$?"
cat $V/stack/stack-check.txt
(cd $T && docker compose -p olympus-a2 down -v)
```

Expected: `stack=0` y 24 líneas `ok` (las 22 del incremento 3 más `migrate: exited 0` y `registro de migraciones:
000,001,002,003`) terminadas en `STACK OK`. La misma `T` del paso 3 sirve: su árbol es el `git archive` de `$C`, y
la pila se levanta otra vez desde cero tras el `down -v` del paso 4.

- [ ] **Step 6: Revisión de Codex** (sesión nueva, solo lectura): cumplimiento de este plan y de la spec 3.1
  (migraciones), 3.6, 3.7 y 4.4 en el diff `lavado..lavado-a/04-migraciones`, con la evidencia de `inc4/`. Dos
  preguntas concretas: el análisis de sentencias frente a la lista de la spec y la normalización de los cuerpos de
  función en el manifiesto ("Respuestas del coordinador", 1).

- [ ] **Step 7: OK de Nix, entrada en `lavado`, línea en `accepted.tsv` y gate nuevo en vigor**

Como el paso 5 de la tarea 9, y el Anexo A pasa a ser el gate en vigor solo si todo lo anterior se hizo:

```bash
if grep -qx 'VERDICT: acceptable (no new failure)' $V/gate/compare.md && grep -qx 'STACK OK' $V/stack/stack-check.txt \
  && git -C .claude/worktrees/lavado merge --ff-only lavado-a/04-migraciones; then
  printf '%s\t%s\t%s\t%s\t%s\n' "$C" A2.inc4 "${V#$E/}/gate/node18-run.txt" "${V#$E/}/gate/gate-script.sh" \
    "$(date -Iseconds)" >> $E/lavado-gate/accepted.tsv
  cp $E/05-impl-a/a2/gate-script.sh $E/lavado-gate/gate-script.sh
  git -C .claude/worktrees/lavado log --oneline -1; tail -n 1 $E/lavado-gate/accepted.tsv
else
  echo "NO ACEPTADO: ni merge, ni línea en accepted.tsv, ni gate nuevo"
fi
```

Desde aquí el gate de cualquier candidato, de A o de B, corre `test:pg` y el manifiesto, así que se lanza con
`gate-run.sh` (Anexo B), que le pone el Postgres en la red.

---

## Incremento 5: correo (`lavado-a/05-correo`)

### Task 17: Rama

**Files:** ninguno del repo.

- [ ] **Step 1: Crear la rama desde `lavado`** (con `SCRATCH` y `j18` de la tarea 1 definidos en la shell)

```bash
cd .claude/worktrees/lavado-a
git switch -c lavado-a/05-correo lavado
j18 npm run test:ci 2>&1 | grep -E '^(Tests|Test Suites):'
```

Expected: `Test Suites: 30 passed, 30 total` y `Tests: 309 passed, 309 total`.

### Task 18: Transporte SMTP configurable y remitente

**Files:**
- Create: `backend/src/services/emailTransport.ts`, `backend/src/__tests__/emailTransport.test.ts`
- Modify: `backend/src/config/env.ts`, `backend/.env.example`

**Interfaces:**
- Consumes: `optionalText` e `intVar` de `config/env.ts`.
- Produces: `validateMailEnv(source?): MailEnv`; las variables `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`,
  `SMTP_PASS` y `MAIL_FROM` en `ENV_KEYS`; `buildTransportOptions(source?)` y `mailFrom(source?)`.

- [ ] **Step 1: Escribir el test**

```ts
import { buildTransportOptions, mailFrom } from '../services/emailTransport';

describe('buildTransportOptions (spec A 3.1)', () => {
  it('keeps the Gmail transport of today when SMTP_HOST is absent', () => {
    expect(
      buildTransportOptions({ EMAIL_USER: 'app@gmail.test', EMAIL_APP_PASSWORD: 'pw' })
    ).toEqual({ service: 'gmail', auth: { user: 'app@gmail.test', pass: 'pw' } });
  });

  it('takes an empty SMTP_HOST as absent', () => {
    expect(buildTransportOptions({ SMTP_HOST: '', EMAIL_USER: 'app@gmail.test' })).toMatchObject({
      service: 'gmail',
    });
  });

  it('uses SMTP_HOST with port 587, no TLS and no auth by default', () => {
    expect(buildTransportOptions({ SMTP_HOST: 'mailpit' })).toEqual({
      host: 'mailpit',
      port: 587,
      secure: false,
    });
  });

  it('uses SMTP_PORT, SMTP_SECURE, SMTP_USER and SMTP_PASS when they are set', () => {
    expect(
      buildTransportOptions({
        SMTP_HOST: 'smtp.example.test',
        SMTP_PORT: '465',
        SMTP_SECURE: 'true',
        SMTP_USER: 'app',
        SMTP_PASS: 'secret',
      })
    ).toEqual({
      host: 'smtp.example.test',
      port: 465,
      secure: true,
      auth: { user: 'app', pass: 'secret' },
    });
  });

  it.each([
    ['SMTP_PORT must be an integer between 1 and 65535', { SMTP_HOST: 'h', SMTP_PORT: 'abc' }],
    ['SMTP_SECURE must be true or false', { SMTP_HOST: 'h', SMTP_SECURE: 'yes' }],
    ['SMTP_USER and SMTP_PASS go together', { SMTP_HOST: 'h', SMTP_USER: 'app' }],
  ])('rejects with "%s"', (message, env) => {
    expect(() => buildTransportOptions(env)).toThrow(message);
  });
});

describe('mailFrom', () => {
  it('prefers MAIL_FROM', () => {
    expect(mailFrom({ MAIL_FROM: 'olympus@example.test', EMAIL_USER: 'app@gmail.test' })).toBe(
      'olympus@example.test'
    );
  });

  it('falls back to EMAIL_USER', () => {
    expect(mailFrom({ EMAIL_USER: 'app@gmail.test' })).toBe('app@gmail.test');
  });

  it('rejects a MAIL_FROM that is not an address', () => {
    expect(() => mailFrom({ MAIL_FROM: 'olympus' })).toThrow('MAIL_FROM must be an email address');
  });
});
```

- [ ] **Step 2: Ver que falla**

```bash
j18 npx jest src/__tests__/emailTransport.test.ts 2>&1 | grep -E 'TS2307' | head -1
```

Expected: `error TS2307: Cannot find module '../services/emailTransport' or its corresponding type declarations.`

- [ ] **Step 3: Las variables del correo y el transporte**

```diff
diff --git a/backend/src/config/env.ts b/backend/src/config/env.ts
index 8dc45b5..0292074 100644
--- a/backend/src/config/env.ts
+++ b/backend/src/config/env.ts
@@ -52,6 +52,21 @@ const dbShape = {
   PG_CONN_TIMEOUT: intVar('PG_CONN_TIMEOUT', 1, 60_000, 2_000),
 };
 
+/** Correo (spec A 3.1): un servidor SMTP propio si hay SMTP_HOST; si no, la cuenta de Gmail. */
+const mailShape = {
+  SMTP_HOST: optionalText(z.string()),
+  SMTP_PORT: intVar('SMTP_PORT', 1, 65535, 587),
+  SMTP_SECURE: z
+    .enum(['true', 'false'], { message: 'SMTP_SECURE must be true or false' })
+    .default('false')
+    .transform(value => value === 'true'),
+  SMTP_USER: optionalText(z.string()),
+  SMTP_PASS: optionalText(z.string()),
+  MAIL_FROM: optionalText(z.string().email('MAIL_FROM must be an email address')),
+  EMAIL_USER: optionalText(z.string()),
+  EMAIL_APP_PASSWORD: optionalText(z.string()),
+};
+
 const envShape = {
   NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
   PORT: intVar('PORT', 1, 65535, 3001),
@@ -66,8 +81,7 @@ const envShape = {
   ALLOWED_ORIGINS: optionalText(z.string()),
   FRONTEND_URL: optionalText(z.string()),
   APP_URL: optionalText(z.string()),
-  EMAIL_USER: optionalText(z.string()),
-  EMAIL_APP_PASSWORD: optionalText(z.string()),
+  ...mailShape,
 };
 
 /** Claves que valida el arranque (las usa el test que compara con backend/.env.example). */
@@ -90,10 +104,22 @@ const checkDbSsl = (env: { DB_SSL: boolean; DB_SSL_CA?: string }, ctx: z.Refinem
   }
 };
 
+const checkSmtpAuth = (env: { SMTP_USER?: string; SMTP_PASS?: string }, ctx: z.RefinementCtx) => {
+  if ((env.SMTP_USER === undefined) !== (env.SMTP_PASS === undefined)) {
+    ctx.addIssue({
+      code: z.ZodIssueCode.custom,
+      path: ['SMTP_USER'],
+      message: 'SMTP_USER and SMTP_PASS go together',
+    });
+  }
+};
+
 const dbEnvSchema = z.object(dbShape).superRefine(checkDbSsl);
+const mailEnvSchema = z.object(mailShape).superRefine(checkSmtpAuth);
 
 const envSchema = z.object(envShape).superRefine((env, ctx) => {
   checkDbSsl(env, ctx);
+  checkSmtpAuth(env, ctx);
   // Una URL de imagen rota no se ve hasta que alguien la abre: en producción, sin API_URL el
   // backend no arranca (spec A 3.1, K-20).
   if (env.NODE_ENV === 'production' && env.API_URL === undefined) {
@@ -107,6 +133,7 @@ const envSchema = z.object(envShape).superRefine((env, ctx) => {
 
 export type AppEnv = z.infer<typeof envSchema>;
 export type DbEnv = z.infer<typeof dbEnvSchema>;
+export type MailEnv = z.infer<typeof mailEnvSchema>;
 
 function parse<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, source: NodeJS.ProcessEnv): T {
   const result = schema.safeParse(source);
@@ -127,6 +154,11 @@ export function validateDbEnv(source: NodeJS.ProcessEnv = process.env): DbEnv {
   return parse(dbEnvSchema, source);
 }
 
+/** Solo las del correo: transporte y remitente. */
+export function validateMailEnv(source: NodeJS.ProcessEnv = process.env): MailEnv {
+  return parse(mailEnvSchema, source);
+}
+
 /** Avisos del arranque que no impiden servir (K-50): fuera de producción y de los tests. */
 export function startupWarnings(env: Pick<AppEnv, 'NODE_ENV'>): string[] {
   if (env.NODE_ENV !== 'development') return [];
```

```ts
import SMTPTransport from 'nodemailer/lib/smtp-transport';
import { validateMailEnv } from '../config/env';

/**
 * Transporte de correo (spec A 3.1). Con SMTP_HOST, un servidor SMTP propio: SMTP_PORT (587 por
 * defecto), SMTP_SECURE (false por defecto) y, si existen, SMTP_USER y SMTP_PASS. Sin SMTP_HOST,
 * el de hoy: Gmail con EMAIL_USER y EMAIL_APP_PASSWORD, así que producción no cambia.
 */
export function buildTransportOptions(
  source: NodeJS.ProcessEnv = process.env
): SMTPTransport.Options {
  const env = validateMailEnv(source);
  if (env.SMTP_HOST) {
    return {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } } : {}),
    };
  }
  return { service: 'gmail', auth: { user: env.EMAIL_USER, pass: env.EMAIL_APP_PASSWORD } };
}

/** Remitente de los correos: MAIL_FROM o, si falta, EMAIL_USER. El contacto llega a EMAIL_USER. */
export function mailFrom(source: NodeJS.ProcessEnv = process.env): string | undefined {
  const env = validateMailEnv(source);
  return env.MAIL_FROM ?? env.EMAIL_USER;
}
```

- [ ] **Step 4: Ver que pasa y que el ejemplo se queda corto**

```bash
j18 npx jest src/__tests__/emailTransport.test.ts 2>&1 | grep -E '^Tests:'
j18 npx jest src/__tests__/config.envExamples.test.ts 2>&1 | grep -E '✕|^Tests:'
```

Expected: `Tests: 10 passed, 10 total`; el test de los ejemplos falla (`Tests: 1 failed, 1 passed, 2 total`, con
`✕ backend/.env.example lists exactly the variables the backend reads`): le faltan `MAIL_FROM`, `SMTP_HOST`,
`SMTP_PASS`, `SMTP_PORT`, `SMTP_SECURE` y `SMTP_USER`.

- [ ] **Step 5: `backend/.env.example`**

```diff
diff --git a/backend/.env.example b/backend/.env.example
index 1815ce5..1b55803 100644
--- a/backend/.env.example
+++ b/backend/.env.example
@@ -45,7 +45,17 @@ FRONTEND_URL=http://localhost:3000
 # URL del frontend: enlaces de los correos (recuperar contraseña, recordatorios).
 APP_URL=http://localhost:3000
 
-# Cuenta de Gmail que envía los correos, con una contraseña de aplicación de Google
+# Correo. Con SMTP_HOST, un servidor SMTP propio: SMTP_PORT (587 por defecto), SMTP_SECURE
+# (true para TLS directo, normalmente con el puerto 465; false por defecto) y SMTP_USER y
+# SMTP_PASS, las dos o ninguna. En local, Mailpit: SMTP_HOST=localhost y SMTP_PORT=1025.
+SMTP_HOST=
+SMTP_PORT=587
+SMTP_SECURE=false
+SMTP_USER=
+SMTP_PASS=
+# Sin SMTP_HOST, la cuenta de Gmail EMAIL_USER con una contraseña de aplicación de Google
 # (https://myaccount.google.com/apppasswords).
 EMAIL_USER=
 EMAIL_APP_PASSWORD=
+# Remitente de los correos. Vacío: EMAIL_USER. El formulario de contacto llega siempre a EMAIL_USER.
+MAIL_FROM=
```

```bash
j18 npx jest 2>&1 | grep -E '^(Tests|Test Suites):'
j18 npx tsc --noEmit; echo tsc=$?
backend/node_modules/.bin/prettier --check backend/src/config/env.ts backend/src/services/emailTransport.ts \
  backend/src/__tests__/emailTransport.test.ts
```

Expected: 31 suites y 319 tests; `tsc=0`; Prettier sin avisos.

- [ ] **Step 6: Commit**

```bash
git add backend/src/config/env.ts backend/src/services/emailTransport.ts \
  backend/src/__tests__/emailTransport.test.ts backend/.env.example
git commit -m "feat(correo): SMTP propio con SMTP_HOST; si no, el Gmail de hoy

SMTP_PORT (587), SMTP_SECURE (false), SMTP_USER y SMTP_PASS juntas, y MAIL_FROM
con EMAIL_USER de reserva, validadas al arrancar (spec A 3.1).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 19: Plantillas al arrancar y transporte perezoso

**Files:**
- Modify: `backend/src/services/emailService.ts`, `backend/src/index.ts`
- Create: `backend/src/__tests__/emailService.templates.test.ts`

**Interfaces:**
- Consumes: `buildTransportOptions` y `mailFrom` (tarea 18).
- Produces: `loadEmailTemplates(dir?)`, que lanza `Plantilla de correo no válida o ausente (<ruta>): <motivo>`;
  `TEMPLATES_DIR`; el módulo ya no lee ficheros ni crea el transporte al importarse; el arranque sale con 1 y
  `[STARTUP] Plantillas de correo` si faltan. Todos los correos salen de `mailFrom()`; el del formulario de contacto
  sigue llegando a `EMAIL_USER` (decisión 18), y un test lo fija.

- [ ] **Step 1: Escribir el test**

```ts
/**
 * Plantillas de correo cargadas al arrancar y no al importar el módulo (spec A 3.1); remitente
 * MAIL_FROM; el formulario de contacto sigue llegando a EMAIL_USER. nodemailer y la base,
 * simulados.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';

const sendMail = jest.fn().mockResolvedValue({ messageId: 'm-1' });
jest.mock('nodemailer', () => ({
  __esModule: true,
  default: { createTransport: jest.fn(() => ({ sendMail })) },
}));
jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
jest.mock('../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

type EmailModule = typeof import('../services/emailService');

/** El módulo recién cargado, con el usuario de la base simulada preparado. */
function freshModule(): EmailModule {
  jest.resetModules();
  const mod: EmailModule = require('../services/emailService');
  const { pool } = require('../database');
  (pool.query as jest.Mock).mockResolvedValue({
    rows: [{ email: 'ana@example.test', username: 'ana' }],
  });
  return mod;
}

const savedMailFrom = process.env.MAIL_FROM;
beforeEach(() => {
  sendMail.mockClear();
  process.env.MAIL_FROM = 'olympus@example.test';
});
afterAll(() => {
  if (savedMailFrom === undefined) delete process.env.MAIL_FROM;
  else process.env.MAIL_FROM = savedMailFrom;
});

describe('email templates', () => {
  it('importing the module reads no template', () => {
    const spy = jest.spyOn(fs, 'readFileSync');
    freshModule();
    expect(spy.mock.calls.filter(([file]) => String(file).includes('templates'))).toEqual([]);
    spy.mockRestore();
  });

  it('a reminder before loadEmailTemplates is not sent', async () => {
    const mod = freshModule();
    await expect(
      mod.emailService.sendReminderEmail('u-1', 'Dentista', '', new Date())
    ).resolves.toBe(false);
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('after loadEmailTemplates the reminder is rendered and sent from MAIL_FROM', async () => {
    const mod = freshModule();
    mod.loadEmailTemplates();
    await expect(
      mod.emailService.sendReminderEmail(
        'u-1',
        'Dentista',
        'Revisión',
        new Date(2026, 11, 8, 10, 30)
      )
    ).resolves.toBe(true);
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: '"Olympus Scribe" <olympus@example.test>',
        to: 'ana@example.test',
        subject: 'Recordatorio: Dentista',
        html: expect.stringContaining('Dentista'),
        text: expect.stringContaining('Dentista'),
      })
    );
  });

  it('fails at load when a template is missing', () => {
    const mod = freshModule();
    expect(() => mod.loadEmailTemplates('/no/such/templates')).toThrow(
      'Plantilla de correo no válida o ausente (/no/such/templates/reminder.ejs)'
    );
  });

  it('fails at load when a template does not compile', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'templates-'));
    fs.writeFileSync(path.join(dir, 'reminder.ejs'), '<p><%= reminder.title </p>');
    fs.writeFileSync(path.join(dir, 'reminder.txt.ejs'), '<%= reminder.title %>');
    const mod = freshModule();
    expect(() => mod.loadEmailTemplates(dir)).toThrow('Plantilla de correo no válida o ausente');
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('contact form', () => {
  it('still goes to EMAIL_USER, whatever MAIL_FROM is; MAIL_FROM is only the sender', async () => {
    const savedUser = process.env.EMAIL_USER;
    process.env.EMAIL_USER = 'buzon@example.test';
    try {
      const mod = freshModule();
      await expect(
        mod.emailService.sendContactEmail('Ana', 'ana@example.test', 'Hola')
      ).resolves.toBe(true);
      expect(sendMail).toHaveBeenCalledWith(
        expect.objectContaining({
          from: '"Formulario de Contacto" <olympus@example.test>',
          to: 'buzon@example.test',
          replyTo: 'ana@example.test',
        })
      );
    } finally {
      if (savedUser === undefined) delete process.env.EMAIL_USER;
      else process.env.EMAIL_USER = savedUser;
    }
  });
});
```

- [ ] **Step 2: Ver que falla**

```bash
j18 npx jest src/__tests__/emailService.templates.test.ts 2>&1 | grep -E 'TS2339' | head -1
```

Expected: `error TS2339: Property 'loadEmailTemplates' does not exist on type 'typeof import("/w/backend/src/services/emailService")'.`

- [ ] **Step 3: Los cambios**

```diff
diff --git a/backend/src/services/emailService.ts b/backend/src/services/emailService.ts
index a1208af..c005fb1 100644
--- a/backend/src/services/emailService.ts
+++ b/backend/src/services/emailService.ts
@@ -1,29 +1,42 @@
-import nodemailer from 'nodemailer';
+import nodemailer, { Transporter } from 'nodemailer';
 import ejs from 'ejs';
 import path from 'path';
 import fs from 'fs';
 import { pool } from '../database';
 import { getPasswordResetUrl } from '../utils/urlHelpers';
 import logger from '../config/logger';
+import { buildTransportOptions, mailFrom } from './emailTransport';
 
-// Configuración del transporte de correo
-const transporter = nodemailer.createTransport({
-  service: 'gmail',
-  auth: {
-    user: process.env.EMAIL_USER,
-    pass: process.env.EMAIL_APP_PASSWORD,
-  },
-});
-
-// Cargar plantillas
-const reminderHtmlTemplate = fs.readFileSync(
-  path.join(__dirname, '../templates/emails/reminder.ejs'),
-  'utf8'
-);
-const reminderTextTemplate = fs.readFileSync(
-  path.join(__dirname, '../templates/emails/reminder.txt.ejs'),
-  'utf8'
-);
+/** Junto al módulo compilado: dist/templates/emails (las copia el postbuild) o src/templates/emails. */
+export const TEMPLATES_DIR = path.join(__dirname, '../templates/emails');
+
+type Render = (data: ejs.Data) => string;
+let reminderTemplates: { html: Render; text: Render } | undefined;
+
+/**
+ * Lee y compila las plantillas de recordatorio. La llama el arranque (index.ts): si faltan o no
+ * compilan, el backend no arranca, en lugar de fallar con el primer correo (spec A 3.1).
+ */
+export function loadEmailTemplates(dir: string = TEMPLATES_DIR): void {
+  const compile = (file: string): Render => {
+    const full = path.join(dir, file);
+    try {
+      return ejs.compile(fs.readFileSync(full, 'utf8'), { filename: full });
+    } catch (error) {
+      const reason = error instanceof Error ? error.message : String(error);
+      throw new Error(`Plantilla de correo no válida o ausente (${full}): ${reason}`);
+    }
+  };
+  reminderTemplates = { html: compile('reminder.ejs'), text: compile('reminder.txt.ejs') };
+}
+
+let transporter: Transporter | undefined;
+
+/** El transporte se crea con el primer correo, con las variables ya cargadas y validadas. */
+function getTransporter(): Transporter {
+  transporter ??= nodemailer.createTransport(buildTransportOptions());
+  return transporter;
+}
 
 export const emailService = {
   // Función existente para recordatorios
@@ -56,12 +69,15 @@ export const emailService = {
       };
 
       // Renderizar plantillas
-      const htmlEmail = ejs.render(reminderHtmlTemplate, {
+      if (!reminderTemplates) {
+        throw new Error('Plantillas de correo sin cargar (loadEmailTemplates)');
+      }
+      const htmlEmail = reminderTemplates.html({
         reminder: reminderData,
         process: { env: process.env },
       });
 
-      const textEmail = ejs.render(reminderTextTemplate, {
+      const textEmail = reminderTemplates.text({
         reminder: reminderData,
         process: { env: process.env },
       });
@@ -71,7 +87,7 @@ export const emailService = {
 
       // Configurar el correo
       const mailOptions = {
-        from: `"Olympus Scribe" <${process.env.EMAIL_USER}>`,
+        from: `"Olympus Scribe" <${mailFrom()}>`,
         to: user.email,
         subject: subject,
         text: textEmail,
@@ -79,7 +95,7 @@ export const emailService = {
       };
 
       // Enviar el correo
-      await transporter.sendMail(mailOptions);
+      await getTransporter().sendMail(mailOptions);
       return true;
     } catch (error) {
       console.error('Error al enviar correo de recordatorio:', error);
@@ -105,17 +121,17 @@ export const emailService = {
         ${safeMessage}
       `;
 
-      // Configurar el correo - enviamos al EMAIL_USER configurado en las variables de entorno
+      // Configurar el correo: sale de MAIL_FROM y llega, como hasta ahora, a EMAIL_USER
       const mailOptions = {
-        from: `"Formulario de Contacto" <${process.env.EMAIL_USER}>`,
-        to: process.env.EMAIL_USER, // Enviar al correo configurado
+        from: `"Formulario de Contacto" <${mailFrom()}>`,
+        to: process.env.EMAIL_USER,
         replyTo: safeEmail, // Para que puedan responder directamente al remitente
         subject: subject,
         text: textBody,
       };
 
       // Enviar el correo
-      await transporter.sendMail(mailOptions);
+      await getTransporter().sendMail(mailOptions);
       return true;
     } catch (error) {
       console.error('Error al enviar correo de contacto:', error);
@@ -165,14 +181,14 @@ export const emailService = {
       `;
 
       const mailOptions = {
-        from: `"Olympus Scribe" <${process.env.EMAIL_USER}>`,
+        from: `"Olympus Scribe" <${mailFrom()}>`,
         to: email,
         subject: subject,
         text: textContent,
         html: htmlContent,
       };
 
-      await transporter.sendMail(mailOptions);
+      await getTransporter().sendMail(mailOptions);
       return true;
     } catch (error) {
       console.error('Error al enviar correo de recuperación:', error);
```

```diff
diff --git a/backend/src/index.ts b/backend/src/index.ts
index d3e4c59..88e00a1 100644
--- a/backend/src/index.ts
+++ b/backend/src/index.ts
@@ -26,6 +26,17 @@ async function main(): Promise<void> {
   const uploadsDir = getUploadsDir();
   ensureUploadDirs(uploadsDir);
 
+  // Plantillas de correo: si faltan o no compilan, se para aquí y no con el primer correo.
+  const { loadEmailTemplates } = await import('./services/emailService');
+  try {
+    loadEmailTemplates();
+  } catch (err) {
+    logger.error('[STARTUP] Plantillas de correo', {
+      error: err instanceof Error ? err.message : err,
+    });
+    process.exit(1);
+  }
+
   const { pool } = await import('./database');
   const { closeWithin, waitForDatabase } = await import('./utils/dbHealth');
   try {
```

- [ ] **Step 4: Ver que pasa**

```bash
j18 npx jest src/__tests__/emailService.templates.test.ts 2>&1 | grep -E '^Tests:'
j18 npx jest 2>&1 | grep -E '^(Tests|Test Suites):'
j18 npx tsc --noEmit; echo tsc=$?
grep -n "process.env.EMAIL" backend/src/services/emailService.ts
backend/node_modules/.bin/prettier --check backend/src/services backend/src/index.ts \
  backend/src/__tests__/emailService.templates.test.ts
```

Expected: `Tests: 6 passed, 6 total`; 32 suites y 325 tests; `tsc=0`; el `grep` da una sola línea, `127:        to:
process.env.EMAIL_USER,` (el destinatario del contacto; ningún remitente lee ya `EMAIL_USER` directamente);
Prettier sin avisos.

- [ ] **Step 5: Commit**

```bash
git add backend/src/services/emailService.ts backend/src/index.ts backend/src/__tests__/emailService.templates.test.ts
git commit -m "fix(correo): las plantillas se cargan al arrancar y el transporte con el primer correo

Si faltan o no compilan, el backend no arranca. Remitente MAIL_FROM o
EMAIL_USER; el formulario de contacto sigue llegando a EMAIL_USER (spec A 3.1).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 20: Compose y `.env.docker.example`

**Files:**
- Modify: `docker-compose.yml`, `.env.docker.example`

**Interfaces:**
- Produces: compose pasa `SMTP_HOST`, `SMTP_PORT` (`587` si falta), `SMTP_SECURE` (`false` si falta), `SMTP_USER`,
  `SMTP_PASS` y `MAIL_FROM` al backend; sin ellas en el `.env`, el backend usa Gmail como hoy.

- [ ] **Step 1: compose primero; el test de los ejemplos falla**

```diff
diff --git a/docker-compose.yml b/docker-compose.yml
index 875f504..9b5a431 100644
--- a/docker-compose.yml
+++ b/docker-compose.yml
@@ -79,6 +79,13 @@ services:
       APP_URL_2: ${APP_URL_2:-}
       ALLOWED_ORIGINS: ${ALLOWED_ORIGINS:-http://localhost}
       APP_URL: ${APP_URL:-http://localhost}
+      # Correo: SMTP propio si hay SMTP_HOST; si no, Gmail con EMAIL_USER (spec A 3.1)
+      SMTP_HOST: ${SMTP_HOST:-}
+      SMTP_PORT: ${SMTP_PORT:-587}
+      SMTP_SECURE: ${SMTP_SECURE:-false}
+      SMTP_USER: ${SMTP_USER:-}
+      SMTP_PASS: ${SMTP_PASS:-}
+      MAIL_FROM: ${MAIL_FROM:-}
       EMAIL_USER: ${EMAIL_USER:-}
       EMAIL_APP_PASSWORD: ${EMAIL_APP_PASSWORD:-}
       # La raíz de los ficheros subidos es el volumen (K-10)
```

```bash
j18 npx jest src/__tests__/config.envExamples.test.ts 2>&1 | grep -E '^Tests:'
```

Expected: `Tests: 1 failed, 1 passed, 2 total` (a `.env.docker.example` le faltan las seis).

- [ ] **Step 2: `.env.docker.example`**

```diff
diff --git a/.env.docker.example b/.env.docker.example
index ef358e3..988ac28 100644
--- a/.env.docker.example
+++ b/.env.docker.example
@@ -24,9 +24,18 @@ ALLOWED_ORIGINS=http://localhost
 # URL pública del frontend: enlaces de los correos (recuperar contraseña, recordatorios).
 APP_URL=http://localhost
 
-# Cuenta de Gmail que envía los correos, con una contraseña de aplicación de Google.
+# Correo. Con SMTP_HOST, un servidor SMTP propio: SMTP_PORT, SMTP_SECURE (true para TLS
+# directo, normalmente con el puerto 465) y SMTP_USER y SMTP_PASS, las dos o ninguna.
+SMTP_HOST=
+SMTP_PORT=587
+SMTP_SECURE=false
+SMTP_USER=
+SMTP_PASS=
+# Sin SMTP_HOST, la cuenta de Gmail EMAIL_USER con una contraseña de aplicación de Google.
 EMAIL_USER=
 EMAIL_APP_PASSWORD=
+# Remitente de los correos. Vacío: EMAIL_USER. El formulario de contacto llega siempre a EMAIL_USER.
+MAIL_FROM=
 
 # URL de la API que el frontend lleva compilada (se fija al construir la imagen).
 REACT_APP_API_URL=http://localhost:3001/api
```

```bash
j18 npm run test:ci 2>&1 | grep -E '^(Tests|Test Suites):'
backend/node_modules/.bin/prettier --check docker-compose.yml
```

Expected: 32 suites y 325 tests; Prettier sin avisos.

- [ ] **Step 3: Commit**

```bash
git add docker-compose.yml .env.docker.example
git commit -m "feat(compose): variables SMTP y MAIL_FROM para el backend

Sin ellas, el correo sale por Gmail como hoy (spec A 3.1).

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 21: Aceptación del incremento 5 y entrada en `lavado` (coordinador)

**Files:** ninguno del repo. La evidencia va a `05-impl-a/inc5/<commit>/`, como en la tarea 9.

- [ ] **Step 1: Gate en vigor (ya con los pasos de Postgres) sobre un `git archive` de la rama**

```bash
E=~/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul
C=$(git rev-parse lavado-a/05-correo)
V=$E/05-impl-a/inc5/$(git rev-parse --short=12 $C)
bash $E/05-impl-a/a2/gate-run.sh $C $V/gate; echo "gate-run=$?"
```

Expected: las mismas 13 líneas `##### exit[...]` que en el incremento 4 y `gate-run=0`.

- [ ] **Step 2: Comparar con la última ejecución aceptada de `lavado`** (`gate_compare` de la tarea 9)

```bash
gate_compare $V/gate/node18-run.txt $V/gate/compare.md; echo "gate_compare=$?"
```

Expected, si la última línea es la del incremento 4 (simulación sobre el prototipo), y `gate_compare=0`:

```text
línea base: <evidencia>/05-impl-a/inc4/<commit>/gate/node18-run.txt
| Step | Baseline exit | Candidate exit | Verdict | Notes |
|---|---|---|---|---|
| backend: npm ci | 0 | 0 | ok |  |
| backend: npm run test:ci | 0 | 0 | ok | tests 309 -> 325/325; suites 32, named tests 325 |
| backend: npm run lint | 2 | 2 | ok | same failure as baseline, nothing new in its output |
| backend: npm run typecheck | 0 | 0 | ok |  |
| backend: npm run build | 0 | 0 | ok |  |
| backend: npm run test:pg | 0 | 0 | ok | tests 27 -> 27/27; suites 3, named tests 27 |
| backend: npm run migrate:manifest:check | 0 | 0 | ok |  |
| frontend: npm ci | 0 | 0 | ok |  |
| frontend: npm run test:ci | 0 | 0 | ok | tests 100 -> 100/100; suites 15, named tests 0 |
| frontend: npm run typecheck | 2 | 2 | ok | same failure as baseline, nothing new in its output |
| frontend: interim typecheck | 2 | 2 | ok | same failure as baseline, nothing new in its output |
| frontend: npm run build | 1 | 1 | ok | same failure as baseline, nothing new in its output |
| frontend: npm run format:check | 0 | 0 | ok |  |

VERDICT: acceptable (no new failure)
```

`test:ci` del backend pasa de 309 a 325 tests (32 suites); `test:pg` sigue con 27 tests en 3 suites.

- [ ] **Step 3: Pila con Mailpit** (Anexos C, D y E, `env-prueba-5`; unos 5 minutos)

```bash
T=$(mktemp -d "$SCRATCH/stack5.XXXXXX")
git archive --format=tar $C | tar -x -C $T && cp $E/05-impl-a/a2/env-prueba-5 $T/.env
mkdir -p $V/stack
docker ps -a --filter name=olympus_scribe --format '{{.Names}}'
bash $E/05-impl-a/a2/stack-check.sh $T 5 $E/05-impl-a/a2/pixel.png > $V/stack/stack-check.txt 2>&1; echo "stack=$?"
cat $V/stack/stack-check.txt
(cd $T && docker compose -p olympus-a2 down -v)
docker image rm olympus-a2-backend olympus-a2-migrate olympus-a2-frontend
```

Expected: el `docker ps` vacío, `stack=0` y 27 líneas `ok` con `STACK OK` (Anexo E). Además de las del incremento 4: el correo
de recuperación sale por SMTP de `MAIL_FROM` a la usuaria; el recordatorio creado a 90 minutos se envía al reiniciar
el backend (las tareas de correo miran al arrancar los recordatorios de entre 1 y 2 horas después) con la hora de
Madrid en el texto; y sin `dist/templates` el backend sale con 1 y `Plantilla de correo no válida o ausente`.

- [ ] **Step 4: Revisión de Codex** (sesión nueva, solo lectura): cumplimiento de este plan y de la spec 3.1
  (correo) en el diff `lavado..lavado-a/05-correo`, con la evidencia de `inc5/`.

- [ ] **Step 5: OK de Nix, entrada en `lavado` y línea en `accepted.tsv`** (la orden del paso 5 de la tarea 9, con
  `lavado-a/05-correo` y `A2.inc5`; `V` ya apunta a la carpeta de este candidato).

---

## Anexo A: `05-impl-a/a2/gate-script.sh` (gate desde el incremento 4)

Es `lavado-gate/gate-script.sh` tal como está al escribir el plan, con sus funciones `step` y `run` y sus nombres de
paso, más dos líneas de comentario y dos pasos del backend contra el Postgres de `GATE_PG_HOST`. Al aceptar el
incremento 4 pasa a ser `lavado-gate/gate-script.sh` (tarea 16, paso 7):

```bash
#!/bin/bash
# Current lavado gate (coordinator). Runs inside node:18 against a git archive of the candidate, as the host user.
# A1's script plus one interim step: "frontend: interim typecheck" runs tsc with the repository's tsconfig, changed only
# where TypeScript 4.9 rejects it (moduleResolution node, no allowImportingTsExtensions), written into the archive copy and removed in the same step, because
# `npm run typecheck` stops at the tsconfig and CRA's build does not report type errors (06-impl-b/pb13). The step fails
# today; compare-gate.py holds its error list (positions normalized) to "may not grow". Remove it when A's toolchain makes
# `npm run typecheck` read the code.
# Plan A2, from increment 4: two more backend steps against PostgreSQL after the backend build. GATE_PG_HOST is a
# postgres:16-alpine on the same Docker network (user, password and database "test"), started by gate-run.sh.
set -o pipefail
step() { echo "##### $1: $2"; (cd /w/$1 && bash -c "$3") > /tmp/out.txt 2>&1; rc=$?; cat /tmp/out.txt; echo "##### exit[$1: $2]=$rc"; }
run() { step "$1" "$2" "$2"; }
export NODE_ENV=test JWT_SECRET=test-jwt-secret-key-for-ci-pipeline-only-32chars DB_HOST=localhost DB_USER=test DB_PASSWORD=test DB_NAME=test
for s in "npm ci" "npm run test:ci" "npm run lint" "npm run typecheck" "npm run build"; do run backend "$s"; done
export DB_HOST="$GATE_PG_HOST"
for s in "npm run test:pg" "npm run migrate:manifest:check"; do run backend "$s"; done
unset NODE_ENV; export CI=true REACT_APP_API_URL=http://localhost:3001/api
for s in "npm ci" "npm run test:ci" "npm run typecheck"; do run frontend "$s"; done
step frontend "interim typecheck" 'node -e '"'"'const c=require("./tsconfig.json");const o=c.compilerOptions;o.moduleResolution="node";delete o.allowImportingTsExtensions;require("fs").writeFileSync("tsconfig.interim.json",JSON.stringify(c,null,2))'"'"'; npx tsc --noEmit --pretty false -p tsconfig.interim.json; rc=$?; rm -f tsconfig.interim.json; exit $rc'
for s in "npm run build" "npm run format:check"; do run frontend "$s"; done
```

## Anexo B: `05-impl-a/a2/gate-run.sh` (lo corre el coordinador desde la copia principal del repo)

```bash
#!/bin/bash
# Gate de un candidato con un Postgres en la red del gate (para test:pg y el manifiesto). Uso, desde el repo:
#   gate-run.sh <commit> <directorio de evidencia nuevo o vacío>
# GATE_SCRIPT cambia el script (por defecto, el gate en vigor, lavado-gate/gate-script.sh de la evidencia).
# Extrae el commit en un directorio temporal nuevo, así que no hereda ficheros de otra ejecución, y lo borra al salir;
# se niega a escribir en un directorio de evidencia con ficheros. Al salir, pase lo que pase, para su Postgres y borra
# su red. Deja en la evidencia candidate.txt, gate-script.sh, start.txt, end.txt, exit.txt y node18-run.txt.
set -eu
C=$1 OUT=$2
E=$HOME/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul
NET=gate-a2-net PG=gate-a2-pg
if [ -n "$(ls -A "$OUT" 2>/dev/null)" ]; then echo "gate-run: $OUT ya tiene ficheros; hace falta uno nuevo" >&2; exit 2; fi
W=$(mktemp -d "${TMPDIR:-/tmp}/gate-a2.XXXXXX")
cleanup() {
  docker stop "$PG" > /dev/null 2>&1 || true
  docker network rm "$NET" > /dev/null 2>&1 || true
  rm -rf "$W"
}
trap cleanup EXIT
trap 'exit 130' INT TERM
mkdir -p "$OUT"
git archive --format=tar "$C" | tar -x -C "$W"
printf 'candidate %s\ntree %s\n' "$(git rev-parse "$C")" "$(git rev-parse "$C^{tree}")" > "$OUT/candidate.txt"
cp "${GATE_SCRIPT:-$E/lavado-gate/gate-script.sh}" "$OUT/gate-script.sh"
docker network create "$NET" > /dev/null
docker run -d --rm --name "$PG" --network "$NET" \
  -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=test postgres:16-alpine > /dev/null
for _ in $(seq 1 30); do docker exec "$PG" pg_isready -h 127.0.0.1 -U test -d test > /dev/null 2>&1 && break; sleep 1; done
date -Iseconds > "$OUT/start.txt"
rc=0
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp --network "$NET" -e GATE_PG_HOST="$PG" -v "$W":/w \
  -v "$OUT/gate-script.sh":/s.sh:ro node:18 bash /s.sh > "$OUT/node18-run.txt" 2>&1 || rc=$?
echo $rc > "$OUT/exit.txt"
date -Iseconds > "$OUT/end.txt"
grep '^##### exit' "$OUT/node18-run.txt"
exit $rc
```

Corre el gate con el usuario del host, como pide el README de `lavado-gate`, y sin `GATE_SCRIPT` usa el gate en
vigor. Cada ejecución extrae el candidato en un directorio temporal nuevo (así una repetición tras un merge no hereda
ficheros que el candidato borró), se niega a escribir en una carpeta de evidencia con ficheros y, al salir por
cualquier camino, para su Postgres, borra su red y borra el directorio temporal. Sale con el código del contenedor del
gate (que es 0 aunque fallen pasos: los juzga `compare-gate.py`) o con el de la orden que falló antes. La simulación
del prototipo dio, en los pasos que fallan, los mismos códigos y ninguna línea nueva frente a la línea base
(resultados esperados de las tareas 9, 16 y 21), y no dejó contenedores, redes ni directorios temporales.

## Anexo C: `05-impl-a/a2/stack-check.sh`

```bash
#!/bin/bash
# Comprobación de la pila (plan A2). Uso: stack-check.sh <árbol nuevo de git archive con .env> <3|4|5> <png>
# Proyecto olympus-a2 y puertos 13001/18080 del .env de prueba, para no chocar con nada. Sale con 1 si algo falla.
# Al salir, pase lo que pase, quita Mailpit y el contenedor de arranque y para la pila sin -v: los volúmenes quedan
# (el incremento 4 adopta los del 3); los borra quien llama, con down -v.
set -u
dir=$1 inc=$2 png=$3
cd "$dir" || exit 2
P=(docker compose -p olympus-a2)
cleanup() {
  docker rm -f a2-mailpit a2-arranque > /dev/null 2>&1
  "${P[@]}" unpause postgres > /dev/null 2>&1
  "${P[@]}" down > /dev/null 2>&1
}
trap cleanup EXIT
trap 'exit 130' INT TERM
API=http://127.0.0.1:13001/api BASE=http://127.0.0.1:13001
H='X-Requested-With: XMLHttpRequest'
fails=0
check() { if [ "$2" = "$3" ]; then echo "ok    $1: $2"; else echo "FALLO $1: '$2' (esperado '$3')"; fails=$((fails+1)); fi; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
health() { "${P[@]}" ps --format '{{.Service}} {{.Health}}' | sort | tr '\n' ' '; }
wait_healthy() { for _ in $(seq 1 60); do [ "$(health)" = "backend healthy frontend healthy postgres healthy " ] && return 0; sleep 2; done; return 1; }

"${P[@]}" up -d --build --wait > ../up.log 2>&1; check "up --build --wait" $? 0
check "servicios" "$(health)" "backend healthy frontend healthy postgres healthy "
if [ "$inc" -ge 4 ]; then
  check "migrate" "$("${P[@]}" ps -a migrate --format '{{.State}} {{.ExitCode}}')" "exited 0"
  check "registro de migraciones" "$("${P[@]}" exec -T postgres psql -U olympus -d olympus_scribe -Atc "SELECT string_agg(version, ',' ORDER BY version) FROM schema_migrations")" "000,001,002,003"
fi
check "postgres sin publicar (K-19)" "$("${P[@]}" ps postgres --format '{{.Ports}}')" "5432/tcp"
check "backend en 127.0.0.1 (K-46)" "$("${P[@]}" ps backend --format '{{.Ports}}')" "127.0.0.1:13001->3001/tcp"
check "frontend en 127.0.0.1 (K-90)" "$("${P[@]}" ps frontend --format '{{.Ports}}')" "127.0.0.1:18080->80/tcp"
check "frontend" "$(code http://127.0.0.1:18080/)" 200
check "TZ del backend" "$("${P[@]}" exec -T backend node -e 'console.log(Intl.DateTimeFormat().resolvedOptions().timeZone)')" "Europe/Madrid"
check "TZ de postgres" "$("${P[@]}" exec -T postgres psql -U olympus -d olympus_scribe -Atc 'SHOW timezone')" "Europe/Madrid"
check "health" "$(code $API/health)" 200

curl -s -o /dev/null -H "$H" -H 'Content-Type: application/json' \
  -d '{"username":"ana_a2","email":"ana_a2@example.test","password":"Prueba123"}' $API/auth/register
TOKEN=$(curl -s -H "$H" -H 'Content-Type: application/json' \
  -d '{"email":"ana_a2@example.test","password":"Prueba123"}' $API/auth/login | jq -r .token)
AUTH="Authorization: Bearer $TOKEN"
NOTE=$(curl -s -H "$H" -H "$AUTH" -F "image=@$png;type=image/png" $API/notes/upload-image | jq -r .data.imageUrl)
check "GET imagen de nota" "$(code $BASE$NOTE)" 200
check "nota en el volumen (K-10)" "$("${P[@]}" exec -T backend ls /app/uploads/note-images/ | grep -c "${NOTE##*/}")" 1
PROFILE=$(curl -s -H "$H" -H "$AUTH" -F "image=@$png;type=image/png" $API/account/upload-profile-image | jq -r .profile_image)
check "URL de perfil con API_URL (K-20)" "${PROFILE%/*}" "$BASE/uploads/profile-images"
check "GET imagen de perfil" "$(code "$PROFILE")" 200
GROUP=$(curl -s -H "$H" -H "$AUTH" -F "image=@$png;type=image/png" \
  $API/user-groups/00000000-0000-0000-0000-000000000000/notes/upload-image | jq -r .data.imageUrl)
check "URL de grupo con API_URL (K-20)" "${GROUP%/*}" "$BASE/uploads/group-note-images"
check "GET imagen de grupo" "$(code "$GROUP")" 200

if [ "$inc" -ge 5 ]; then
  # Mailpit en la red de la pila con el nombre mailpit (SMTP_HOST=mailpit, SMTP_PORT=1025 en .env)
  docker run -d --rm --name a2-mailpit --network olympus-a2_app --network-alias mailpit \
    -p 127.0.0.1:18025:8025 axllent/mailpit:latest > /dev/null
  sleep 3
  MP=http://127.0.0.1:18025/api/v1
  curl -s -o /dev/null -H "$H" -H 'Content-Type: application/json' \
    -d '{"email":"ana_a2@example.test"}' $API/password/request-reset
  sleep 3
  check "correo de recuperación (SMTP)" "$(curl -s $MP/messages | jq -r '.messages[] | select(.Subject | startswith("Recuperación")) | .From.Address + " -> " + .To[0].Address')" \
    "olympus.prueba@example.test -> ana_a2@example.test"
  WHEN=$(( $(date +%s) + 90*60 ))
  curl -s -o /dev/null -H "$H" -H "$AUTH" -H 'Content-Type: application/json' \
    -d "{\"title\":\"Prueba A2\",\"dateTime\":\"$(date -u -d @$WHEN +%Y-%m-%dT%H:%M:%S.000Z)\",\"hasTime\":true,\"sendEmail\":true,\"statusId\":1}" $API/reminders
  "${P[@]}" restart backend > /dev/null 2>&1
  wait_healthy; sleep 3
  ID=$(curl -s $MP/messages | jq -r '.messages[] | select(.Subject == "Recordatorio: Prueba A2") | .ID')
  check "recordatorio al arrancar, hora de Madrid" "$(curl -s $MP/message/$ID | jq -r .Text | grep -o 'HORA: [0-9:]*')" \
    "HORA: $(TZ=Europe/Madrid date -d @$WHEN +%H:%M)"
  docker rm -f a2-mailpit > /dev/null
  check "sin plantillas no arranca" "$("${P[@]}" run --rm --no-deps --entrypoint sh backend -c 'mv dist/templates dist/sin-plantillas; node dist/index.js; echo "salida=$?"' 2>&1 | grep -o 'Plantilla de correo no válida o ausente\|salida=[0-9]*' | sort -u | tr '\n' ' ')" \
    "Plantilla de correo no válida o ausente salida=1 "
fi

"${P[@]}" up -d --force-recreate --wait backend > /dev/null 2>&1
check "imagen tras recrear el backend" "$(code $BASE$NOTE)" 200

# Base colgada, no parada: Postgres congelado acepta la conexión TCP y no contesta (K-21, spec A 3.1)
"${P[@]}" pause postgres > /dev/null 2>&1
check "health con la base colgada (K-21)" "$(curl -s -m 10 -w ' %{http_code}' $API/health | sed 's/"timestamp":"[^"]*"//')" '{"status":"degraded",} 503'
t0=$(date +%s)
out=$(timeout 150 "${P[@]}" run --rm --no-deps --name a2-arranque backend 2>&1); rc=$?
check "arranque con la base colgada: sale con 1" "$rc $(grep -c 'Sin base de datos, el backend no arranca' <<< "$out")" "1 1"
echo "      (salió a los $(( $(date +%s) - t0 )) s; 124 sería el timeout de 150 s)"
"${P[@]}" unpause postgres > /dev/null 2>&1
check "health tras volver la base" "$(code $API/health)" 200
wait_healthy; check "recuperación con la base de vuelta" "$(health)" "backend healthy frontend healthy postgres healthy "

check "sin API_URL no arranca (K-20)" "$("${P[@]}" run --rm --no-deps -e API_URL= backend 2>&1 | grep -c 'API_URL is required in production')" 1
check "sin JWT_SECRET compose se niega" "$(JWT_SECRET= "${P[@]}" config 2>&1 | grep -c 'falta JWT_SECRET')" 1

if [ $fails -eq 0 ]; then echo "STACK OK"; else echo "STACK: $fails fallos"; exit 1; fi
```

`pixel.png` es un PNG de 1x1:
`printf '%s' 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' | base64 -d > $E/05-impl-a/a2/pixel.png`.

## Anexo D: `.env` de prueba (valores inventados)

`05-impl-a/a2/env-prueba` (incrementos 3 y 4):

```text
DB_USER=olympus
DB_PASSWORD=prueba-db-a2-no-real
DB_NAME=olympus_scribe
JWT_SECRET=prueba-jwt-a2-no-real-0123456789abcdef0123456789
API_URL=http://127.0.0.1:13001/api
APP_URL_2=
ALLOWED_ORIGINS=http://127.0.0.1:18080
APP_URL=http://127.0.0.1:18080
EMAIL_USER=olympus.prueba@example.test
EMAIL_APP_PASSWORD=no-es-real
REACT_APP_API_URL=http://127.0.0.1:13001/api
BACKEND_BIND=127.0.0.1
BACKEND_PORT=13001
FRONTEND_BIND=127.0.0.1
FRONTEND_PORT=18080
TZ=Europe/Madrid
```

`05-impl-a/a2/env-prueba-5` (incremento 5): lo mismo más tres líneas.

```text
SMTP_HOST=mailpit
SMTP_PORT=1025
MAIL_FROM=olympus.prueba@example.test
```

## Anexo E: salida esperada de la pila

Incremento 3 (prototipo):

```text
ok    up --build --wait: 0
ok    servicios: backend healthy frontend healthy postgres healthy 
ok    postgres sin publicar (K-19): 5432/tcp
ok    backend en 127.0.0.1 (K-46): 127.0.0.1:13001->3001/tcp
ok    frontend en 127.0.0.1 (K-90): 127.0.0.1:18080->80/tcp
ok    frontend: 200
ok    TZ del backend: Europe/Madrid
ok    TZ de postgres: Europe/Madrid
ok    health: 200
ok    GET imagen de nota: 200
ok    nota en el volumen (K-10): 1
ok    URL de perfil con API_URL (K-20): http://127.0.0.1:13001/uploads/profile-images
ok    GET imagen de perfil: 200
ok    URL de grupo con API_URL (K-20): http://127.0.0.1:13001/uploads/group-note-images
ok    GET imagen de grupo: 200
ok    imagen tras recrear el backend: 200
ok    health con la base colgada (K-21): {"status":"degraded",} 503
ok    arranque con la base colgada: sale con 1: 1 1
      (salió a los 38 s; 124 sería el timeout de 150 s)
ok    health tras volver la base: 200
ok    recuperación con la base de vuelta: backend healthy frontend healthy postgres healthy 
ok    sin API_URL no arranca (K-20): 1
ok    sin JWT_SECRET compose se niega: 1
STACK OK
```

Incremento 4 (prototipo, pila nueva):

```text
ok    up --build --wait: 0
ok    servicios: backend healthy frontend healthy postgres healthy 
ok    migrate: exited 0
ok    registro de migraciones: 000,001,002,003
ok    postgres sin publicar (K-19): 5432/tcp
ok    backend en 127.0.0.1 (K-46): 127.0.0.1:13001->3001/tcp
ok    frontend en 127.0.0.1 (K-90): 127.0.0.1:18080->80/tcp
ok    frontend: 200
ok    TZ del backend: Europe/Madrid
ok    TZ de postgres: Europe/Madrid
ok    health: 200
ok    GET imagen de nota: 200
ok    nota en el volumen (K-10): 1
ok    URL de perfil con API_URL (K-20): http://127.0.0.1:13001/uploads/profile-images
ok    GET imagen de perfil: 200
ok    URL de grupo con API_URL (K-20): http://127.0.0.1:13001/uploads/group-note-images
ok    GET imagen de grupo: 200
ok    imagen tras recrear el backend: 200
ok    health con la base colgada (K-21): {"status":"degraded",} 503
ok    arranque con la base colgada: sale con 1: 1 1
      (salió a los 38 s; 124 sería el timeout de 150 s)
ok    health tras volver la base: 200
ok    recuperación con la base de vuelta: backend healthy frontend healthy postgres healthy 
ok    sin API_URL no arranca (K-20): 1
ok    sin JWT_SECRET compose se niega: 1
STACK OK
```

Incremento 5 (prototipo). La hora del recordatorio depende del momento de la prueba:

```text
ok    up --build --wait: 0
ok    servicios: backend healthy frontend healthy postgres healthy 
ok    migrate: exited 0
ok    registro de migraciones: 000,001,002,003
ok    postgres sin publicar (K-19): 5432/tcp
ok    backend en 127.0.0.1 (K-46): 127.0.0.1:13001->3001/tcp
ok    frontend en 127.0.0.1 (K-90): 127.0.0.1:18080->80/tcp
ok    frontend: 200
ok    TZ del backend: Europe/Madrid
ok    TZ de postgres: Europe/Madrid
ok    health: 200
ok    GET imagen de nota: 200
ok    nota en el volumen (K-10): 1
ok    URL de perfil con API_URL (K-20): http://127.0.0.1:13001/uploads/profile-images
ok    GET imagen de perfil: 200
ok    URL de grupo con API_URL (K-20): http://127.0.0.1:13001/uploads/group-note-images
ok    GET imagen de grupo: 200
ok    correo de recuperación (SMTP): olympus.prueba@example.test -> ana_a2@example.test
ok    recordatorio al arrancar, hora de Madrid: HORA: 14:10
ok    sin plantillas no arranca: Plantilla de correo no válida o ausente salida=1 
ok    imagen tras recrear el backend: 200
ok    health con la base colgada (K-21): {"status":"degraded",} 503
ok    arranque con la base colgada: sale con 1: 1 1
      (salió a los 38 s; 124 sería el timeout de 150 s)
ok    health tras volver la base: 200
ok    recuperación con la base de vuelta: backend healthy frontend healthy postgres healthy 
ok    sin API_URL no arranca (K-20): 1
ok    sin JWT_SECRET compose se niega: 1
STACK OK
```

---

## Respuestas del coordinador

Las cuatro preguntas del borrador, con lo que decidió el coordinador. Él mismo corrigió la spec A (3.1, 4.2 y 4.3) y
`04-design-a/schema-comparison.md` (v3); el cambio de la spec está sin commit en `.claude/worktrees/lavado` y entra en
`lavado` con este plan.

1. **Cuerpos de función en el manifiesto: aceptado.** 001 vuelve a crear `cleanup_expired_tokens()` con comentarios
   dentro del cuerpo, y producción guarda ese texto (lo comprobó el coordinador en `04-design-a/prod-schema.sql:43`).
   La spec 3.1 ya dice que tras 000 no cambian tablas, columnas, restricciones, índices, vistas ni disparadores, pero
   sí el texto de esa función, y que las funciones se comparan con los cuerpos sin comentarios ni espacios de más.
   Condición: el normalizador deja intactos `--` y `/*` dentro de cadenas, identificadores entre comillas y cadenas
   entre dólares, con un test de un cuerpo de función. Está en las tareas 11 (unitario) y 13 (contra Postgres).
2. **Registro de 000 a 003: aceptado tal como está.** Cada versión se anota con el nombre y el sha256 de su fichero,
   y el log de `migrate` dice si aplicó 000 o adoptó el esquema. La spec (3.1, 4.2 y 4.3) ya lo dice así, en lugar de
   "como `baseline`".
3. **Puertos y Caddy en la comprobación previa de producción: aceptado.** El coordinador lo puso en la spec 4.3,
   paso 1. Nada para este plan.
4. **`POST /api/groups/notes/upload-image` (`noteGroupRoutes.ts:22-27`), que responde con una URL que da 404: para
   B.** Su tarea 1.2 ya cambia ese alias por un 400.

## Revisión de Codex del borrador v2: qué cambia en v3

Cada hallazgo se reprodujo en el prototipo v2 (`5c37d67`) antes de cambiar nada, y se arregló con el test primero:

1. **Análisis léxico (P1).** Reproducido: `findTransactionControl` devolvía `[]` para `COMMIT/*x*/;`, `COMMIT--x`
   con LF y `;`, y `PREPARE/*x*/TRANSACTION 'x';`; y dos cuerpos que solo difieren detrás de un comentario terminado
   en CR tenían la misma forma normal. En `postgres:16-alpine`, `COMMIT/*x*/` confirma la transacción y `--` acaba en
   CR (`SELECT 1 -- c`, CR, `+ 41` da 42). Cambio: tarea 11 (palabras sacadas de los tokens; `--` hasta LF o CR; el
   normalizador ya usaba `tokenize`, así que el arreglo vale para los dos), seis tests unitarios nuevos y, en la tarea
   13, uno contra Postgres que rechaza `COMMIT/*fin*/;` sin anotar ni crear nada.
2. **Marcador después de anotar (P1).** Reproducido a través del ejecutor, con el análisis simulado vacío: un 004 con
   `COMMIT` quedaba anotado y un 000 con `COMMIT` dejaba el registro con 000 a 003. Cambio: tarea 13 (se ejecuta el
   fichero, se mira el marcador y solo después se crea el registro y se anota); dos tests a través de
   `runMigrations` sustituyen al que llamaba a `assertMarker` suelto, que deja de exportarse.
3. **Manifiesto (P1).** Reproducido: se adoptaba una base con `notes.update_notes_updated_at` desactivado, con
   `DISABLE TRIGGER ALL` en `note_groups` o con una tabla de más sin columnas. Cambio: tareas 12 y 13 (`tgenabled`,
   los disparadores internos en su restricción y las tablas enumeradas aparte); tres tests con el rechazo por nombre
   y sin registro, y el de orden de columnas mueve a la vez las dos diferencias de producción (`notes` y
   `note_groups`). El manifiesto versionado no cambia: con todo activo, las definiciones son las mismas.
4. **Arranque acotado (P2).** Reproducido con un Pool de pg real detrás de un proxy que deja de pasar datos: tras tres
   intentos quedaban 3 conexiones fuera y `pool.end()` seguía esperando a los 5 s; con v3, el pool cierra. Cambio:
   tareas 4 y 6 (la conexión que no contesta se descarta; `closeWithin` de 5 s antes de `process.exit(1)`); tests
   unitarios, el de Postgres de la tarea 14 y la pila con Postgres congelado (`docker compose pause`), no parado.
5. **Directorios reutilizados (P1).** Reproducido: extraer el incremento 3 y después el 4 en el mismo directorio deja
   `database.sql`, que el 4 borra. Cambio: Anexo B (directorio temporal propio y carpeta de evidencia vacía), pila en
   un `mktemp -d`, una carpeta de evidencia por candidato (tareas 9, 16 y 21).
6. **Fallos que no paran (P2).** Reproducido: `gate_compare` con un veredicto `REJECTED` devolvía 0 en bash y en zsh,
   y la última línea de la pila devolvía 0 después de `STACK: 1 fallos`. Cambio: `gate_compare` devuelve el código
   del comparador; `stack-check.sh` sale con 1; el último paso de las tareas 9, 16 y 21 comprueba `compare.md` y
   `stack-check.txt` antes del merge, de la línea en `accepted.tsv` y del gate nuevo; `trap` en `gate-run.sh`, en
   `pg18` (tarea 10, sustituye al Postgres de desarrollo de larga vida) y en `stack-check.sh` (Mailpit, el contenedor
   de arranque, la pausa de Postgres y `down` sin `-v`, que deja los volúmenes del incremento 3).
7. **Rutas de cuenta contra Postgres (P2).** Reproducido: ningún test de `pg/` pasaba por la foto de perfil ni por el
   borrado de la cuenta. Cambio: tarea 14, dos tests que miran la base y `UPLOADS_DIR`; quitando del controlador el
   borrado del fichero, fallan los dos.
8. **Destinatario del contacto (P2).** Reproducido: con `MAIL_FROM`, el contacto llegaba a `MAIL_FROM`. Cambio:
   decisión 18 sustituida (sigue llegando a `EMAIL_USER`) y un test del destinatario en la tarea 19.

Lo que podía esperar, también hecho: el `SCRATCH` de la tarea 1 es una orden (`mktemp -d`) y `createTestDb` borra su
base si la migración falla antes de devolver el manejador. Dos cosas más, encontradas al ensayar v3 en zsh (la shell
de Claude Code): `j18` pasaba `${J18_NET:+--network "$J18_NET"}`, que zsh no parte en dos palabras (ahora
`--network=`), y la tarea 16 usaba `$P` con la orden de compose, que zsh tampoco parte (ahora una función `p`). Las
notas de Codex sobre B están en las restricciones globales, con los ficheros compartidos.

## Revisión de Codex del borrador v3: qué cambia en v4

Codex dio por resueltos siete de los ocho hallazgos; del primero quedaba un caso, las cadenas continuadas. Se comprobó
primero en PostgreSQL 16.16 (`postgres:16-alpine`, la imagen de la pila, con `standard_conforming_strings` en `on`) y
después en el prototipo v3 (`e3bb0aa`), y se arregló con el test primero:

1. **La premisa, en PostgreSQL.** Una cadena seguida de otra, con solo espacios, tabuladores, saltos de página y
   comentarios `--` entre las dos y al menos un salto de línea, es una sola cadena, y la segunda parte se lee con las
   reglas de la primera (`quotecontinue` en `scan.l`). `E'hello'`, salto de línea, `'\'world'` da `hello'world`,
   también con un `--` antes del salto, en una línea propia o terminado en CR; con un `/* */` entre las dos o sin
   salto de línea, es un error de sintaxis. `'a'`, salto de línea, `'\'` da `a\`; `'a'`, salto de línea, `E'b'` es un
   error. `U&`, `B` y `X` también continúan; los cuerpos entre dólares y los identificadores entre comillas, no.
   `BEGIN; SELECT E'a'`, salto de línea, `'\'; COMMIT; --' AS v; ROLLBACK` devuelve `a'; COMMIT; --` y el `ROLLBACK`
   encuentra la transacción abierta. El primer ejemplo de Codex confirma la tabla (el `ROLLBACK` de después avisa de
   que no hay transacción, y la tabla existe), y las dos funciones de su segundo ejemplo devuelven textos distintos
   (`f1() = f2()` es falso).
2. **Reproducido en v3 (P1).** Con los tests nuevos sobre el código de v3 fallan 4 de los 39 unitarios (los dos
   rechazos de una `E'...'` continuada, la aceptación de un `COMMIT` dentro de una y la forma normal) y 2 de los 22 de
   `pg/migrate.test.ts`: el error era el del marcador, que se mira después de ejecutar el 005 ("005_own_tx.sql cerró
   la transacción por su cuenta"), no el del análisis. v2 tiene el mismo fallo.
3. **Cambio: tarea 11.** `continuation` sigue una cadena `'...'` como `quotecontinue`, y `endOfQuoted` lee la parte
   siguiente con las reglas de la primera: una cadena continuada es un solo token para el análisis y para la forma
   normal. Siete tests unitarios nuevos (cinco rechazos, una aceptación y uno de forma normal, Step 5) y, en la tarea
   13, dos casos más del test que rechaza un fichero con control de transacción propio antes de ejecutar nada: con el
   004 y el 005 pendientes y el `COMMIT` del 005 detrás de una `E'...'` continuada (también tras un comentario `--`),
   el error nombra el 005, el registro sigue con 000 a 003 y no existe ni la tabla del 004 ni la del 005. Con el
   cambio pasan 39 de 39 y 22 de 22.
4. **El ejecutor no cambia.** Ya analizaba todos los ficheros que va a ejecutar antes de ejecutar ninguno (decisión
   14); lo que fallaba era la lectura léxica. Al adoptar, anota 000 a 003 sin ejecutar nada y después analiza los
   pendientes, también antes de ejecutar ninguno.
5. **Lo que cuesta.** La forma normal deja entera una cadena continuada, con lo que haya entre sus partes: dos cuerpos
   que solo difieren en un comentario ahí dan formas distintas, una diferencia de más y nunca una igualdad de más. 000
   a 003 no tienen cadenas continuadas: el manifiesto versionado no cambia y `migrate:manifest:check` sale con 0 en
   los dos gates.
6. **Límites que ya estaban.** La lectura supone `standard_conforming_strings` en `on`, el valor por defecto y el de
   la pila. Tampoco sigue a PostgreSQL en dos entradas: \v o el espacio duro (U+00A0) fuera de las cadenas, que `\s`
   de JavaScript toma por espacio, y un `''` dentro de `B'...'` o `X'...'`. En los casos probados, PostgreSQL 16 da un
   error de sintaxis. Ninguno es de v4 y ninguno cambia.
7. **Lo que podía esperar.** Los `trap` con nombres fijos de Docker (líneas 2317 a 2319 y 5481 a 5492 de v3) siguen
   igual: Codex los deja para después con el flujo en serie que el plan manda, y v4 se limita al hallazgo que había
   que arreglar.
8. **Gates y pila.** Gate del Anexo B con el script del Anexo A sobre las cabezas de los incrementos 4 y 5 de v4,
   comparado como en v3 y con `--must-pass` en cada paso verde de su línea base: el 4, con `test:ci` 30 suites y 309
   tests y `test:pg` 27 de 27; el 5, con 32 y 325, y 27 de 27; los dos, `acceptable`. El incremento 3 no cambia. La
   pila del Anexo C no se repitió: v4 no cambia `runner.ts`, `migrate.ts`, compose ni los Dockerfiles, pero el
   servicio `migrate` usa `sqlStatements.ts`, así que su orden (`node dist/migrate.js`) se probó con la imagen de v4:
   base vacía, la misma otra vez, esquema adoptado, y un 004 pendiente con una `E'...'` continuada tras un comentario
   `--` y un `COMMIT`, con un 005 detrás: salida 1, el registro en 000 a 003 y ni la tabla del 004 ni la del 005.
