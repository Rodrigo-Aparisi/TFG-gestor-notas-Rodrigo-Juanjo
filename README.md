# Olympus Scribe — Gestor de Notas y Recordatorios

Aplicación web para gestionar notas personales, recordatorios y grupos colaborativos de usuarios. Desarrollada como Trabajo de Fin de Grado (TFG) por Rodrigo y Juanjo.

---

## Funcionalidades principales

- **Notas**: creación, edición, borrado suave con papelera, fijado (pin), marcado, subida de imágenes, exportación a PDF/TXT, ordenación personalizable.
- **Notas compartidas**: compartir notas con otros usuarios con permisos de solo lectura o edición.
- **Grupos de notas**: organizar notas propias en carpetas/grupos.
- **Grupos de usuarios**: espacios colaborativos con roles (owner, admin, member), notas compartidas de grupo, invitación por email.
- **Recordatorios**: calendario mensual/semanal, búsqueda por texto, estados (pendiente, completado, cancelado), notificación por email opcional.
- **Cuenta**: perfil con avatar, cambio de contraseña, ajustes de tema e idioma, eliminación de cuenta.
- **Recuperación de contraseña**: flujo completo por email con token de un solo uso (TTL 1 hora).

---

## Stack tecnológico

| Capa | Tecnología | Versión |
|---|---|---|
| Frontend | React | 18.3.1 |
| Frontend | TypeScript | 5.9.3 |
| Frontend | Vite | 8.4.3 |
| Frontend | Tailwind CSS | 4.0.6 |
| Frontend | react-router-dom | 7.1.3 |
| Frontend | react-hook-form | 7.56.4 |
| Frontend | react-hot-toast | 2.6.0 |
| Frontend | axios | 1.7.9 |
| Frontend | DOMPurify | 3.3.1 |
| Backend | Node.js | 24 (`>=24 <25`) |
| Backend | Express | 4.21.2 |
| Backend | TypeScript | 5.7.3 |
| Backend | pg (node-postgres) | 8.11.3 |
| Backend | Zod | 3.25.76 |
| Backend | jsonwebtoken | 9.0.2 |
| Backend | bcrypt | 6.0.0 |
| Backend | Nodemailer | 10.6.7 |
| Backend | Multer | 1.4.5-lts.1 |
| Backend | Helmet | 8.1.0 |
| Backend | Winston | 3.19.0 |
| Base de datos | PostgreSQL | >= 14 |
| Testing | Jest + Supertest | backend |
| Testing | Vitest + Testing Library | frontend |

---

## Requisitos previos

- **Node.js** 24 (`.nvmrc`; los `package.json` piden `>=24 <25`)
- **npm** >= 9
- **PostgreSQL** >= 14 en ejecución local o remota

---

## Instalación

### 1. Clonar el repositorio

```bash
git clone <url-del-repositorio>
cd TFG-gestor-notas-Rodrigo-Juanjo
```

### 2. Configurar el backend

```bash
cd backend
npm install
```

Crear `backend/.env` con las variables necesarias (ver sección [Variables de entorno](#variables-de-entorno)).

### 3. Inicializar la base de datos

El esquema lo crea el ejecutor de migraciones de `backend/migrations/` (`000_baseline.sql` es el esquema base). Crea la base de datos y, con `backend/.env` listo, aplica las migraciones:

```bash
createdb olympus_scribe
cd backend && npm run migrate
```

> Repetir `npm run migrate` no cambia nada: solo aplica lo que no está en la tabla `schema_migrations`. Con Docker lo hace el servicio `migrate`. Cómo funciona y cómo escribir una migración nueva: [`backend/migrations/README.md`](backend/migrations/README.md).

### 4. Configurar el frontend

```bash
cd ../frontend
npm install
```

Crear `frontend/.env` con `VITE_API_URL=http://localhost:3001/api`.

---

## Ejecución en desarrollo

Abrir dos terminales en paralelo:

```bash
# Terminal 1 — Backend (puerto 3001 por defecto)
cd backend
npm run dev

# Terminal 2 — Frontend (puerto 3000 por defecto)
cd frontend
npm start
```

---

## Tests

```bash
# Tests backend
cd backend
npm test

# Tests frontend
cd frontend
npm test

# Compilar TypeScript (backend)
cd backend
npm run build
```

---

## Variables de entorno

### Backend — `backend/.env`

Copia `backend/.env.example` a `backend/.env` y rellena los valores. Las variables están validadas con Zod al arrancar (`src/config/env.ts`): si falta alguna obligatoria, el servidor no arranca.

```env
# Servidor
PORT=3001
NODE_ENV=development

# Base de datos (variables individuales, no una URL)
DB_HOST=localhost
DB_PORT=5432
DB_USER=tu_usuario_db
DB_PASSWORD=tu_contraseña_db
DB_NAME=olympus_scribe

# Autenticación JWT (mínimo 32 caracteres; genera uno seguro con:
#   node -e "console.log(require('crypto').randomBytes(64).toString('hex'))")
JWT_SECRET=tu_secreto_jwt_de_al_menos_32_caracteres

# CORS (lista separada por comas; tiene prioridad sobre FRONTEND_URL)
FRONTEND_URL=http://localhost:3000
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173

# Email (Gmail con app password: https://myaccount.google.com/apppasswords)
EMAIL_USER=tu_email@gmail.com
EMAIL_APP_PASSWORD=tu_app_password_de_gmail

# URLs públicas (para construir links en emails y URLs de imágenes)
APP_URL=http://localhost:3000
APP_URL_2=http://localhost:3001

# Logging y pool de PostgreSQL (opcionales)
LOG_LEVEL=info
PG_POOL_MAX=10
PG_IDLE_TIMEOUT=30000
PG_CONN_TIMEOUT=2000
```

### Frontend — `frontend/.env`

```env
# URL base de la API REST
VITE_API_URL=http://localhost:3001/api
```

---

## Estructura del proyecto

```
TFG-gestor-notas-Rodrigo-Juanjo/
├── backend/
│   ├── migrations/          # Esquema: 000 (base) en adelante y su manifiesto de adopción
│   └── src/
│       ├── config/          # Multer, logger, configuraciones
│       ├── controllers/     # Lógica de negocio
│       │   ├── auth.controller.ts
│       │   ├── accountController.ts
│       │   ├── passwordController.ts
│       │   ├── reminderController.ts
│       │   ├── note/        # NoteCrudController, NoteSharingController, NoteGroupController
│       │   └── usergroup/   # UserGroupCrudController, GroupMemberController, GroupNoteController
│       ├── errors/          # AppError, BadRequestError, NotFoundError, etc.
│       ├── middleware/      # auth, validate, rateLimiter, upload
│       ├── models/          # Tipos TypeScript y modelo Reminder
│       ├── routes/          # auth, noteRoutes, reminderRoutes, userGroupsRoutes, accountRoutes...
│       ├── services/        # emailService, emailSchedulerService
│       ├── utils/           # queryHelpers, urlHelpers, pathHelpers
│       ├── validation/
│       │   └── schemas/     # Zod schemas: user, note, reminder, group
│       └── index.ts         # Entrada principal, registro de rutas
├── frontend/
│   └── src/
│       ├── components/
│       │   ├── Layout/      # Header
│       │   ├── Notes/       # NoteCard, NotesGrid, CreateNoteForm, ShareNote...
│       │   ├── Reminders/   # ReminderCard, ReminderForm, CalendarGrid, WeekView...
│       │   └── UserGroups/  # GroupNotes, AddMemberModal, CreateGroupModal...
│       ├── contexts/        # AuthContext, NotesContext, SettingsContext
│       ├── hooks/           # useNotes, useUserGroups, useNoteGroups, useProfileImage...
│       ├── pages/           # Login, Notes, Reminders, Groups, Trash, settings...
│       ├── services/        # api.ts (axios + interceptores JWT), auth.ts
│       ├── styles/          # CSS por página
│       ├── types/           # Interfaces TypeScript globales
│       └── utils/           # exportHelpers, sanitize
├── docs/
│   ├── architecture.md      # Arquitectura técnica y decisiones de diseño
│   ├── documentation.md     # Referencia de la API REST y guía funcional
│   └── pending-tasks.md     # Tareas pendientes y deuda técnica
└── docker-compose.yml       # postgres, migrate, backend y frontend
```

---

## Docker

`docker-compose.yml` levanta la aplicación entera: `postgres`, `uploads-perms` (deja el volumen de ficheros
subidos a nombre del usuario sin privilegios del backend), `migrate`, `backend` y `frontend` (nginx), que se sirve
en `127.0.0.1:8080` (`FRONTEND_BIND` y `FRONTEND_PORT` lo cambian):

```bash
docker compose up -d
```

Despliegue en el servidor, copias y restauración: [docs/despliegue.md](docs/despliegue.md).

---

## Documentación adicional

- [Arquitectura técnica](docs/architecture.md)
- [Referencia de la API y guía funcional](docs/documentation.md)
- [Tareas pendientes y deuda técnica](docs/pending-tasks.md)
- [Despliegue, copias y restauración](docs/despliegue.md)
- [Cómo contribuir](CONTRIBUTING.md)
- [Política de seguridad](SECURITY.md)

---

## Licencia

Proyecto académico — TFG Universidad. Uso restringido a fines educativos.
