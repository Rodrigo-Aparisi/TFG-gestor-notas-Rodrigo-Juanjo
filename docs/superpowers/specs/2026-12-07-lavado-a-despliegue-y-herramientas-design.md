# Lavado de Olympus Scribe, subproyecto A: despliegue y cadena de herramientas (diseño)

- Fecha: 2026-12-07. Item: I-0493. Bead padre: `olympus-1lv`.
- Responsable y diseño: Claude. Revisor: Codex (sesión nueva, cumplimiento y calidad).
- Estado: diseño aprobado por Nix sección a sección (`decisions.json`: `subproject_order`, `roles_a_b`,
  `frontend_vite`, `db_tls`, `line_endings_lf`, `prod_schema_only_dump`, `design_a_section1` a `design_a_section4`,
  de 20:05 a 20:23 +01:00). Versión r3: incorpora las tres revisiones de Codex (`04-design-a/codex-review/turn-0001` a `turn-0003`,
  cambios pedidos); lo que cambia respecto a lo aprobado está en la sección 8 y necesita el visto bueno de Nix.
- Base: rama `rodrigo` en f937880, más el hotfix de producción (`hotfix/produccion-2026-12-07`, candidato final
  71aeb83 de la ronda 4) cuando entre en `rodrigo`.
- Fuentes: `01-audit/catalogue.md` (v3), `01-audit/claude/deploy.md`, `01-audit/codex/turn-0001/reply.md`,
  `01-audit/live/live-findings.md` (v2), `04-design-a/schema-comparison.md` (v2).

## 1. Objetivo y criterio de éxito

Que el repositorio, sin ficheros añadidos a mano, se construya, arranque, pase su gate completo en local y en CI, y se
despliegue en la VM de Oracle sin `docker-compose.override.yml`, con el `.env` que ya hay en el servidor (si le falta
una clave, Nix la añade antes; 4.3).

Se da por cumplido cuando:
1. `scripts/gate.sh` pasa entero en local y en GitHub Actions: backend `lint`, `typecheck`, `test:ci` y `build`;
   frontend `lint`, `typecheck`, `test:ci`, `build` y `format:check`; ningún paso con `CI=false` ni errores tolerados.
2. `docker compose up -d --build` desde un `git archive` con un `.env` de prueba deja sanos los tres servicios de larga
   duración (`postgres`, `backend`, `frontend`), con los servicios de un solo uso (`uploads-perms`, `migrate`)
   terminados con código 0, y los tests de Playwright de `e2e/` pasan (lista en 3.4).
3. El ensayo de 4.2 sale bien: despliegue sobre los volúmenes de f937880 con datos de prueba, sin pérdidas; la
   restauración desde la copia funciona; y la vuelta atrás al ejecutable y override anteriores funciona.
4. Producción corre el commit de A sin override (4.3), con el OK de Nix.

## 2. Fuera de alcance

- Todo lo de B (privacidad y seguridad), C (fiabilidad), D (aspecto, UX, accesibilidad y textos) y E (funciones).
  Las filas del catálogo que no figuran en 3.6 son de otros subproyectos.
- zod 4 (pasa a B), Express 5, React 19 y Tailwind fuera de su versión actual.
- Caddy de producción, el `.env` del servidor y el cambio de dominio (I-0491, del deep chat de Cedalion). El Caddy de
  prueba de `e2e/` (3.4) sí es de A.
- Construir imágenes en CI y publicarlas en un registro: la VM sigue construyendo.
- Reescribir el historial de Git.

## 3. Diseño

### 3.1 Arranque y configuración (sección 1, aprobada 20:17:04)

Los cinco fallos que hoy tapa el override se arreglan en el repo:

| Fallo (override hoy) | Arreglo en el repo | Catálogo |
|---|---|---|
| El Dockerfile copia `/app/templates`, que no existe; `tsc` no emite los `.ejs` | El build copia `src/templates` a `dist/templates` (paso `postbuild` o `COPY` del árbol fuente); `emailService` resuelve las plantillas desde el directorio del módulo compilado | K-09 |
| Los ficheros subidos van a `/app/dist/uploads` y el volumen está en `/app/uploads` | Una sola ruta, `UPLOADS_DIR` (por defecto `/app/uploads` en el contenedor y `./uploads` en desarrollo), usada por multer, el servidor de estáticos y el borrado | K-10 |
| Compose no pasa `API_URL`, y sin ella las URLs nuevas de imágenes de perfil y de grupo apuntan a `localhost` (`urlHelpers.ts:27`) | Compose pasa `API_URL` y `APP_URL_2`. En producción el backend se niega a arrancar si `API_URL` falta o no es una URL absoluta: un aviso dejaría pasar URLs rotas. Antes de desplegar se comprueba que el `.env` del servidor la tiene (4.3) | K-20 |
| `NODE_ENV=production` obliga a TLS contra un Postgres sin TLS | `DB_SSL` (`false` por defecto; `true` exige `rejectUnauthorized`, con `DB_SSL_CA` opcional). Producción corre sin TLS dentro de la red interna de compose | K-11 |
| El healthcheck del frontend usa `localhost` (::1) | Usa `127.0.0.1` | K-53 |

El override también fija la zona horaria, y A la conserva: compose pone `TZ` en `postgres` y `backend` y `PGTZ` en
`postgres`, con `${TZ:-Europe/Madrid}`. Sin ella las horas de los recordatorios cambiarían.

Compose endurecido:
- Postgres no se publica al host (sin `ports`); solo la red interna de compose lo ve (K-19).
- Sin valores de reserva para secretos: `${DB_PASSWORD:?falta DB_PASSWORD}` y `${JWT_SECRET:?falta JWT_SECRET}`.
  Compose se niega a arrancar si faltan.
- El backend arranca cuando Postgres está sano (`depends_on: condition: service_healthy`) y cuando `uploads-perms` y
  `migrate` han terminado bien (`condition: service_completed_successfully`).
- `uploads-perms`: servicio de un solo uso con la imagen del backend y `user: "0:0"` que deja el volumen de ficheros
  subidos en manos del usuario `node` (`chown -R node:node` sobre `UPLOADS_DIR`). El backend pasa a correr como
  `node` (3.5) y los ficheros que ya hay son de root. Es idempotente; corre y termina bien antes de que el backend
  sirva en cada `docker compose up` (no en un simple reinicio del contenedor del backend) y siempre después de
  restaurar el volumen.
- Puertos del backend y del frontend ligados a `127.0.0.1` por defecto (`BACKEND_BIND`, `FRONTEND_BIND`), como en
  la VM, donde solo Caddy escucha fuera.
- `name: olympus-scribe` en compose, el nombre de proyecto que la VM tiene hoy por su directorio (se comprueba en
  4.3, paso 1; si no coincide, el corte no sigue), para que los volúmenes sean los mismos aunque cambie el
  directorio.
- `.dockerignore` en backend y frontend (`node_modules`, `.env*`, `coverage`, `dist`/`build`).

Salud real (K-21): `/api/health` hace `SELECT 1` con un tiempo límite corto y devuelve 503 con
`{"status":"degraded"}` si falla; el arranque termina con error si la base de datos no responde tras los reintentos.
`/api/health` sigue fuera del limitador.

Migraciones (K-22):
- Ejecutor propio en `backend/src/migrate.ts` (compilado a `dist/migrate.js`), sin dependencias nuevas. Lee
  `backend/migrations/NNN_nombre.sql` en orden numérico; el Dockerfile copia `migrations/` a la imagen de ejecución.
- Se conecta con las mismas variables que el pool de la app (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`,
  `DB_NAME`, `DB_SSL`; `database.ts`), también en CI. No hay `DATABASE_URL`.
- Tabla `schema_migrations (version text primary key, name text, checksum text, applied_at timestamptz)`.
- Toma `pg_advisory_lock` durante toda la ejecución. Envuelve cada fichero en su propia transacción; si un fichero
  falla, no queda nada de él y el ejecutor sale con error. Anota el sha256 de cada fichero; si el de una migración ya
  aplicada cambia, se detiene con error.
- Desde 004, ningún fichero lleva control de transacción propio. Antes de ejecutar un fichero, el ejecutor lo parte
  en sentencias de primer nivel respetando comentarios (`--` y `/* */`), cadenas, identificadores entre comillas y
  cuerpos entre `$$` o `$etiqueta$`, y rechaza el fichero si alguna sentencia empieza por `BEGIN`, `START`, `COMMIT`,
  `END`, `ROLLBACK`, `ABORT`, `SAVEPOINT`, `RELEASE` o `PREPARE TRANSACTION`, con o sin `WORK`/`TRANSACTION` y aunque
  comparta línea con otra. Los `BEGIN` de los cuerpos PL/pgSQL quedan dentro de sus `$$` y no cuentan (los hay en
  `database.sql:21` y en 001). Como segunda defensa, al empezar cada fichero el ejecutor fija un valor con
  `SET LOCAL` y al terminar comprueba que sigue ahí, en la misma conexión, antes de anotar el fichero en el registro y
  de confirmar; si no, una orden coló un cierre de transacción y el ejecutor se detiene con error. El marcador solo
  detecta: no deshace un cierre que ya ocurrió, así que lo que previene es el análisis previo. Tests: `COMMIT` tras un comentario, en la misma línea que otra sentencia, `COMMIT WORK`, `END;`,
  dentro de un comentario o de una cadena (no se rechaza), funciones y bloques `DO` válidos, y 000 y 001 aceptados.
- Esquema base congelado: `database.sql` pasa a `backend/migrations/000_baseline.sql` (`git mv`, mismo contenido).
  Los ficheros históricos 001 a 003 traen su propio `BEGIN`/`COMMIT` (002 y 003) y su efecto ya está en 000: tras 000 no cambian
  tablas, columnas, restricciones, índices, vistas ni disparadores, pero 001 vuelve a crear `cleanup_expired_tokens()`
  con comentarios dentro del cuerpo, así que producción guarda otro texto de la función (`schema-comparison.md` v3). En una base vacía el ejecutor aplica 000 y anota 000 a
  003 con el nombre y el sha256 de cada fichero (001 a 003 como incluidas en 000, sin ejecutarlas) en una sola transacción, y sigue con 004 a N; así una
  instalación nueva, CI y los tests siguen un solo camino. Un test interrumpe esa primera transacción y comprueba que
  al repetirla no queda nada a medias. Se retira el montaje de `database.sql` en `docker-entrypoint-initdb.d`.
- Adopción de una base existente sin tabla de registro (producción): solo si su esquema coincide con el de 000 a 003
  aplicadas en limpio. Se comparan tablas, columnas con tipo, nulidad y valor por defecto, restricciones, índices,
  vistas, funciones (con los cuerpos sin comentarios ni espacios de más) y disparadores, sin contar el orden de columnas, contra un manifiesto generado de 000 a 003
  (versionado y comprobado en CI). Si coincide, crea el registro y anota 000 a 003 con el nombre y el sha256 de cada fichero en una sola
  transacción, y el log dice que adoptó el esquema (un test interrumpe la adopción y comprueba que al repetirla no queda nada a medias). Si algo falta o
  sobra, se detiene,
  lista las diferencias por nombre de objeto (sin datos) y no anota nada; la adopción la decide entonces Nix. Que
  exista `public.users` no basta. Producción coincide salvo el orden de columnas en `note_groups` y `notes`
  (`04-design-a/schema-comparison.md` v2), y ningún `INSERT` o `COPY` del código depende de ese orden.
- Tests contra Postgres real: base vacía; adopción de un esquema completo; rechazo de uno incompleto; dos ejecutores
  a la vez (uno espera al lock); fallo a mitad de un fichero (no queda nada); checksum cambiado; repetición sin
  cambios; y convergencia: el esquema tras 000 a N en limpio y tras adopción más N coinciden.
- Se ejecuta como servicio `migrate` de compose, de un solo uso, con la imagen del backend
  (`node dist/migrate.js`), y en desarrollo con `npm run migrate`.
- Contrato para B y C: una migración nueva es un fichero `NNN_nombre.sql` sin `BEGIN` ni `COMMIT`, idempotente
  cuando sea posible; nunca se edita una ya aplicada; su test corre contra Postgres real en CI (3.3).

Correo:
- Si existe `SMTP_HOST`: transporte SMTP con `SMTP_HOST`, `SMTP_PORT` (587 por defecto), `SMTP_SECURE` (`false`
  por defecto) y, si existen, `SMTP_USER` y `SMTP_PASS`; remitente `MAIL_FROM` (si falta, `EMAIL_USER`).
- Si no existe: el transporte de hoy, `service: 'gmail'` con `EMAIL_USER` y `EMAIL_APP_PASSWORD`. Producción no
  cambia.
- En local y en CI: Mailpit con `SMTP_HOST=mailpit`, `SMTP_PORT=1025`.
- `emailService` deja de leer plantillas al importar el módulo; las carga al arrancar y falla al arrancar, no al
  primer correo.

### 3.2 Cadena de herramientas (sección 2, aprobada 20:17:58)

Orden, pensado para no chocar con B:
1. Commit 1, solo finales de línea: `.gitattributes` con `* text=auto eol=lf` (binarios marcados como `binary`) y
   `git add --renormalize .`. Sin ningún otro cambio. Su hash va a `.git-blame-ignore-revs`.
2. Commit 2, solo Prettier: una `.prettierrc` en la raíz (una configuración para backend y frontend) y
   `prettier --write` en todo el repo. Su hash también va a `.git-blame-ignore-revs`.
3. Los dos commits entran en `lavado` antes de que Codex empiece a programar B, y B parte de ahí.

Regla de aceptación mientras el gate completo no puede pasar. Hoy fallan, en f937880, el lint del backend, el
typecheck y el build del frontend y `format:check`. Los commits 1 y 2 y los incrementos anteriores al 9 se aceptan con
la regla que usó el hotfix: el gate entero sobre un `git archive` y ningún fallo nuevo frente a la línea base
registrada (`01-audit/baseline/`), es decir, los mismos códigos de salida, las mismas listas de errores y avisos, y
tests que pasan, nunca menos. Cada paso que un incremento deja en verde ya no puede volver a fallar (`format:check`
desde el commit 2). Desde el incremento 9 el gate completo es obligatorio.

Node 24 (K-24): `node:24-alpine` en los dos Dockerfiles, `node-version: 24` en CI, `.nvmrc` y `engines` con
`>=24 <25`, `@types/node` 24 y bcrypt 6. Soporte hasta 2028-04-30 según el calendario oficial de Node.js que cita la
auditoría (`deploy.md`).

Frontend de Create React App a Vite (K-23):
- Vite con `@vitejs/plugin-react`; `index.html` a la raíz del frontend; salida en `dist/` (el Dockerfile copia
  `dist`, no `build`). La configuración de PostCSS y Tailwind que ya hay (`postcss.config.js`, `index.css`) se sigue
  aplicando.
- Jest de react-scripts a Vitest con `jsdom` y Testing Library; `setupTests` y todos los tests del frontend se migran
  sin perder ninguno: los 71 de f937880 más los del hotfix (96 en total en su candidato final 71aeb83), incluidos
  los que usan temporizadores falsos y promesas controladas (`AuthContext.logoutRaces.test.tsx`).
- TypeScript 5: la versión más alta que admitan a la vez Vite, Vitest y typescript-eslint, comprobada al implementar
  y fijada en el lockfile. Ni la serie 6 ni la 7 entran en A.
- `@types/react` y `@types/react-dom` 18, a juego con React 18.3.
- `REACT_APP_*` pasa a `VITE_*` (9 ficheros). Compose pasa el argumento de build `VITE_API_URL` desde
  `${REACT_APP_API_URL}`, la clave que ya tiene el `.env` del servidor.
- ESLint 9 también en el frontend, con configuración plana, `react-hooks` y `jsx-a11y`, y un script `lint` en el gate
  y en CI. El build de CRA hacía esta comprobación y el de Vite no, así que sin este paso los avisos que se arreglan
  abajo podrían volver sin que nada lo detecte.
- Los avisos que hoy rompen `build` con `CI=true` se arreglan: clave duplicada `borderLeft` en `BulkActionsMenu.tsx`,
  dependencias de hooks en `DateFilter`, `NoteCard`, `NoteSort` y `Notes.tsx`, y los `href` inválidos de `Login.tsx`.
  El cambio de comportamiento de los hooks se limita a lo que exige la regla; si alguno cambia el comportamiento, se
  anota y pasa a C.
- `lang="es"` y metadatos reales en `index.html` (K-110 lo cierra D; A solo deja la plantilla nueva en español).
- Se corrige la línea del stack en `.claude/CLAUDE.md` del proyecto (decía Next.js 14+ y Nodemailer con AWS SES).

Backend:
- ESLint 9 con configuración plana (`eslint.config.mjs`) y typescript-eslint 8; se borra `.eslintrc.js`; los errores
  que salgan se arreglan sin desactivar reglas en bloque. Puede ir antes que Vite (es solo del backend).
- Jest 29 y ts-jest se quedan.
- `tsconfig.build.json` para el build, que excluye `src/**/__tests__/**`: los tests dejan de compilarse en `dist`
  (K-55).

Dependencias:
- Primero `npm update` dentro de rango en backend y frontend (K-25), con el gate después.
- Luego nodemailer 10 con `@types/nodemailer` a juego.
- `npm audit --omit=dev --audit-level=high` sin avisos altos ni críticos al final de A, sin excepciones automáticas:
  si uno no tiene arreglo, A se para y decide Nix (esperar, sustituir la dependencia o aceptar el riesgo por escrito).

### 3.3 CI y gate (sección 3, aprobada; registrada 20:23:02)

- `scripts/gate.sh` ejecuta el gate del backend y del frontend; los mismos pasos en local y en CI.
- `.github/workflows/ci.yml`:
  - Se lanza en push a `main`, `rodrigo`, `lavado`, `lavado-a/**` y `lavado-b/**`, y en pull request hacia `main`,
    `rodrigo` y `lavado` (hoy solo push a `main`, `rodrigo` y `develop` y PR hacia `main`, `ci.yml:3`).
  - Job `backend`: Node 24, `npm ci`, gate del backend, con un servicio `postgres:16-alpine` y las variables `DB_*`
    del pool; el esquema lo crea el ejecutor desde 000 (el servicio de CI no carga nada por sí mismo). Ahí corren los
    tests del ejecutor (3.1) y los tests HTTP de integración que añadan B y C.
  - Job `frontend`: Node 24, `npm ci`, gate del frontend.
  - Job `docker`: `docker compose config`, build de las imágenes, arranque con `.env.ci` (valores de prueba,
    versionado), Mailpit y el Caddy de prueba, espera a que todo esté sano, y Playwright (`e2e/`).
  - Job `audit`: `npm audit --omit=dev --audit-level=high` en backend y frontend.
  - Acciones `actions/checkout`, `actions/setup-node` y `actions/upload-artifact` en su última versión mayor,
    comprobada al implementar; los informes de Playwright y la cobertura se suben como artefactos.
- Secret scanning y push protection de GitHub: los activa Nix en la configuración del repositorio, o da el OK para
  hacerlo. No se añade ninguna herramienta.

### 3.4 Pruebas en navegador (`e2e/`)

Playwright Test en TypeScript, con su propio `package.json` en `e2e/`. Usuarios de prueba creados por los propios
tests; el correo se lee de la API de Mailpit. Flujos:
registro; login; crear, editar y borrar nota; compartir nota con otro usuario (solo lectura); recordatorio (crear,
editar, completar, y que la hora mostrada es la guardada); subir una imagen a una nota, verla, reemplazarla y borrarla,
también tras recrear los contenedores; imagen de perfil y de nota de grupo con su URL bajo `API_URL`; reseteo de
contraseña con el enlace del correo capturado; Ajustes: abrir la página y comprobar que hace como mucho 5 peticiones a
`/api/account/settings` en 10 segundos.

Mismo origen y HTTPS como en producción: el stack de `e2e/` pone delante un Caddy de prueba (contenedor del perfil
`e2e`, con su CA interna) con las mismas rutas que el Caddyfile de producción: `/api/*`, `/uploads/*` y
`/note-images/*` al backend y el resto al frontend. Playwright prueba contra él, así que las cookies `Secure` y las
rutas relativas (las de B bajo `/api/media`) se prueban como en producción. El Caddy de producción no se toca.

Límites de peticiones: siguen activos en e2e. Para que los tests no choquen con ellos, A permite fijar el máximo de
cada limitador por variables de entorno (`RATE_LIMIT_*`, con los valores de hoy por defecto) y `.env.ci` los sube;
cada test usa sus propios usuarios. B sustituye después los limitadores (sección 3.8 de B) manteniendo una
configuración explícita para las pruebas.

### 3.5 Otras filas del catálogo que cierra A

Añadidas por Claude al escribir la spec, dentro del alcance aprobado (despliegue y mantenimiento); Nix no las vio
una a una en las secciones (resumen de efectos visibles en la sección 8):
- K-46: el backend se publica solo en `127.0.0.1` (`BACKEND_BIND`), así que nadie llega a él sin pasar por Caddy y
  `trust proxy 1` no se puede engañar desde fuera.
- K-50: compose fija `NODE_ENV=production`; el backend avisa en el log al arrancar si no está en producción fuera de
  los tests. Hacer las protecciones independientes de `NODE_ENV` queda para B.
- K-52 y K-88: `.env.docker.example` y `backend/.env.example` con todas las claves que se usan y ninguna que no
  (fuera `UPLOAD_DIR`, `MAX_FILE_SIZE` y `DEBUG`), cada una explicada. El backend valida al arrancar las que necesita
  (sin aceptar valores vacíos: `DB_*`, `JWT_SECRET`, `PG_POOL_MAX`, `PG_IDLE_TIMEOUT` y `PG_CONN_TIMEOUT` como enteros en rango, hoy leídos sin
  validar en `database.ts:18`, y, en producción, `API_URL`) y falla con un mensaje claro. El frontend deja de leer
  `process.env.API_URL` y `FRONT_URL`, que con CRA siempre eran `undefined` (`config.ts:10-11`), y lee solo
  `import.meta.env.VITE_*`.
- K-55 y K-83: imagen del backend en varias etapas con `npm ci --omit=dev`, sin tests compilados (`tsconfig.build.json`)
  y usuario `node` (con `uploads-perms`, 3.1); frontend con `nginx-unprivileged` (escucha en el 8080 del contenedor;
  compose sigue publicándolo en `127.0.0.1:8080` del host, así que Caddy no cambia). Etiquetas de imagen fijadas
  (K-92).
- K-56: copia y restauración documentadas y ensayadas (4.2, 4.4).
- K-77, K-119, K-121, K-126, K-133, K-134: README, `docs/architecture.md`, `docs/documentation.md`,
  `docs/pending-tasks.md`, `SECURITY.md`, `CONTRIBUTING.md` y `frontend/README.md` corregidos en lo que toca a
  despliegue, ramas y herramientas; fuera los restos de PM2 y ts-node (`start.sh`, `start-backend.js`,
  `prepare-resources.js` y similares, comprobando antes que nada los usa) y el nombre de rol de la base de datos del
  README de migraciones.
- K-89: el backend registra solo por stdout (sin ficheros dentro del contenedor) y compose limita los logs
  (`max-size 10m`, `max-file 3`).
- K-90: el frontend ya no ocupa el 80 del host por defecto.
- K-91: bcrypt 6 (en 3.2).
- K-127: nginx cachea un año solo los ficheros con hash en el nombre, comprime con gzip y oculta su versión;
  `index.html` sigue sin caché.
- K-128: el apagado espera a `server.close` antes de cerrar el pool.

### 3.6 Filas del catálogo y dónde se cierran

| Filas | Dónde |
|---|---|
| K-09, K-10, K-11, K-20, K-53 | 3.1, los cinco fallos del override |
| K-19, K-21, K-22, K-54 | 3.1, compose, salud y migraciones |
| K-23, K-24, K-25, K-57, K-58 (solo nodemailer), K-91, K-92, K-93 | 3.2 |
| K-32 | 3.3 |
| K-46, K-50, K-52, K-55, K-56, K-77, K-83, K-88, K-89, K-90, K-119, K-121, K-126, K-127, K-128, K-133, K-134 | 3.5 |
| K-33 (parte de A) | A pone el arnés: `supertest` y una base Postgres real por fichero de test, creada con el ejecutor (`backend/src/__tests__/helpers/testDb.ts`), y cambia el test de humo de `App` que comprueba `true` (`App.test.tsx:17`) por uno que monta la app. B escribe los tests HTTP de seguridad de las rutas que toca; C, los de contrato del resto (notas, recordatorios, ajustes y frontend-backend). Criterio, para cada subproyecto: las rutas que toca tienen tests HTTP contra Postgres real en su gate |
| K-58 (zod 4), K-51 (URLs de imágenes, con el rediseño de adjuntos) | B |

Cualquier otra fila es de B, C, D o E.

### 3.7 Lo que A entrega a B (y a C)

- `UPLOADS_DIR` como única raíz persistente de ficheros subidos, montada en el volumen `uploads_data` y en manos del
  usuario `node`.
- El ejecutor de migraciones y su contrato (3.1), con Postgres real en CI para los tests de integración y el arnés de
  `testDb`.
- Postgres y backend fuera del alcance de la red pública: solo Caddy llega al backend por `127.0.0.1`.
- Cabeceras de seguridad de la SPA: un fichero `security-headers.conf` (vacío de política en A, solo `nosniff` y
  `Referrer-Policy`) incluido en el bloque `server` del `nginx.conf` del frontend y también en cada `location` que
  tenga su propio `add_header` (hoy `/index.html` y los estáticos, `nginx.conf:12-19`), porque nginx no hereda
  `add_header` en una `location` que define el suyo. Un test comprueba las cabeceras en el documento de la SPA, en un
  enlace profundo (`/notes`), en una ruta inexistente y en un estático. B escribe ahí la CSP y la prueba en el
  navegador. Caddy de producción no se toca.
- `e2e/` con Playwright, Mailpit y el Caddy de prueba en HTTPS y mismo origen, donde B y C añaden sus recorridos.
- Límites de peticiones configurables para las pruebas (3.4).

## 4. Despliegue

### 4.1 Ramas (sección 4, aprobada; registrada 20:23:40)
- El hotfix entra primero en `rodrigo`.
- `lavado` sale de `rodrigo` con el hotfix. A trabaja en `lavado-a/...` y B en `lavado-b/...`; cada rama entra en
  `lavado` tras el gate, la revisión del otro modelo y el OK de Nix. `main` solo al final, con el OK de Nix.
- Push a GitHub solo con el permiso de Nix.

### 4.2 Ensayo en local (con datos de prueba, nunca una copia de producción)
1. f937880 (con el hotfix) y el override de producción reproducido (como en la auditoría,
   `01-audit/live/local-override.yml`), poblado por un script con datos de prueba: usuarios, notas, imágenes en notas,
   perfiles y grupos, recordatorios y grupos.
2. Copia consistente con el método de 4.3, paso 3: backend parado, `pg_dump -Fc` comprobado con `pg_restore -l` y
   tar del volumen nombrado, hecho con un contenedor auxiliar, comprobado con `tar -t`.
3. Despliegue del commit de A con el procedimiento de 4.3 (árbol nuevo, imágenes etiquetadas, sin override), con un
   `.env` que solo tiene las claves que hoy tiene el del servidor (nombres, no valores; 4.3, paso 1).
4. Comprobaciones: `schema_migrations` con 000 a 003 y sus sha256, y el log de `migrate` diciendo que adoptó el
   esquema; los mismos recuentos por tabla que antes; las
   imágenes de antes se sirven; subir, reemplazar y borrar una imagen funciona, también tras recrear los contenedores;
   las URLs nuevas de perfil y de grupo salen con `API_URL`; los recordatorios muestran la misma hora; Playwright
   pasa. (Los correos de recordatorio repetidos al arrancar son una limitación conocida de C, sección 6.)
5. Vuelta atrás: se simula un fallo después de recrear los contenedores y se aplica 4.3, paso 7 (árbol, imágenes y
   override anteriores); la app vieja funciona sobre los mismos volúmenes, incluidas las imágenes subidas con A, y una
   copia y una restauración hechas después de volver atrás también funcionan.
6. Restauración: borrar la base y el volumen, restaurar desde el paso 2 sobre la disposición nueva (con
   `uploads-perms` después) y repetir el paso 4.
7. La copia semanal del volumen y la restauración del procedimiento de la VM usan hoy la ruta de dentro del
   contenedor (`/app/dist/uploads`), que A cambia. Pasan a copiar y restaurar el volumen nombrado con un contenedor
   auxiliar (`docker run --rm -v olympus-scribe_uploads_data:/data:ro alpine tar -C /data -cf - .`, y al revés para
   restaurar, seguido de `uploads-perms`), que no depende de la ruta de la app: vale antes del corte, después y tras
   volver atrás. Se ensaya en los tres momentos y queda en `docs/despliegue.md` (4.4). El nombre exacto del volumen
   se toma de `docker volume ls` en 4.3, paso 1.

### 4.3 Producción (solo con el OK de Nix, fuera de la ventana del cambio de dominio I-0491)
1. Comprobación previa, solo lectura y con el OK de Nix:
   - Claves del `.env` del servidor, con una orden que solo imprime el nombre de cada clave pedida y si hay una
     asignación con algo tras el `=`, nunca una línea del fichero (es una comprobación de texto: que el valor sea
     válido, y no vacío entre comillas, lo comprueba la app al arrancar, 3.5): `for k in API_URL DB_PASSWORD JWT_SECRET REACT_APP_API_URL EMAIL_USER
     EMAIL_APP_PASSWORD; do if grep -q "^$k=." .env; then echo "$k: presente"; else echo "$k: falta o vacía"; fi;
     done`. Si falta alguna, Nix la añade (`API_URL` con el valor que hoy pone el override). A no toca el `.env`.
   - Puertos: A publica por defecto el backend en `127.0.0.1:3001` y el frontend en `127.0.0.1:8080`
     (`BACKEND_BIND`, `BACKEND_PORT`, `FRONTEND_BIND`, `FRONTEND_PORT`) y pasa `APP_URL_2` al backend. Esos valores no
     son secretos: se imprimen con `grep -E '^(APP_URL_2|BACKEND_PORT|FRONTEND_PORT|BACKEND_BIND|FRONTEND_BIND)=' .env`
     y `grep -n -A3 'ports' docker-compose.override.yml` (el override deja de usarse en el corte), y Nix o el deep chat,
     que lleva Caddy, confirman que sus destinos son esos puertos de `127.0.0.1`. Si no coinciden, el corte no sigue.
   - El script de copia de la VM (`/usr/local/bin/olympus-backup`) ya copia el volumen nombrado con un contenedor
     auxiliar (4.2, paso 7); si no, Nix o el deep chat lo cambian antes del corte, como el vault.
   - El proyecto de compose en marcha se llama `olympus-scribe` (`docker compose ls`) y sus volúmenes y las imágenes
     de sus contenedores se anotan (`docker volume ls`, `docker inspect`). Si el nombre no es ese, el corte no sigue.
   - Todas las órdenes de compose de los pasos siguientes, en el árbol viejo y en el nuevo, llevan
     `-p olympus-scribe`.
2. Árbol nuevo sin parar nada: `git archive` del commit de A a `~/olympus-scribe.next`, con el `.env` copiado (el
   override no); antes, las imágenes en uso (las anotadas en el paso 1) se etiquetan como
   `olympus-scribe-backend:pre-lavado-a` y `olympus-scribe-frontend:pre-lavado-a`; después,
   `docker compose -p olympus-scribe build` en el árbol nuevo. Si el build falla, no se ha tocado nada.
3. Copia consistente: `docker compose -p olympus-scribe stop backend` (desde aquí Caddy responde 502 hasta el paso
   5), `pg_dump -Fc` comprobado con `pg_restore -l` y tar del volumen nombrado con el contenedor auxiliar comprobado
   con `tar -t`. El par se guarda junto a las copias diarias como `pre-lavado-a-<fecha>`. El backend no vuelve a
   arrancar con el código viejo: así nadie escribe después de la copia y las tareas programadas no corren otra vez.
   Si algo falla antes del paso 4, se aborta con `docker compose -p olympus-scribe start backend` en el árbol viejo y
   no ha cambiado nada.
4. Cambio: `docker compose -p olympus-scribe down` en el árbol viejo (nunca `-v`),
   `mv ~/olympus-scribe ~/olympus-scribe.prev-f937880`, `mv ~/olympus-scribe.next ~/olympus-scribe` y
   `docker compose -p olympus-scribe up -d`. El override, `pg-tls/` y los `.env.bak-*` se quedan en el árbol viejo,
   sin usar (los `.env.bak-*` los lleva el deep chat).
5. Comprobaciones: los tres servicios sanos y `uploads-perms` y `migrate` terminados con 0; `schema_migrations` con
   000 a 003 y sus sha256 (adopción, según el log de `migrate`); `/api/health` 200; la página y la API responden por el dominio; Nix entra con su cuenta,
   abre una nota con imagen, sube una imagen nueva y la borra, y ve un recordatorio a su hora.
6. Solo entonces se escribe `DEPLOYED_COMMIT` con el commit de A.
7. Vuelta atrás (ensayada en 4.2): `docker compose -p olympus-scribe down` en el árbol nuevo (sin `-v`), los
   árboles a su sitio con `mv`, las etiquetas `:pre-lavado-a` de nuevo como imágenes actuales (`docker tag`) y
   `docker compose -p olympus-scribe up -d --no-build` en el árbol viejo, override incluido. La tabla
   `schema_migrations` y los permisos de `node` en el volumen no molestan al código viejo, que corre como root. La
   copia del volumen con contenedor auxiliar sigue valiendo. Esta vuelta atrás solo vale mientras el esquema sea el
   de A (000 a 003 y lo que A añada). Si ya se aplicó alguna migración de B o C, no se usa: se para y se sigue el
   procedimiento de recuperación del subproyecto dueño (para B, su sección 8: restauración aislada, sin volver a
   abrir el comportamiento viejo).

### 4.4 Documentación
`docs/despliegue.md` en el repo: arranque en local, gate, despliegue con árbol nuevo, copia consistente, vuelta atrás y
restauración sin override, con la ruta nueva de los ficheros subidos. `backend/migrations/README.md` describe el
ejecutor y la adopción. El procedimiento del vault de Cedalion y el script de copia de la VM los actualizan Nix o el
deep chat; A les pasa el cambio.

## 5. Orden de trabajo (incrementos revisables)

| # | Incremento | Tamaño |
|---|---|---|
| 1 | Finales de línea a LF (solo eso) | S |
| 2 | Prettier en todo el repo (solo eso) y `.git-blame-ignore-revs` | S |
| 3 | Arranque: los cinco fallos, zona horaria, `UPLOADS_DIR`, `DB_SSL`, compose endurecido, `.dockerignore`, salud real, validación de variables | M |
| 4 | Ejecutor de migraciones (000 a N, adopción por manifiesto) y servicio `migrate`, con sus tests contra Postgres real y el arnés `testDb` | M |
| 5 | Correo SMTP configurable y carga de plantillas al arrancar | S |
| 6 | Node 24 y bcrypt 6; `npm update` dentro de rango; nodemailer 10 | M |
| 7 | Backend: ESLint con configuración plana y sus errores; `tsconfig.build.json` | S |
| 8 | Frontend: CRA a Vite, Vitest, TypeScript 5, tipos de React 18, `VITE_*`, ESLint 9 del frontend, avisos del build | L |
| 9 | `scripts/gate.sh`, CI nuevo y `e2e/` con Playwright, Caddy de prueba y límites configurables | M |
| 10 | Imágenes en varias etapas con usuario `node` y `uploads-perms`, nginx con `security-headers.conf`, apagado ordenado, logs, limpieza de documentos y restos (3.5) | M |
| 11 | Ensayo de 4.2 y `docs/despliegue.md` | M |

1 y 2 entran en `lavado` en cuanto cumplen la regla de aceptación de 3.2 (B parte de ahí). Cada incremento tiene su
revisión de Codex.

## 6. Riesgos

- Vite cambia toda la configuración del frontend: lo cubren el gate, los 96 tests migrados, el lint nuevo y
  Playwright. Para Tailwind y PostCSS, Playwright guarda capturas de las páginas principales antes y después y se
  comparan a ojo.
- Fragmentos viejos tras un despliegue: `App.tsx` carga páginas con `lazy`, y una pestaña abierta con la versión
  anterior puede pedir un fragmento que ya no existe. `index.html` sin caché hace que la siguiente carga del documento
  traiga la versión nueva. Además, un fallo al cargar un fragmento recarga la página una sola vez por versión (una
  marca en `sessionStorage` impide los bucles); si hay una nota con cambios sin guardar, no recarga y muestra un
  aviso para que el usuario guarde y recargue.
- bcrypt 6 en Alpine aarch64: el build en la VM se prueba en el ensayo con la misma arquitectura si hay forma de
  hacerlo en local (QEMU o un build en la VM sin desplegar); si no, el build de producción falla sin tocar lo que
  funciona (4.3, paso 2).
- Zona horaria: si se perdiera, los recordatorios saldrían a otra hora; compose la fija y el ensayo lo comprueba.
- Reinicios y recordatorios (limitación conocida, de C): cada arranque ejecuta en el acto el envío de recordatorios
  (`emailTasks.ts:11`), que elige los que vencen entre una y dos horas después sin marcar los ya enviados
  (`reminder.ts:330`). Un arranque dentro de la hora de la ejecución anterior puede mandar dos veces el mismo correo.
  A no lo cambia; lo arregla C con una marca de envío. Mientras tanto, cada despliegue (también el de A, que arranca
  el backend una sola vez gracias al paso 3 de 4.3) puede repetir algún correo de recordatorio.
- Permisos del volumen: el paso a `node` sin `uploads-perms` dejaría el backend sin poder escribir; el ensayo sube,
  reemplaza y borra.
- Copias: el script de la VM y la restauración del vault dependen hoy de la ruta de dentro del contenedor; pasan a
  copiar el volumen nombrado (4.2, paso 7; 4.3, paso 1).
- Límites de peticiones en e2e: sin la configuración de 3.4, los tests fallarían por 429 y no por un fallo real.
- El `.env` del servidor no cambia salvo lo que Nix decida en 4.3, paso 1.
- Los avisos de hooks pueden esconder cambios de comportamiento: lo que no sea mecánico pasa a C.

## 7. Datos de producción

Solo se ha usado la estructura de la base de datos (`pg_dump --schema-only`, aprobado por Nix 20:15:20), guardada con
permisos 600 en `04-design-a/`. A no necesita ningún recuento ni dato de usuarios. Antes del corte, con el OK de Nix,
se comprueba si están las claves que A necesita en el `.env` del servidor, sin imprimir ninguna línea ni valor (4.3,
paso 1).

## 8. Cambios tras las revisiones de Codex (r1 a r3), para el visto bueno de Nix

Cambian lo aprobado:
1. Base de datos nueva: `database.sql` pasa a ser la migración `000_baseline.sql` y la crea el ejecutor, no Postgres
   al arrancar. Una base existente sin registro solo se adopta si su esquema coincide entero con el esperado; si no,
   se para y decide Nix. Antes bastaba con que existiera la tabla `users`.
2. `API_URL` pasa a ser obligatoria en producción (el backend no arranca sin ella) y se comprueba antes del corte que
   el `.env` la tiene, mirando solo los nombres de las claves. Antes era opcional con un aviso.
3. Despliegue con un árbol nuevo en lugar de copiar encima, imágenes anteriores etiquetadas, el proyecto de compose
   nombrado en cada orden y una vuelta atrás que también se ensaya. `DEPLOYED_COMMIT` se escribe al final. Si ya
   corrió una migración de B o C, la vuelta atrás de A no vale y manda la recuperación del subproyecto dueño.
4. Para el despliegue de A, el backend se para antes de la copia previa y no vuelve a arrancar hasta el código
   nuevo: la base y los ficheros coinciden y nadie escribe después de la copia. La app no responde durante la copia
   y el cambio (unos minutos). Hoy la copia diaria no para nada.
5. Lint del frontend con ESLint 9: lo hacía el build de CRA y Vite no lo hace.
6. Un Caddy de prueba (solo en `e2e/`) para probar en HTTPS y mismo origen; el de producción no se toca.
7. Máximos de los limitadores configurables por variables, con los valores de hoy por defecto, para las pruebas.
8. Los incrementos iniciales se aceptan con la regla del hotfix (ningún fallo nuevo frente a la línea base) hasta que
   el gate completo puede pasar.
9. Sin excepciones automáticas en `npm audit`: si un aviso alto no tiene arreglo, decide Nix.

Faltaban y se añaden:
10. Zona horaria `Europe/Madrid` en compose, como hace hoy el override.
11. `uploads-perms`: los ficheros subidos que ya hay pasan al usuario `node`, que es quien corre el backend nuevo.
12. El script de copia de la VM y la restauración del vault pasan a copiar el volumen nombrado con un contenedor
    auxiliar, que vale antes y después del corte y tras volver atrás.
13. Detalle de K-33, K-55, K-88 (también `PG_*`) y K-119, triggers de CI para `lavado`, y cabeceras de nginx en cada
    `location`.
14. Las migraciones históricas 001 a 003 no se ejecutan en una base nueva: su efecto ya está en 000. Desde 004 el
    ejecutor rechaza cualquier fichero con control de transacción propio, analizando sus sentencias.
15. La comprobación del `.env` solo imprime nombres de clave y si están, nunca líneas del fichero.
16. Correos de recordatorio repetidos al reiniciar: limitación conocida que arregla C; cada despliegue puede repetir
    alguno (sección 6).
17. Nuevo comportamiento visible: si una pestaña vieja no encuentra un fragmento tras un despliegue, la página se
    recarga una vez (o avisa si hay cambios sin guardar).

Efectos visibles de las filas añadidas en 3.5: tras un despliegue, la siguiente carga de la página trae el código
nuevo (K-127, `index.html` sin caché; las pestañas ya abiertas siguen con el viejo hasta recargar) y las peticiones en
curso terminan antes de cerrar (K-128). El frontend ya no usa por
defecto el puerto 80 del host; en la VM nada cambia, porque Caddy sigue yendo a `127.0.0.1:8080`.

## How Asteroeis takes this in

1. Owner: no aplica. Olympus Scribe es una aplicación web independiente de Nix y un compañero, ni un agente ni
   maquinaria de la casa.
2. Identity: no aplica. Ningún nombre, voz ni persona de agente aparece en la app.
3. Data: las notas y ficheros de sus usuarios siguen en su Postgres y su volumen; a Cedalion solo llegan las copias
   que Nix ya descarga, y A no cambia ese camino.
4. Surfaces: no aplica. A no toca ninguna superficie de Cedalion.
5. Engines: no aplica. Dentro de la app no corre ningún modelo ni motor de agentes.
6. Delivery: el correo sale por la cuenta SMTP propia de la app; ningún camino de entrega de Cedalion.
7. Migration: nada que migrar. Si Asteroeis vigilara la app algún día, leería `/api/health` y las copias.
