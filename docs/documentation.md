# Documentación funcional y de referencia — Olympus Scribe

Manual de funcionamiento, configuración, API REST y operación del proyecto. Complementa al documento de [`architecture.md`](./architecture.md) con la vista funcional y práctica.

---

## Índice

1. [Puesta en marcha](#1-puesta-en-marcha)
2. [Variables de entorno](#2-variables-de-entorno)
3. [Modelo conceptual del producto](#3-modelo-conceptual-del-producto)
4. [Flujos principales](#4-flujos-principales)
5. [API REST](#5-api-rest)
6. [Frontend](#6-frontend)
7. [Pruebas](#7-pruebas)
8. [Scripts útiles](#8-scripts-útiles)
9. [Despliegue](#9-despliegue)

---

## 1. Puesta en marcha

### 1.1 Requisitos

- Node.js 24
- PostgreSQL 16
- npm
- Para enviar correo: una cuenta de Gmail con App Password o un servidor SMTP

Con Docker basta Docker Compose: ver [`despliegue.md`](./despliegue.md).

### 1.2 Base de datos

Crea una base de datos vacía en PostgreSQL. El esquema lo aplican las migraciones de `backend/migrations/` (000 a 016) con `npm run migrate`; ver `backend/migrations/README.md`.

### 1.3 Instalación local

```bash
# Backend
cd backend
npm ci
cp .env.example .env    # y rellénalo
npm run migrate
npm run dev             # http://localhost:3001

# Frontend
cd ../frontend
npm ci
npm start               # http://localhost:3000
```

---

## 2. Variables de entorno

### 2.1 Backend

Se validan al arrancar (`backend/src/config/env.ts`). La plantilla comentada es `backend/.env.example`.

| Variable                                        | Por defecto             | Descripción                                             |
| ----------------------------------------------- | ----------------------- | ------------------------------------------------------- |
| `NODE_ENV`                                      | `development`           | En un despliegue, `production`                          |
| `PORT`                                          | `3001`                  | Puerto del API                                          |
| `LOG_LEVEL`                                     | `info`                  | `debug`, `info`, `warn` o `error`                       |
| `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`  | obligatorias            | Conexión a PostgreSQL                                   |
| `DB_PORT`                                       | `5432`                  |                                                         |
| `DB_SSL`, `DB_SSL_CA`                           | `false`                 | TLS hacia PostgreSQL                                    |
| `PG_POOL_MAX`, `PG_IDLE_TIMEOUT`, `PG_CONN_TIMEOUT` | `10`, `30000`, `2000` | Pool de conexiones                                     |
| `JWT_SECRET`                                    | obligatoria             | Mínimo 32 caracteres                                    |
| `API_URL`                                       | obligatoria en producción | URL absoluta del API, con `/api`                      |
| `ALLOWED_ORIGINS`                               | obligatoria en producción | Orígenes para CORS y CSRF, separados por comas        |
| `FRONTEND_URL`, `APP_URL`                       | -                       | URL del frontend; `APP_URL` va en los enlaces de correo |
| `APP_URL_2`                                     | -                       | Base de las imágenes de notas de grupo                  |
| `UPLOADS_DIR`                                   | `uploads`               | Raíz de los ficheros subidos                            |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`         | -, `587`, `false`       | Servidor SMTP propio                                    |
| `SMTP_USER`, `SMTP_PASS`                        | -                       | Las dos o ninguna                                       |
| `EMAIL_USER`, `EMAIL_APP_PASSWORD`              | -                       | Gmail cuando no hay `SMTP_HOST`                         |
| `MAIL_FROM`                                     | `EMAIL_USER`            | Remitente                                               |
| `RATE_LIMIT_*`                                  | ver `.env.example`      | Máximos y ventanas de los límites                       |
| `ATTACHMENTS_WORKER_PAUSED`, `B_ATTACHMENTS_CUTOVER`, `B_PREFLIGHT_SCAN_TIMEOUT_MS` | - | Operación de adjuntos           |

El formulario de contacto llega siempre a `EMAIL_USER`.

### 2.2 Frontend

| Variable       | Descripción                                           |
| -------------- | ----------------------------------------------------- |
| `VITE_API_URL` | URL del API, por ejemplo `http://localhost:3001/api`. Se fija al construir |

### 2.3 Docker

Compose lee un `.env` en la raíz, copiado de `.env.docker.example`. En ese fichero la URL del API del frontend se llama `REACT_APP_API_URL`; compose la pasa al build como `VITE_API_URL`. El detalle está en [`despliegue.md`](./despliegue.md).

---

## 3. Modelo conceptual del producto

### 3.1 Entidades

- **Usuario**: cuenta con email, nombre de usuario, imagen de perfil y ajustes.
- **Nota**: título, contenido, color e imágenes. Se puede fijar, marcar y enviar a la papelera, que se purga a los 30 días.
- **Carpeta**: agrupa notas propias; una nota puede estar en varias.
- **Recordatorio**: fecha, con o sin hora, estado (pendiente, completado, cancelado), aviso previo, repetición, lista de pasos, y nota o carpeta enlazadas. Puede avisar por correo.
- **Compartición**: una nota propia compartida con otro usuario, con permiso de solo lectura o edición, con o sin imágenes.
- **Grupo**: espacio colaborativo con miembros, invitaciones y notas propias del grupo.

### 3.2 Roles en grupos

| Acción                              | owner | admin | member |
| ----------------------------------- | :---: | :---: | :----: |
| Ver y crear notas                   |  sí   |  sí   |   sí   |
| Editar o borrar notas propias       |  sí   |  sí   |   sí   |
| Editar o borrar notas de otros      |  sí   |  sí   |   no   |
| Invitar y revocar invitaciones      |  sí   |  sí   |   no   |
| Cambiar nombre y descripción        |  sí   |  sí   |   no   |
| Expulsar miembros                   |  sí   |  sí (solo rol member) |   no   |
| Cambiar roles                       |  sí   |  no   |   no   |
| Transferir o eliminar el grupo      |  sí   |  no   |   no   |

Cada grupo tiene un único propietario. Para salir, el propietario transfiere el grupo o nombra sucesor.

---

## 4. Flujos principales

### 4.1 Registro e inicio de sesión

1. `POST /api/auth/register` crea la cuenta (no inicia sesión).
2. `POST /api/auth/login` devuelve el token de acceso y deja las cookies de refresh y de medios.
3. El frontend guarda el token solo en memoria y lo envía como `Authorization: Bearer`.
4. Al caducar (10 min) o al recargar, `POST /api/auth/refresh` lo renueva con la cookie. La sesión dura 7 días.

### 4.2 Crear y editar una nota

1. Las imágenes se suben primero (`POST /api/notes/upload-image`) y quedan pendientes.
2. La nota se crea o edita con sus `attachmentIds`.
3. La edición envía la `version` leída; si otra persona la cambió, se responde 409 `NOTE_CONFLICT` con la nota actual.
4. Borrar la manda a la papelera; desde allí se restaura o se vacía.

### 4.3 Compartir una nota

1. Se busca al destinatario por su nombre de usuario exacto.
2. `POST /api/notes/share` con `noteId`, `recipientUserId`, `canEdit` e `includeImages`.
3. El propietario puede cambiar o retirar el permiso; el destinatario puede quitarse la nota.

### 4.4 Grupos e invitaciones

1. Quien crea el grupo es su propietario.
2. Invitar (`POST /api/user-groups/:id/members`) crea una invitación que caduca a los 7 días.
3. El destinatario la acepta o la rechaza; mientras esté pendiente puede revocarse.

### 4.5 Recordatorios y avisos por email

1. Se crea con fecha (no pasada) y, si se quiere, aviso por correo, aviso previo y repetición (diaria, semanal, mensual o anual).
2. Un worker encola el correo cuando toca y otro lo envía, con reintentos.
3. La página ofrece vista de lista (con calendario mensual) y vista de semana.
4. Al borrar uno repetido se elige: solo ese o toda la serie.

### 4.6 Recuperar la contraseña

1. `POST /api/password/request-reset` con el email.
2. Llega un enlace a `/reset-password#token=...`, de un solo uso y válido 1 hora.
3. `POST /api/password/validate-token` y después `POST /api/password/reset` con `token` y `newPassword`.
4. Se cierran las sesiones abiertas.

---

## 5. API REST

Prefijo `/api`. Salvo registro, login, refresh, logout, contacto, recuperación y health, las rutas exigen `Authorization: Bearer`; `/api/media` usa la cookie de medios. Las peticiones que modifican necesitan además `X-Requested-With: XMLHttpRequest` y un `Origin` permitido.

Errores:

```json
{ "success": false, "error": { "message": "...", "code": "..." } }
```

Los de validación son 400 `VALIDATION_ERROR` e incluyen la lista de campos en `errors`. Los límites responden 429 con `Retry-After`.

`GET /api/health` responde 200, o 503 si no hay base de datos.

### 5.1 Autenticación (`/api/auth`)

| Método | Ruta        | Descripción                              |
| ------ | ----------- | ---------------------------------------- |
| POST   | `/register` | `{username, email, password}`, 201       |
| POST   | `/login`    | `{email, password}`                      |
| POST   | `/refresh`  | Nuevo token de acceso a partir de la cookie |
| POST   | `/logout`   | Revoca la sesión                         |

### 5.2 Notas (`/api/notes`)

| Método | Ruta                                  | Descripción                        |
| ------ | ------------------------------------- | ---------------------------------- |
| GET    | `/`                                   | Lista (`page`, `limit` hasta 100, `paginate`) |
| POST   | `/`                                   | Crear                              |
| PUT    | `/:id`                                | Editar (con `version`)             |
| DELETE | `/:id`                                | Enviar a la papelera; si ya estaba en ella, la borra para siempre |
| PATCH  | `/:id/pin`, `/:id/mark`               | Fijar y marcar                     |
| POST   | `/unmark-all`, `/bulk-delete`         | Acciones en lote                   |
| GET    | `/trash`, `/trash-policy`             | Papelera y plazo                   |
| POST   | `/trash`, `/trash/:id/restore`        | Enviar varias (nunca borra del todo) y restaurar |
| DELETE | `/trash/empty`                        | Vaciar                             |
| GET    | `/users?query=`                       | Buscar usuario por nombre exacto   |
| POST   | `/share`                              | Compartir                          |
| GET    | `/shared-notes`                       | Compartidas conmigo                |
| PUT    | `/shared-notes/:id`                   | Editar una compartida              |
| DELETE | `/shared-notes/:id/permission`        | Quitarme una compartida            |
| PUT    | `/:id/share-permissions`              | Cambiar permisos                   |
| GET, POST | `/:id/permissions`                 | Ver y añadir permisos              |
| PATCH, DELETE | `/:id/permissions/:recipientUserId` | Cambiar o retirar un permiso    |
| GET, POST | `/sort-preferences`                | Orden preferido                    |

### 5.3 Carpetas (`/api/groups`)

| Método | Ruta                       | Descripción                |
| ------ | -------------------------- | -------------------------- |
| GET    | `/`                        | Listar                     |
| POST   | `/`                        | Crear `{name, color, noteIds}` |
| PUT    | `/:id`                     | Editar `{name, color}`     |
| DELETE | `/:id`                     | Eliminar                   |
| PUT    | `/reorder`                 | Ordenar `{groupIds}`       |
| POST   | `/add-note`                | Añadir `{groupId, noteId}` |
| DELETE | `/:groupId/notes/:noteId`  | Quitar una nota            |

Una persona no puede tener dos carpetas con el mismo nombre, sin distinguir mayúsculas ni espacios en los extremos: crear o renombrar responde 409 con `FOLDER_NAME_TAKEN`.

### 5.4 Grupos colaborativos (`/api/user-groups`)

| Método        | Ruta                                             | Descripción                        |
| ------------- | ------------------------------------------------ | ---------------------------------- |
| GET, POST     | `/`                                              | Listar y crear                     |
| GET, PUT      | `/:id`                                           | Ver y editar                       |
| DELETE        | `/:id`                                           | Eliminar `{password, confirmAllContent: true}` |
| PUT           | `/:id/rename`, `/:id/description`                | Nombre y descripción               |
| GET, POST     | `/:id/members`                                   | Miembros; POST invita              |
| DELETE        | `/:id/members/:userId`                           | Expulsar                           |
| PUT           | `/:id/members/:userId/role`                      | `{role: admin o member}`           |
| GET           | `/invitations`                                   | Mis invitaciones                   |
| POST          | `/invitations/:invitationId/accept`, `.../reject` | Responder                         |
| GET           | `/:id/invitations`                               | Invitaciones del grupo             |
| POST          | `/:id/invitations/:invitationId/revoke`          | Revocar                            |
| GET, POST     | `/:id/notes`                                     | Notas del grupo                    |
| GET, PUT, DELETE | `/:id/notes/:noteId`                          | Una nota                           |
| PATCH         | `/:id/notes/:noteId/pin`                         | Fijar                              |
| GET           | `/:id/search-users?q=`                           | Buscar a quién invitar             |
| POST          | `/:id/leave`                                     | Salir (`successorId`, `password` si procede) |
| POST          | `/:id/transfer-ownership`                        | `{newOwnerId, password}`           |

### 5.5 Recordatorios (`/api/reminders`)

| Método | Ruta                    | Descripción                                  |
| ------ | ----------------------- | -------------------------------------------- |
| GET    | `/?startDate&endDate`   | Los de un intervalo                          |
| POST   | `/`                     | Crear                                        |
| GET    | `/pending`, `/done`     | Pendientes y terminados (`cursor`)           |
| GET    | `/search?query`         | Buscar                                       |
| GET    | `/:id`                  | Detalle                                      |
| PUT    | `/:id`                  | Editar                                       |
| PATCH  | `/:id/status`           | `{statusId}` de 1 a 3                        |
| PATCH  | `/:id/steps/:stepId`    | `{done}`                                     |
| DELETE | `/:id?scope=one\|all`   | Borrar uno o la serie                        |

Campos al crear: `title`, `dateTime`, `hasTime`, `sendEmail` y, opcionales, `description`, `statusId`, `noticeBefore`, `folderId`, `noteId`, `steps` (hasta 50) y `repeat` (`freq`, `every`, `days`, `until`). Una fecha pasada responde `REMINDER_IN_PAST`.

### 5.6 Cuenta (`/api/account`)

| Método | Ruta                | Descripción                                         |
| ------ | ------------------- | --------------------------------------------------- |
| GET    | `/profile`          | Perfil                                              |
| PUT    | `/update`           | `username`, `email`, `newPassword`; exige `currentPassword` |
| GET, PUT | `/settings`       | `theme`, `notifications_enabled`, `language`        |
| POST   | `/deletion-preview` | `{password}`; grupos pendientes de resolver         |
| DELETE | `/delete`           | `{password}`                                        |

Cambiar la contraseña cierra todas las sesiones. Repetir la actual responde `PASSWORD_UNCHANGED`, también al recuperarla por correo. La web ya no usa `/settings`; la ruta se mantiene para las versiones anteriores.

### 5.7 Recuperación de contraseña (`/api/password`)

| Método | Ruta              | Cuerpo                  |
| ------ | ----------------- | ----------------------- |
| POST   | `/request-reset`  | `{email}`               |
| POST   | `/validate-token` | `{token}`               |
| POST   | `/reset`          | `{token, newPassword}`  |

### 5.8 Contacto (`/api/contact`)

`POST /` con `{name, email, message}`.

### 5.9 Imágenes adjuntas

| Método | Ruta                                                                    | Descripción               |
| ------ | ----------------------------------------------------------------------- | ------------------------- |
| POST   | `/notes/upload-image`, `/account/upload-profile-image`                  | Subir                     |
| POST   | `/user-groups/:groupId/notes/upload-image`                              | Subir a un grupo          |
| POST   | `/notes/:noteId/attachments`                                            | Asociar `{attachmentId}`  |
| POST   | `/user-groups/:groupId/notes/:noteId/attachments`, `/account/attachments` | Asociar                 |
| DELETE | las tres anteriores seguidas de `/:attachmentId`                        | Quitar                    |
| DELETE | `/attachments/pending/:attachmentId`                                    | Descartar una pendiente   |

Multipart con el campo `image`: JPEG, PNG, GIF o WebP, hasta 10 MB y 10 por nota. Cuota de 250 MB personales y 1 GB por grupo.

### 5.10 Medios privados (`/api/media`)

- `GET /session`: comprueba la sesión de medios.
- `GET /{notes|group-notes|profiles|pending}/:contextId/attachments/:attachmentId`: descarga con la cookie.

No hay ficheros estáticos públicos.

---

## 6. Frontend

### 6.1 Rutas de la SPA

| Ruta               | Acceso  | Página                 |
| ------------------ | ------- | ---------------------- |
| `/`                | Pública | Inicio                 |
| `/login`           | Pública | Acceso y registro      |
| `/forgot-password` | Pública | Pedir enlace           |
| `/reset-password`  | Pública | Nueva contraseña       |
| `/notes`           | Privada | Notas y compartidas    |
| `/trash`           | Privada | Papelera               |
| `/reminders`       | Privada | Recordatorios (`?view=semana`) |
| `/settings`        | Privada | Cuenta y privacidad    |
| `/groups`          | Privada | Grupos colaborativos   |

Cualquier otra ruta redirige a `/`.

### 6.2 Contextos

`AuthContext`, `FoldersContext` y `NotesContext` (este último solo en la página de notas).

### 6.3 Hooks destacados

| Hooks                                                        | Función                               |
| ------------------------------------------------------------ | ------------------------------------- |
| `useNotes`, `useSharedNotes`, `useOpenNote`, `useNoteDrafts` | Notas, compartidas y borradores       |
| `useNoteFolders`, `useNoteView`, `useHeldOrder`              | Carpetas, vista y orden               |
| `useReminders`, `useRemindersView`, `useOpenReminder`        | Recordatorios                         |
| `useUserGroups`, `useGroupActions`, `useGroupInvitations`    | Grupos                                |
| `useLogout`, `useProfileImage`                               | Cuenta                                |
| `useClickOutside`, `useKeepFocus`, `useWide`, `useUIEffects` | Interfaz                              |

### 6.4 Servicios

- `services/api.ts`: instancia de axios y los servicios de notas, calendario y cuenta. Renueva la sesión una sola vez ante un 401.
- `services/auth.ts`, `services/accountService.ts`: autenticación y cuenta.
- `services/attachments.ts`, `services/noteImages.ts`, `services/mediaRecovery.ts`: imágenes privadas.
- `services/groupInvitations.ts`, `services/groupOwnership.ts`: grupos.
- `services/sessionCoordinator.ts`, `services/sessionLifecycle.ts`, `services/tokenStore.ts`: sesión.
- `services/draftStore.ts`: borradores.

### 6.5 Ajustes de usuario

La página de ajustes permite ver los datos de la cuenta, cambiar email y contraseña, consultar la privacidad y eliminar la cuenta. No tiene selector de tema ni de idioma: la aplicación solo tiene aspecto oscuro. La vista de recordatorios (lista o semana) se recuerda en cada dispositivo.

### 6.6 Exportación

Las notas se descargan como `.txt` o se guardan como PDF con la impresión del navegador.

---

## 7. Pruebas

```bash
# Backend (Jest y Supertest)
cd backend
npm test
npm run test:pg         # pruebas contra PostgreSQL

# Frontend (Vitest)
cd frontend
npm test

# Extremo a extremo (Playwright sobre Docker)
bash scripts/e2e.sh
```

`bash scripts/gate.sh backend` y `bash scripts/gate.sh frontend` ejecutan las comprobaciones de CI.

---

## 8. Scripts útiles

### Backend

| Script                                        | Función                          |
| --------------------------------------------- | -------------------------------- |
| `npm run dev`                                 | Servidor con recarga             |
| `npm run build`, `npm start`                  | Compilar y ejecutar              |
| `npm run migrate`                             | Aplicar migraciones              |
| `npm run migrate:manifest`, `migrate:manifest:check` | Manifiesto de la base     |
| `npm test`, `test:ci`, `test:pg`              | Pruebas                          |
| `npm run lint`, `lint:fix`                    | ESLint                           |
| `npm run format`, `format:check`              | Prettier                         |
| `npm run typecheck`                           | Tipos                            |

### Frontend

| Script                                   | Función                    |
| ---------------------------------------- | -------------------------- |
| `npm start`                              | Vite en el puerto 3000     |
| `npm run build`                          | Genera `dist/`             |
| `npm run preview`                        | Sirve el build             |
| `npm test`, `test:ci`                    | Vitest                     |
| `npm run lint`, `format`, `format:check` | ESLint y Prettier          |
| `npm run typecheck`                      | Tipos                      |

---

## 9. Despliegue

El despliegue con Docker, sus variables, las copias y la actualización están en [`despliegue.md`](./despliegue.md).

---

Las tareas abiertas están en [`pending-tasks.md`](./pending-tasks.md).
