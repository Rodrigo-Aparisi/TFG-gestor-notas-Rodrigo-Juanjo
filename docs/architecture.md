# Arquitectura — Olympus Scribe

Documento técnico de la arquitectura del proyecto Olympus Scribe, un gestor de notas y recordatorios colaborativo desarrollado como Trabajo de Fin de Grado.

---

## 1. Visión general

Olympus Scribe es una aplicación SPA cliente-servidor:

```
┌──────────────────┐     HTTPS/JSON      ┌──────────────────┐   TCP (TLS opc.) ┌──────────────────┐
│  Frontend SPA    │ ──────────────────▶ │  Backend API     │ ───────────────▶ │  PostgreSQL 16   │
│  (React 18 +     │  Bearer JWT         │  (Express + TS)  │   pg.Pool        │                  │
│   TypeScript)    │  + cookies          │  Node.js 24      │ ◀─────────────── │                  │
└──────────────────┘ ◀────────────────── └────────┬─────────┘                  └──────────────────┘
                                                  │
                                  Nodemailer SMTP │ (Gmail o servidor propio)
                                                  ▼
                                         ┌──────────────────┐
                                         │  Servidor SMTP   │
                                         └──────────────────┘
```

- **Frontend** (`frontend/`): React 18, TypeScript 5, Vite, Tailwind CSS 4 y react-router-dom 7. Renderizado en cliente, axios para HTTP y Context API para el estado compartido.
- **Backend** (`backend/`): Express 4 y TypeScript 5. API REST con sesiones revocables en base de datos, imágenes en disco local y tareas en el propio proceso (correo, recordatorios, adjuntos y limpieza).
- **Base de datos**: PostgreSQL 16, gestionada con migraciones numeradas.
- **Email**: Nodemailer, contra Gmail (app password) o un servidor SMTP propio (`SMTP_HOST`). Los correos de recordatorio y de recuperación pasan por una cola en base de datos.

No hay servicio de objetos (S3 / MinIO), caché distribuida (Redis) ni broker de mensajería.

---

## 2. Estructura de directorios

```
TFG-gestor-notas-Rodrigo-Juanjo/
├── backend/
│   ├── migrations/              # 000 (base) a 016, baseline-manifest.json y README
│   ├── src/
│   │   ├── attachments/         # Imágenes: inspección, recodificado, cuotas, borrado
│   │   ├── config/              # Entorno (Zod), base de datos, logger, subidas
│   │   ├── controllers/         # auth, account, password, reminder, note/, usergroup/
│   │   ├── email/               # Cola de correos y worker
│   │   ├── errors/              # AppError y subclases
│   │   ├── media/               # Sesión de medios y descarga de imágenes privadas
│   │   ├── middleware/          # auth, csrf, validate, rateLimiter, groupAccess, errorHandler
│   │   ├── migrator/            # Ejecutor de migraciones
│   │   ├── models/              # Tipos TS
│   │   ├── reminders/           # Servicio, repeticiones y worker
│   │   ├── routes/              # Routers Express
│   │   ├── scripts/             # Utilidades de operación
│   │   ├── services/            # Sesiones, correo, grupos, invitaciones, borrado de cuenta
│   │   ├── templates/emails/    # Plantillas EJS (HTML y texto) del recordatorio
│   │   ├── utils/
│   │   ├── validation/schemas/  # Esquemas Zod por dominio
│   │   ├── __tests__/           # Jest + Supertest
│   │   ├── app.ts               # Aplicación Express
│   │   ├── index.ts             # Arranque y apagado
│   │   └── migrate.ts           # Entrada de `npm run migrate`
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── components/          # Layout, Auth, Notes, Reminders, UserGroups
│   │   ├── contexts/            # Auth, Folders, Notes, Settings
│   │   ├── hooks/
│   │   ├── pages/               # Home, Login, Notes, Trash, Reminders, Groups, settings...
│   │   ├── services/            # api.ts (axios), sesión, adjuntos
│   │   ├── styles/              # CSS por página
│   │   ├── types/
│   │   ├── utils/               # exportHelpers, printDocument, medios privados
│   │   └── App.tsx, index.tsx
│   └── Dockerfile               # Build de Vite servido con nginx
├── e2e/                         # Playwright
├── scripts/                     # gate.sh y e2e.sh
├── docs/
├── docker-compose.yml           # postgres, migrate, uploads-perms, backend y frontend
├── docker-compose.e2e.yml
├── .env.docker.example
└── README.md
```

---

## 3. Backend — diseño en capas

### 3.1 Diagrama de capas

```
┌────────────────────────────────────────────────────────────────┐
│  HTTP (app.ts)                                                 │
│  ─ helmet (CSP y HSTS en producción)                           │
│  ─ cors (lista de orígenes, con credenciales)                  │
│  ─ express.json() y cookieParser                               │
│  ─ /api/health                                                 │
│  ─ límite por IP en /api                                       │
│  ─ CSRF: X-Requested-With y Origin                             │
└──────────────┬─────────────────────────────────────────────────┘
               │
┌──────────────▼─────────────────────────────────────────────────┐
│  Routes                                                        │
│  /api/auth, /api/notes, /api/groups, /api/user-groups,         │
│  /api/account, /api/reminders, /api/contact, /api/password,    │
│  /api/media y las rutas de adjuntos                            │
└──────────────┬─────────────────────────────────────────────────┘
               │
┌──────────────▼─────────────────────────────────────────────────┐
│  Middleware por endpoint                                       │
│  ─ rateLimiter   ─ authenticateToken   ─ validate (Zod)        │
└──────────────┬─────────────────────────────────────────────────┘
               │
┌──────────────▼─────────────────────────────────────────────────┐
│  Controllers y servicios                                       │
│  SQL parametrizado con pg; transacciones en las operaciones    │
│  de varios pasos                                               │
└──────────────┬─────────────────────────────────────────────────┘
               │
┌──────────────▼─────────────────────────────────────────────────┐
│  Persistencia: pg.Pool y ficheros bajo UPLOADS_DIR             │
└────────────────────────────────────────────────────────────────┘
```

### 3.2 Arranque (`backend/src/index.ts`)

1. Carga y valida el entorno; si falta algo obligatorio, sale con código 1.
2. Crea los directorios de subidas y carga las plantillas de correo.
3. Espera a la base de datos (10 intentos, 2 s entre ellos).
4. Programa las tareas en segundo plano (§10) y abre el puerto.

`SIGTERM` y `SIGINT` llaman al apagado ordenado de `utils/shutdown.ts`: para las tareas, espera a las peticiones y ejecuciones en curso, cierra el pool al final y sale con 0, o con 1 si tuvo que forzar el cierre.

`app.ts` activa además `trust proxy 1` en producción y responde 404 a las antiguas rutas de ficheros (`/uploads`, `/note-images`, etc.): no se sirve ningún directorio de forma estática.

### 3.3 Autenticación y autorización

- **Contraseñas**: `bcrypt` (10 rondas). El login busca por email normalizado.
- **Sesiones** (`services/sessions.ts`, `services/sessionCredentials.ts`):
  - Token de acceso: JWT HS256 de 10 minutos, en `Authorization: Bearer`. El cliente lo guarda solo en memoria.
  - Refresh token: opaco, en cookie `HttpOnly`, `Secure`, `SameSite=Strict` limitada a `/api/auth`. En la base de datos solo se guarda su resumen SHA-256.
  - Cada refresh rota el token. Reutilizar uno ya gastado revoca la sesión (con una gracia de 5 s en la que se responde 409).
  - La sesión dura 7 días. El logout la revoca; cambiar la contraseña revoca todas.
- **Middleware** (`middleware/auth.ts`): verifica el JWT y comprueba en la base de datos que la sesión sigue viva.
- **Imágenes**: cookie `media_token` de 5 minutos, limitada a `/api/media`.
- **CSRF** (`middleware/csrf.ts`): las peticiones que modifican exigen `X-Requested-With: XMLHttpRequest` y un `Origin` permitido.
- **Roles en grupos**: `owner`, `admin` y `member`, con restricción `CHECK` y un único propietario por grupo.

### 3.4 Validación de entrada

- `middleware/validate.ts` aplica los esquemas Zod de `validation/schemas/` a body, params y query. Los esquemas de objeto son estrictos: un campo no previsto se rechaza.
- Un fallo de validación responde 400 con `code: VALIDATION_ERROR` y la lista de campos.
- El texto se guarda literal; el cliente nunca lo interpreta como HTML.
- El login solo exige una contraseña no vacía (usuarios antiguos); registro, cambio y reset exigen una robusta.

### 3.5 Manejo de errores

- `errors/AppError.ts` define la jerarquía con `statusCode` y `code`.
- `middleware/errorHandler.ts` convierte a `{ success: false, error: { message, code } }`, incluidos JSON inválido, cuerpo demasiado grande, errores de Multer, de JWT y de PostgreSQL. Algunas respuestas de middleware no incluyen `success`.

### 3.6 Rate limiting

Limitador propio en memoria (`middleware/rateLimiter.ts`), activo en todos los entornos. Responde 429 `RATE_LIMITED` con `Retry-After`. Los máximos se pueden ajustar con las variables `RATE_LIMIT_*`.

| Ámbito                        | Ventana | Máx  | Clave            |
| ----------------------------- | ------- | ---- | ---------------- |
| Todo `/api`                   | 1 min   | 6000 | IP               |
| General autenticado           | 1 min   | 300  | usuario          |
| Búsqueda de usuarios          | 1 min   | 30   | usuario          |
| Subida de adjuntos            | 10 min  | 20   | usuario          |
| Descarga de medios            | 1 min   | 120  | usuario          |
| Login (intentos fallidos)     | 15 min  | 100  | IP               |
| Login (intentos fallidos)     | 15 min  | 10   | cuenta           |
| Registro                      | 1 h     | 30   | IP               |
| Contacto                      | 1 h     | 5    | IP               |
| Pedir reset                   | 1 h     | 100  | IP               |
| Pedir reset                   | 1 h     | 3    | cuenta           |
| Validar token de reset        | 15 min  | 30   | IP               |
| Confirmar reset               | 15 min  | 30   | IP               |

### 3.7 Imágenes adjuntas

- Una imagen por petición (campo `image`), hasta 10 MB; JPEG, PNG, GIF o WebP. Máximo 10 por nota.
- Se inspecciona y se recodifica con `sharp`, y se guarda bajo `UPLOADS_DIR`.
- Cuota: 250 MB de espacio personal y 1 GB por grupo.
- Se sube primero como pendiente (caduca a las 24 h) y después se asocia a una nota o al perfil.
- Los ficheros solo salen por `/api/media`, que comprueba sesión y permiso y responde con `private, no-store`. No admite `Range`.
- El borrado de ficheros se encola en `file_deletion_jobs` y lo hace el worker de adjuntos.

`middleware/upload.ts` es un Multer anterior que hoy solo usan los tests.

### 3.8 Servicios y tareas

- `services/emailService.ts`: recordatorio (plantillas EJS), contacto (texto plano) y recuperación de contraseña. `services/emailTransport.ts` elige SMTP propio o Gmail.
- `email/`: cola `email_jobs` con reintentos y reserva de 5 minutos por envío.
- `reminders/`: repeticiones y avisos; las horas de envío se calculan en `Europe/Madrid`.
- `utils/cleanupTasks.ts`: purga a las 3:00 las notas que llevan más de 30 días en la papelera.

### 3.9 Logging

`config/logger.ts` (Winston) escribe solo en la consola (stdout), en JSON en producción. Redacta los campos sensibles antes de escribir. Quedan algunos `console.*` directos (ver `pending-tasks.md`).

### 3.10 Persistencia

- `config/dbConfig.ts` construye el `pg.Pool`: tamaño, inactividad y tiempo de conexión configurables, TLS opcional con `DB_SSL` y `DB_SSL_CA`.
- No hay ORM ni capa de repositorio general: controllers y servicios lanzan SQL parametrizado.
- Las migraciones las aplica `src/migrate.ts`, que anota cada una con su SHA-256 en `schema_migrations`. Ver `backend/migrations/README.md`.

---

## 4. Frontend — diseño en capas

### 4.1 Árbol de providers

```
index.tsx
└── App.tsx
    └── ErrorBoundary
        └── AuthProvider
            ├── ConfirmHost
            └── SettingsProvider
                └── Router
                    ├── SessionGuard
                    ├── ThemeLoader, Toaster
                    └── Shell (FoldersProvider, navegación)
                        └── Routes
                            ├── Públicas:  /, /login, /forgot-password, /reset-password
                            └── Privadas:  /notes, /trash, /reminders, /settings, /groups
```

`NotesProvider` se monta dentro de `pages/Notes.tsx`, no a nivel de aplicación.

### 4.2 Routing y sesión

- `react-router-dom` 7; las páginas se cargan de forma diferida con `Suspense`. Cualquier otra ruta lleva a `/`.
- `PrivateRoute` usa `useAuth()`. Al recargar, espera al refresh silencioso antes de decidir y recuerda la ruta a la que se quería ir.
- `SessionGuard` atiende la caducidad de sesión y conserva la ruta de vuelta y los borradores.

### 4.3 Estado compartido

| Contexto          | Responsabilidad                                  |
| ----------------- | ------------------------------------------------ |
| `AuthContext`     | Usuario, sesión y logout                         |
| `SettingsContext` | Tema, orden, página inicial y confirmar borrado  |
| `FoldersContext`  | Carpetas personales                              |
| `NotesContext`    | Estado y acciones de la página de notas          |

No se usan librerías de estado externas.

### 4.4 Capa de servicios

- `services/api.ts`: instancia de axios con `baseURL = VITE_API_URL`, `withCredentials` y `X-Requested-With`. Añade el token de acceso y, ante un 401, hace un único refresh coordinado (`sessionCoordinator`); si falla, cierra la sesión y avisa a `SessionGuard`.
- `services/tokenStore.ts`: el token de acceso vive solo en memoria.
- `localStorage` guarda datos no secretos, como el usuario, el tema o la vista elegida.

### 4.5 Estilos

- Tailwind CSS 4 junto a ficheros `.css` por página en `styles/`.
- Hoy solo hay aspecto oscuro: la preferencia de tema se guarda, pero no cambia los colores.

### 4.6 Accesibilidad y UX

- Los diálogos comparten `components/Dialog.tsx` (`role="dialog"`, `aria-modal`).
- `react-hot-toast` para avisos y `ErrorBoundary` para fallos de render.
- No hay i18n: los textos están en español.

### 4.7 Sanitización

- Ningún texto del usuario se inserta como HTML. Al imprimir, `utils/printDocument.ts` construye el documento con `createElement` y `textContent`, y le pone una política CSP propia.

---

## 5. Modelo de datos

El esquema es la suma de `backend/migrations/` en orden: `000_baseline.sql` y las migraciones hasta la 016.

### 5.1 Inventario de tablas

**Usuarios y sesiones**

| Tabla                  | Notas clave                                                  |
| ---------------------- | ------------------------------------------------------------ |
| `users`                | `username_key` y `email_key` normalizados, `auth_version`    |
| `settings`             | Una fila por usuario                                         |
| `auth_sessions`        | Sesiones revocables                                          |
| `auth_refresh_digests` | Resúmenes de los refresh tokens                              |
| `auth_reset_digests`   | Resúmenes de los tokens de recuperación                      |
| `email_jobs`           | Cola de correo (`reminder`, `password_reset`)                |

**Notas personales**

| Tabla              | Notas clave                                           |
| ------------------ | ----------------------------------------------------- |
| `notes`            | Borrado suave, `version` para detectar conflictos     |
| `note_groups`      | Carpetas personales                                   |
| `note_group_items` | Puente notas y carpetas, con `owner_id`               |
| `shared_notes`     | Compartición con `can_edit` e `include_images`        |

**Imágenes**

| Tabla                                                               | Notas clave                  |
| ------------------------------------------------------------------- | ---------------------------- |
| `attachments`, `attachment_scopes`                                  | Ficheros y a quién cuentan   |
| `note_attachments`, `group_note_attachments`, `profile_attachments` | Dónde se usa cada imagen     |
| `attachment_budget`, `attachment_reservations`, `attachment_inventory` | Cuotas y espacio          |
| `attachment_legacy_refs`                                            | Referencias antiguas         |
| `file_deletion_jobs`                                                | Borrado de ficheros en cola  |

**Recordatorios**

| Tabla                 | Notas clave                                                                 |
| --------------------- | --------------------------------------------------------------------------- |
| `reminders`           | Fecha, `has_time`, `send_email`, serie, aviso previo, carpeta, nota, pasos  |
| `reminder_recurrence` | Regla de la serie: frecuencia, intervalo, días y fin                        |
| `reminder_status`     | 1 pendiente, 2 completado, 3 cancelado                                      |

**Grupos colaborativos**

| Tabla               | Notas clave                                                        |
| ------------------- | ------------------------------------------------------------------ |
| `user_groups`       | `owner_id`                                                         |
| `group_members`     | Rol con `CHECK`; un solo `owner`                                   |
| `group_invitations` | Caducan a las 168 h                                                |
| `group_notes`       | `user_id` puede ser nulo si la cuenta autora se eliminó            |

### 5.2 Relaciones principales

```
users ─┬─ settings, auth_sessions
       ├─ notes ─┬─ shared_notes
       │         └─ note_group_items ── note_groups
       ├─ reminders ── reminder_recurrence (por serie)
       └─ group_members ── user_groups ─┬─ group_notes
                                        └─ group_invitations
```

### 5.3 Vistas

`v_shared_notes`, `v_group_notes`, `v_reminders`, `attachment_scope_usage`, `attachment_physical_usage` y `attachment_storage_usage`.

---

## 6. Seguridad transversal

| Vector           | Control                                                                 |
| ---------------- | ----------------------------------------------------------------------- |
| Inyección SQL    | Consultas parametrizadas con `pg`                                       |
| XSS              | Texto nunca interpretado como HTML; CSP                                 |
| CSRF             | `X-Requested-With` y `Origin`; cookies `SameSite=Strict`                |
| Sesiones         | Acceso de 10 min en memoria, refresh rotatorio, revocación en BD        |
| Fuerza bruta     | Límites por IP y por cuenta (§3.6)                                      |
| Subidas          | Tipo y tamaño limitados, recodificado, cuotas                           |
| Acceso a ficheros| Solo por `/api/media`, con sesión y permiso                             |
| Contraseñas      | bcrypt 10; 8+ caracteres con mayúscula, minúscula y número              |
| Recuperación     | Token de un solo uso, 1 h, solo se guarda su resumen                    |
| Cabeceras        | Helmet; CSP y HSTS en producción                                        |
| CORS             | Lista de orígenes (`ALLOWED_ORIGINS`)                                   |
| TLS a la BD      | Opcional (`DB_SSL`)                                                     |
| Logs             | Redacción de campos sensibles                                           |

Las incidencias abiertas están en [`pending-tasks.md`](./pending-tasks.md).

---

## 7. Infraestructura y despliegue

El procedimiento completo está en [`despliegue.md`](./despliegue.md).

### 7.1 Docker Compose

| Servicio       | Función                                                                  |
| -------------- | ------------------------------------------------------------------------ |
| `postgres`     | Base de datos, sin puertos publicados                                    |
| `migrate`      | Aplica las migraciones y termina                                         |
| `uploads-perms`| Ajusta los permisos del volumen de subidas                               |
| `backend`      | API en `127.0.0.1:3001`, usuario `node`, volumen `uploads_data`          |
| `frontend`     | nginx sin privilegios en `127.0.0.1:8080`                                |

### 7.2 Backend

- `npm run build` y `npm start` ejecutan `dist/index.js`.
- En desarrollo, `npm run dev` (nodemon).

### 7.3 Frontend

- `vite build` genera `frontend/dist/`.
- `VITE_API_URL` se fija al construir.

### 7.4 CI

`.github/workflows/ci.yml` (Node 24): tipos, lint, tests y build de backend y frontend, pruebas con PostgreSQL, extremo a extremo con Playwright sobre Docker, pruebas de adjuntos en arm64 y `npm audit` (informativo).

---

## 8. Decisiones de diseño y trade-offs

1. **Sin ORM**: SQL directo con `pg`. Control y sencillez a cambio de SQL repetido.
2. **JWT corto y sesión en BD**: la revocación es inmediata a cambio de una consulta por petición autenticada.
3. **Refresh rotatorio en cookie**: el JavaScript no puede leerlo y su reutilización se detecta.
4. **Migraciones propias**: `.sql` numerados con comprobación de SHA-256.
5. **Imágenes en disco local**: simple, pero impide escalar el backend en horizontal.
6. **Tareas en el propio proceso**: sin broker; las colas viven en PostgreSQL.
7. **Rate limiting en memoria**: se reinicia con el proceso y no se comparte entre instancias.
8. **Sin librería de estado global**: contextos y hooks bastan.

---

## 9. Configuración y variables de entorno

La validación está en `backend/src/config/env.ts`; las plantillas, en `backend/.env.example` y `.env.docker.example`. La tabla completa está en [`documentation.md`](./documentation.md#2-variables-de-entorno).

Los `.env` reales no se versionan.

---

## 10. Tareas en segundo plano

| Tarea                               | Frecuencia           |
| ----------------------------------- | -------------------- |
| Limpieza de sesiones y de resets    | Cada 24 h            |
| Purga de la papelera (más de 30 días) | Cada día a las 3:00 |
| Worker de correo                    | Cada 60 s            |
| Worker de adjuntos                  | Continuo             |
| Worker de recordatorios             | Cada 60 s            |

---

## 11. Resumen

Capas claras en el backend, validación estricta, sesiones revocables, imágenes privadas, migraciones versionadas y CI. Los límites principales son el almacenamiento en disco local, el rate limiting en memoria y la falta de i18n. El detalle está en [`pending-tasks.md`](./pending-tasks.md) y la referencia de la API en [`documentation.md`](./documentation.md).
