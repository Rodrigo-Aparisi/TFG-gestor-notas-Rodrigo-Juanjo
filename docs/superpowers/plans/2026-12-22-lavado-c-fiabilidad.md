# Lavado C: fiabilidad (plan de implementación)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking.

> **Plan corto a propósito** (regla de Nix del 2026-12-15): fija decisiones, ficheros, contratos y pruebas; no trae
> el código escrito ni fase de medición. "Se mide en el build" lo mide quien construye y lo anota en su informe.

**Goal:** Que ningún botón mienta ni pierda datos, y que los avisos por correo lleguen una vez y a tiempo.

**Architecture:** El servidor gana tres migraciones, una cola de correo en PostgreSQL con un proceso propio (copia el
patrón de `attachments/worker.ts`), versiones de nota con 409 y un único formato de error. La pantalla gana un hook de
borradores común a las tres tarjetas de nota y un lector de errores único; el resto son arreglos en su sitio.

**Tech Stack:** Node 24, Express 4, TypeScript, zod 4, PostgreSQL 16, Nodemailer; React 18, Vite, Vitest, Playwright y
Mailpit. Sin dependencias nuevas: los `package-lock.json` no cambian.

**Spec:** `docs/superpowers/specs/2026-12-22-lavado-c-fiabilidad-design.md`. Los códigos (G, N, S, R, A, P, H, L, X, V)
son los de `C-funciones-rotas.md`, en la carpeta de evidencias; los K, los de `catalogue.md`.

## Global Constraints

- Construye Codex, revisa Claude. Rama `lavado-c/fiabilidad` desde `lavado`; un solo dueño de la copia de trabajo.
- Una sola entrega. Nada entra en `lavado` ni en producción sin el OK de Nix. Sin push salvo que Nix lo pida.
- Una migración aplicada no se edita. Las nuevas son 012, 013 y 014, sin `BEGIN`/`COMMIT` dentro.
- npm solo en contenedor `node:24`, como el usuario del host. No se lee ningún `.env` real; pruebas con `.env.ci`.
- Cada prueba nueva se ve fallar una vez y pasar una vez. Suites completas y e2e, una vez, en el commit final.
- Los registros no llevan direcciones, textos de notas o recordatorios, ni enlaces.
- Textos nuevos en castellano y sin emojis. Commits en castellano, WIP por paso. Nunca `.beads/`.
- Solo lo que está en la spec. Un fallo nuevo se anota y se enseña a Nix; no se arregla por el camino.

## Decisiones de este plan

1. **Errores.** Forma única `{error: {message, code}}`. Los datos auxiliares (`reloginRequired`, `groups`, `note`) siguen
   en la raíz, donde están hoy, y también el `code` de raíz donde ya existe: lo leen las pestañas abiertas con la
   versión vieja (p. ej. `MEDIA_RENEW` en `mediaRecovery.ts:50`). La pantalla lee ambos formatos con `getErrorCode(error)` y
   `getFriendlyErrorMessage(error, fallback)`; ningún componente mira `response.data` por su cuenta.
2. **Versión de nota.** El cliente manda `version`, la que tenía al **empezar** a escribir, no la última recibida: si no,
   fijar la nota a mitad escondería un choque. El servidor compara y actualiza en una sola sentencia; sube la versión
   solo si título o contenido cambian de verdad. Fijar, marcar, papelera e imágenes no la suben.
3. **Guardados en fila por nota.** Salir del título y del contenido seguidos lanza dos guardados: el segundo espera al
   primero y usa la versión que devolvió. Sin esto, la persona chocaría consigo misma.
4. **"Ver la otra"** enseña la otra versión dentro del aviso, sin borrar lo escrito; desde ahí se elige "Usar la mía" o
   "Quedarme con la otra". Nada se pierde sin que la persona lo pida.
5. **Las notas de grupo no llevan versión** (la spec solo la pide en `notes`). Al enviar solo los campos cambiados, dos
   personas solo se pisan si editan a la vez el mismo campo. Límite conocido.
6. **Borradores en un almacén en memoria**, fuera de los componentes y por cuenta. Aguantan un filtro, cambiar de página
   dentro de la app y la vuelta a `/login` cuando caduca la sesión: al entrar otra vez con la misma cuenta, el texto
   vuelve con "Reintentar" y su versión de partida. Se borran al entrar con otra cuenta y al cerrar sesión a propósito,
   que antes pregunta si hay texto sin guardar. Nunca van a `localStorage`: el equipo puede ser compartido. Recargar o
   cerrar la pestaña los pierde, y el navegador avisa antes (`beforeunload`, solo si hay algo sin guardar).
7. **Cola de correo.** El correo de clave se intenta en cuanto se pide (el proceso se despierta siempre, exista o no la
   cuenta) y no espera al siguiente minuto. Se reserva y envía de uno en uno; la reserva dura 5 min y el transporte
   lleva límites de tiempo menores, para que dos procesos no envíen lo mismo.
8. **Editar un recordatorio** solo rearma el correo si cambia la hora de envío. Cambiar el título, o completar y
   reabrir, no repite un aviso ya enviado.
9. **Ceder y salir** pide la contraseña, como ya la pide transferir.
10. **Límites del correo.** Si el servidor de correo acepta el mensaje y se pierde su respuesta (o el proceso cae justo
    ahí), el reintento lo manda dos veces: se prefiere repetir a no avisar. Un correo que ya está saliendo no se puede
    retirar, aunque se borre o complete el recordatorio en ese segundo.
11. **K-129** (color y fijado al crear nota, P4) no está en la spec y no entra.

## Contratos

```sql
-- 012_ajustes_unicos.sql: borra repetidas (queda updated_at más reciente; a igualdad, id mayor) y UNIQUE (user_id)
-- 013_version_notas.sql
ALTER TABLE notes ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
-- 014_cola_correo.sql
CREATE TABLE email_jobs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  kind TEXT NOT NULL CHECK (kind IN ('reminder','password_reset')),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reminder_id UUID UNIQUE REFERENCES reminders(id) ON DELETE CASCADE,
  send_at TIMESTAMPTZ NOT NULL,
  deadline_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ,          -- NULL: nada que hacer
  lease_token UUID, lease_until TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((kind = 'reminder') = (reminder_id IS NOT NULL))
);
CREATE UNIQUE INDEX email_jobs_reset_pendiente ON email_jobs(user_id) WHERE kind='password_reset' AND sent_at IS NULL;
CREATE INDEX email_jobs_pendientes ON email_jobs(next_attempt_at) WHERE sent_at IS NULL AND next_attempt_at IS NOT NULL;
```

- `send_at` y `deadline_at` se calculan en SQL con `AT TIME ZONE 'Europe/Madrid'` sobre `reminders.date_time`, que
  guarda hora de Madrid. Con hora: menos 1 h, y la propia hora. Sin hora: víspera a las 9:00, y las 0:00 del día
  siguiente. `next_attempt_at = greatest(send_at, now())`.
- La 014 crea una fila por cada recordatorio con `send_email` y `user_id`; si `send_at <= now()`, con `sent_at = now()`.
  Los que no tienen dueño (`000_baseline.sql:134` lo permite) se saltan: no hay a quién escribir.
- `PUT /notes/:id` y la edición de compartidas: `{title?, content?, version?}`, `version` entero positivo. Bien:
  `{note}` con `version`. Choque: 409 `{error: {message, code: 'NOTE_CONFLICT'}, note}`, con la nota tal como esa
  persona puede verla. Quien no tiene acceso recibe lo mismo que hoy, nunca un 409.
- `sharedNoteProjection.ts` devuelve también `version`: en la lista de compartidas, al guardar y en el 409.
- `POST /user-groups/:id/leave`: miembro, `{}`. Propietario, `{successorId, password}`; sin sucesor, 409
  `GROUP_SUCCESSOR_REQUIRED`. `DELETE .../members/:userId` sobre el propietario sigue en 403.
- Nota de grupo: gana `can_edit`, con la misma regla que `attachments/repository.ts:126-131`.

---

## Bloque I: servidor

### Task 1: errores uniformes y rutas que no se cuelgan (A1-A3, X2, K-82, K-96, K-98)

**Files:** Modify `backend/src/middleware/{errorHandler,validation,validate,upload,rateLimiter,csrf,auth}.ts`,
`controllers/passwordController.ts`, `routes/contact.ts`, `routes/noteGroupRoutes.ts`,
`controllers/note/NoteGroupController.ts:19,209`, `app.ts:97-105`, y los que hoy responden solo `{code}`:
`media/session.ts:15`, `routes/attachments.ts:38-63`, `NoteCrudController.ts:70`, `GroupNoteController.ts:104-210`.
Test: `__tests__/errorHandler.test.ts`, `__tests__/pg/{app,resetHttp}.test.ts` y las que afirmen `error` como texto.

- [ ] Prueba roja: JSON malo da 400 `INVALID_JSON`; cuerpo excesivo, 413 `PAYLOAD_TOO_LARGE`; origen rechazado, 403
  `ORIGIN_DENIED`; fichero demasiado grande o de tipo no válido, 413 o 400. Hoy responden 500. Por qué CORS da 500 aunque
  lance `ForbiddenError` se averigua en el build.
- [ ] `errorHandler` reconoce los errores de body-parser y de multer. Todo `error: '...'` pasa a la forma única, con los
  códigos que ya existen. Una prueba recorre middlewares, medios y adjuntos: exige la forma y el `code` de raíz que
  ya había.
- [ ] Grupos personales: `asyncHandler` en todas las rutas y `pool.connect()` dentro del `try`. Prueba: con la
  conexión fallando, la petición responde con error y el proceso sigue vivo.
- [ ] Commit.

### Task 2: ajustes únicos y versión de nota (N5, N6, S1, K-26, K-59)

**Files:** Create migraciones 012 y 013, `__tests__/pg/{settingsUnique,noteVersion}.test.ts`. Modify
`NoteCrudController.ts:95-200,356,398-407`, `NoteSharingController.ts:162`, `utils/sharedNoteProjection.ts`,
`accountController.ts:97-160`, los esquemas de nota, `__tests__/helpers/testDb.ts:89` y las pruebas de migración.

- [ ] Primero, `migrationsUntil('NNN')` en `testDb.ts`: copia las migraciones hasta ese número. La usan
  `{invitationMigration,retirementMigration,preflightB,attachmentPreflight}.test.ts`, que hoy borran la 010 y la 011 a
  mano y fallarían al existir la 012. Lo mismo con cualquier lista fija de migraciones. Siguen probando su mismo corte.

- [ ] Rojo y verde de la 012 sobre datos con repetidas: queda la más reciente, y dos guardados de ajustes a la vez
  dejan una fila. Todas las escrituras de ajustes pasan a `INSERT ... ON CONFLICT (user_id) DO UPDATE`.
- [ ] Rojo y verde de versiones: guardar con la versión buena sube 1; con una vieja da 409 con la nota actual y no
  cambia nada; sin versión se acepta; guardar lo mismo no la sube; fijar y marcar no la suben; dueño y colaborador a la
  vez, uno gana y el otro recibe 409; una persona sin permiso no recibe la nota. La lista de compartidas, su guardado y
  su 409 traen `version`, y el 409 no enseña imágenes que no se compartieron.
- [ ] La lista de notas puede pedirse entera (`paginate=false` ya existe). Tiempo con 1000 notas: se mide en el build.
- [ ] Commit.

### Task 3: cola de correo (K-30, K-62, K-64, K-65)

**Files:** Create migración 014, `backend/src/email/{jobs,worker}.ts`, `__tests__/pg/{emailJobs,emailMigration}.test.ts`.
Modify `models/reminder.ts`, `controllers/{reminder,password}Controller.ts`, `services/{emailService,passwordReset}.ts`,
`validation/schemas/reminder.schema.ts`, `index.ts:62,100`. Delete `services/emailSchedulerService.ts`,
`utils/emailTasks.ts` y `findRemindersForEmailNotification`, con sus pruebas. Update `__tests__/pg/resetHttp.test.ts`:
sus casos con correo síncrono (`:283` y los que usan `sent`) hacen avanzar el proceso a mano, sin esperas de reloj.

**Interfaces (produce):**
- `syncReminderJob(c: PoolClient, reminderId: string): Promise<void>`; `enqueuePasswordReset(email: string): Promise<void>`
- `claimEmailJob(now?): Promise<EmailJob | null>`; `finishEmailJob(job, ok: boolean): Promise<void>`
- `startEmailWorker({intervalMs}): {name, stop, inFlight, wake}`
- `issueForUser(userId)` en `createPasswordResetService`, con la misma respuesta que `issue(email)`

- [ ] Pruebas rojas con PostgreSQL real y reloj inyectado: hora de envío con y sin hora, también en los dos cambios de
  hora del año; recordatorio dentro de 20 min, sale enseguida; dos procesos a la vez, un solo envío; fallos a 1, 5, 15 y
  30 min y después cada hora, nunca pasado el límite; reserva caducada, se recupera; editar durante el envío no marca
  como enviada la hora nueva; completar no envía; borrar quita la fila. Los límites de la decisión 10 también se
  prueban: si se pierde la respuesta, se reintenta; borrar durante el envío no rompe el proceso ni deja fila.
- [ ] Los métodos de `Reminder` que escriben usan una transacción que incluye `syncReminderJob`. Si falla la cola, no se
  guarda el recordatorio.
- [ ] Reserva de una fila con `FOR UPDATE SKIP LOCKED` y `lease_token`; el envío va fuera de la transacción; marcar exige
  el mismo `lease_token`. El envío relee el recordatorio y solo sale si sigue pendiente y con aviso.
- [ ] `sendReminderEmail` y el de clave rechazan al fallar, en vez de devolver `false`; `hasTime` viene de `has_time`, y
  sin hora el correo dice solo el día. Límites de tiempo en `buildTransportOptions`, en total menores que la reserva.
- [ ] `request-reset`: un solo `INSERT ... SELECT ... FROM users WHERE email_key = ...`, con `ON CONFLICT` sobre la fila
  pendiente; responde y despierta al proceso, siempre igual. El enlace se crea en cada intento y anula el anterior. Las
  filas de clave con más de un día se borran en el mismo proceso.
- [ ] El esquema acepta crear un recordatorio sin hora para hoy, y rechaza una hora pasada con
  `REMINDER_IN_PAST`, "Esa hora ya ha pasado".
- [ ] El proceso entra en el apagado ordenado como el de adjuntos. Prueba de la 014: los ya vencidos no se envían y
  uno sin dueño no rompe la migración.
- [ ] Commit.

### Task 4: grupos en el servidor (G1, V1)

**Files:** Modify `services/groupOperations.ts`, `routes/userGroupsRoutes.ts`, `middleware/ownerExit.ts` (se quita si
queda sin uso), el controlador y los esquemas de grupo. Test: `__tests__/pg/groupLeave.test.ts` y
`groupOwnershipHttp.test.ts:164`: el propietario sin sucesor pasa de 403 a 409 por `leave`; por `DELETE` sigue el 403.

**Interfaces (produce):** `leaveGroup(actor, group, successor?: {id: string, password: string})`.

- [ ] Rojo y verde: el miembro sale; el propietario cede y sale en una transacción; con clave mala, sucesor que ya no es
  miembro o fallo a mitad, no cambia nada; ceder a la vez que expulsan al sucesor deja siempre un propietario. Reutiliza
  `groupTransaction` y su orden de bloqueos.
- [ ] `can_edit` en listar, crear y editar notas de grupo; una prueba lo compara con lo que el servidor permite de
  verdad a autor, propietario, administrador y miembro.
- [ ] Nombre y descripción juntos: la pantalla usará el `PUT /user-groups/:id` que ya existe. Prueba: los dos o ninguno.
- [ ] Commit. **Punto de control:** Claude revisa el bloque I antes de empezar el II.

## Bloque II: pantalla

### Task 5: errores, estados de carga y fallo grave (A1-A3, X1, S3, N4, R3, K-43, K-100)

**Files:** Create `frontend/src/components/ErrorBoundary.tsx`. Modify `utils/errorMessages.ts`, `App.tsx`, y los lectores
directos: `services/{api,accountService,attachments,groupInvitations,groupOwnership,refreshConflict}.ts`,
`services/mediaRecovery.ts:50`, `types/index.ts:135`, `utils/apiError.ts`, `pages/{Groups,ForgotPassword,ResetPassword}.tsx`,
`components/AccountDeletion.tsx`.

- [ ] Rojo y verde: ambos formatos dan mensaje y código; nunca sale "[object Object]" ni texto inglés de axios; un 413
  de nginx, que llega en HTML, también tiene mensaje. `MEDIA_RENEW` renueva y `MEDIA_CLOSED` cierra, en ambos formatos.
  Después, `rg "response\??\.data\??\.(error|code)"` solo encuentra
  el módulo común.
- [ ] "Cargando", "vacío" y "no se pudo cargar", con "Reintentar", en notas, compartidas, grupos y recordatorios.
- [ ] Un error de pintado o un trozo de código que ya no existe enseña una página con "Recargar".
- [ ] Commit.

### Task 6: guardado de notas (N1, N5, N6, S1, S2, G5, G6, V1, K-26, K-27, K-31, K-102, K-103)

**Files:** Create `frontend/src/hooks/useNoteDrafts.ts`, `services/draftStore.ts`, `components/Notes/SaveStatus.tsx` y
sus pruebas. Modify `contexts/AuthContext.tsx`, `App.tsx:51`, el botón de cerrar sesión,
`hooks/{useNotes,useSharedNotes,useUserGroups,useTextEditor}.ts`, `components/Notes/{NoteCard,SharedNoteCard}.tsx`,
`components/UserGroups/GroupNotes.tsx`, `services/api.ts:253-290` y el guardado de notas de grupo.

**Interfaces (produce):**
```ts
type SaveState = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';
type DraftNote = { id: string; title: string; content: string; version?: number };
useNoteDrafts<T extends DraftNote>(save: (id: string, fields: Partial<Pick<T,'title'|'content'>>, version?: number) => Promise<T>)
// => { valueOf(note, field), setField(note, field, value), commit(note), retry(note), state(id), other(id), useMine(note), takeOther(note) }
```

- [ ] Pruebas rojas del hook: sin cambios no hay petición; solo viaja el campo cambiado; dos `commit` seguidos van en
  fila y no chocan; escribir durante el guardado no se pisa; al fallar, el texto sigue y `retry` lo manda; tras
  guardar, un cambio ajeno se ve; el choque conserva lo mío hasta elegir.
- [ ] `services/api.ts` deja de convertir el fallo en un `Error` de solo texto: un 409 llega al hook como
  `NoteConflictError` con `note`, y los demás conservan estado y código. Prueba con la respuesta real, propia y compartida.
- [ ] Pruebas de la decisión 6: guardado fallido, sesión caducada, `/login`, misma cuenta: el texto sigue y "Reintentar"
  lo guarda (o da choque); otra cuenta no ve nada; cerrar sesión con texto pendiente pregunta; `beforeunload` solo con
  algo pendiente. Si la nota ya no existe o se perdió el acceso, se enseña el texto para copiarlo y se puede descartar.
- [ ] Título vacío: se deja vaciar; al salir avisa "El título no puede estar vacío", no se guarda el título y el
  contenido sí.
- [ ] Las tres tarjetas usan el hook y `SaveStatus`. Los botones de lista escriben con `setField`; se quita
  `_reactProps`. `can_edit: false` deja la nota de grupo de solo lectura, con Exportar y sin Eliminar ni imagen.
- [ ] La lista pide todas las notas, y los esqueletos salen solo en la primera carga, sin desmontar tarjetas al guardar.
- [ ] Commit.

### Task 7: grupos y lista de notas (G1-G4, G7-G9, G11, V2, V4, N2, N3, N7-N11, S4, P1, K-38, K-42, K-68, K-72, K-79, K-80, K-81, K-99, K-104, K-107)

**Files:** Modify `pages/{Groups,Notes,Trash}.tsx`, `hooks/{useUserGroups,useGroupActions,useNoteGroups}.ts`,
`components/UserGroups/{GroupOfMembersList,GroupOwnershipControls,CreateGroupModal,CreateGroupNoteForm,UserGroupSidebar}.tsx`,
`components/Notes/{NotesContent,NoteSort,DateFilter,GroupModal,GroupSidebar}.tsx`.

- [ ] "Salir del grupo" para todos: miembro con texto propio; propietario elige sucesor y pone su clave; propietario
  solo, se le ofrece eliminar con el flujo que ya existe.
- [ ] El lápiz abre el grupo pulsado y solo lo ven propietario y administradores. Una petición; el modal espera, conserva
  lo escrito si falla, y la pantalla se refresca. "Crear grupo" siempre visible. `?group=` elige solo al entrar. Un
  rol fallido vuelve al anterior. Fuera la marca en notas de grupo.
- [ ] Ante un 403 o 404 de un grupo, y al volver a la ventana, se relee la lista: si ya no está, se cierra con "Ya no
  formas parte de este grupo". Una respuesta tardía de otro grupo se ignora.
- [ ] Buscador, fecha y orden viven en la página y no se reinician con `sortKey`. "Por fijadas" ordena en los dos
  sentidos y en los demás órdenes las fijadas siguen arriba; "Por modificación" usa `updated_at`. El mes cambia desde el
  día 1. El foco del modal se pone solo al abrir.
- [ ] Añadir o quitar varias: un aviso con el resultado real ("3 añadidas, 1 no se pudo"); solo las logradas se
  desmarcan, también en el servidor. Los formularios se cierran solo si se creó.
- [ ] Exportar en compartidas de solo lectura; fuera de la nota sin crear. Papelera sin lápiz, flechas, orden ni buscador.
- [ ] Commit, con pruebas de componente por código.

### Task 8: recordatorios, portada, acceso y privacidad (R1-R11, V3, V5, H1, L1, K-64, K-95, K-101, K-106, K-131)

**Files:** Modify `pages/{Reminders,Home,Login,settings}.tsx`, `components/Reminders/*`. Delete `CalendarGrid` si nadie
más lo usa.

- [ ] El segundo recordatorio conserva el día elegido. Editar desde el popup del día toma estado y aviso del
  recordatorio pulsado. Fecha vacía u hora pasada se explican en castellano; editar uno vencido sin tocar la fecha se
  permite. Año, mes y día se ponen a la vez.
- [ ] `/reminders?date=AAAA-MM-DD` abre ese día y se navega sin recargar. Un solo "¿seguro?". Eliminar devuelve el
  desplazamiento a la página. El buscador usa `GET /reminders/search`. Crear, guardar y eliminar avisan, bien o mal.
- [ ] "Registrarse" abre el registro; el carrusel sigue tras pasar el ratón; entrar y registrarse se bloquean mientras
  envían, y el correo queda puesto tras registrarse.
- [ ] Fuera las tres menciones a IA de `settings.tsx:616,627,637`; el resto del aviso no cambia.
- [ ] Commit, con pruebas de componente por código.

### Task 9: e2e, documentación y cierre

**Files:** Create `e2e/tests/fiabilidad-{notas,grupos,recordatorios}.spec.ts`. Modify
`e2e/tests/propiedad-y-baja.spec.ts:117-135`, `docs/despliegue.md`, `backend/migrations/README.md`.

- [ ] E2e de lo que se ve con dos personas o con correo: choque de versiones con las dos salidas; guardado fallido y
  "Reintentar", también tras caducar la sesión; ceder y salir; expulsado; nota ajena de solo lectura; más de 50 notas; un aviso y una clave llegan a
  Mailpit una vez, y la clave también si el correo estaba caído al pedirla. Base: el recorrido del 22 de diciembre.
- [ ] `docs/despliegue.md`: parar el backend viejo **antes** de migrar, para que no cree recordatorios sin fila de
  correo; la consulta que cuenta ajustes repetidos, cuyo resultado se le dice a Nix **antes** de producción; y que la
  vuelta atrás se hace con la copia, como en B.
- [ ] En el commit final, una vez: `scripts/gate.sh` y `scripts/e2e.sh`. Informe de 500 palabras como mucho, con orden,
  commit y resultado.

**Después:** revisión de Claude (máximo 2 rondas), lista de seguridad de `WORKFLOW.md`, OK de Nix para `lavado` y, aparte,
OK de Nix para producción.

## Respuestas de Nix (2026-12-22)

Plan aprobado, con contraseña al ceder y salir (decisión 9). Límites aceptados: notas de grupo sin aviso de choque
(decisión 5), correo repetido en un caso raro (decisión 10) y texto sin guardar solo en la pestaña (decisión 6).
