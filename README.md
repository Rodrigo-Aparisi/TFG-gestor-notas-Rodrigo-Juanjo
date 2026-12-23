# Olympus Scribe — Gestor de Notas y Recordatorios

Aplicación web para gestionar notas personales, recordatorios y grupos colaborativos de usuarios. Desarrollada como Trabajo de Fin de Grado (TFG) por Rodrigo y Juanjo.

---

## Funcionalidades principales

- **Notas**: creación, edición, borrado suave con papelera (30 días), fijado (pin), marcado, imágenes adjuntas privadas, exportación a PDF/TXT, ordenación personalizable.
- **Notas compartidas**: compartir notas con otros usuarios con permisos de solo lectura o edición.
- **Grupos de notas**: organizar notas propias en carpetas/grupos.
- **Grupos de usuarios**: espacios colaborativos con roles (owner, admin, member), notas compartidas de grupo, invitaciones que el destinatario acepta o rechaza (caducan a los 7 días).
- **Recordatorios**: vistas de lista y semana con calendario mensual, repeticiones (diaria, semanal, mensual o anual), pasos, enlace a una nota o carpeta, búsqueda por texto, estados (pendiente, completado, cancelado) y aviso por email opcional.
- **Cuenta**: perfil con avatar, cambio de contraseña, eliminación de cuenta.
- **Recuperación de contraseña**: flujo completo por email con token de un solo uso (TTL 1 hora).

---

## Stack tecnológico

| Capa | Tecnología | Versión |
|---|---|---|
| Frontend | React | 18.3.1 |
| Frontend | TypeScript | 5.9.3 |
| Frontend | Vite | 8.4.3 |
| Frontend | Tailwind CSS | 4.3.5 |
| Frontend | react-router-dom | 7.18.7 |
| Frontend | react-hook-form | 7.93.0 |
| Frontend | react-hot-toast | 2.6.1 |
| Frontend | axios | 1.22.0 |
| Backend | Node.js | 24 (`>=24 <25`) |
| Backend | Express | 4.22.3 |
| Backend | TypeScript | 5.9.3 |
| Backend | pg (node-postgres) | 8.23.1 |
| Backend | Zod | 4.1.13 |
| Backend | jsonwebtoken | 9.0.3 |
| Backend | bcrypt | 6.0.0 |
| Backend | Nodemailer | 10.6.7 |
| Backend | Multer | 2.5.0 |
| Backend | Helmet | 8.3.1 |
| Backend | Winston | 3.19.0 |
| Backend | sharp | 0.35.6 |
| Base de datos | PostgreSQL | 16 (la de Docker y la CI) |
| Testing | Jest + Supertest | backend |
| Testing | Vitest + Testing Library | frontend |
| Testing | Playwright | `e2e/` |

---

## Requisitos previos

- **Node.js** 24 (`.nvmrc`; los `package.json` piden `>=24 <25`)
- **npm** >= 9
- **PostgreSQL** 16 en ejecución local o remota (o solo Docker, ver [Docker](#docker))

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

# Lo que corre la CI (tipos, lint, tests, build; necesita PostgreSQL de pruebas)
scripts/gate.sh

# Extremo a extremo con Playwright (necesita Docker)
scripts/e2e.sh

# Compilar TypeScript (backend)
cd backend
npm run build
```

---

## Variables de entorno

### Backend — `backend/.env`

Copia `backend/.env.example` a `backend/.env` y rellena los valores. Las variables están validadas con Zod al arrancar (`src/config/env.ts`): si falta alguna obligatoria, el servidor no arranca. En producción también lo son `ALLOWED_ORIGINS` y `API_URL`.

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

# CORS y CSRF (lista separada por comas; tiene prioridad sobre FRONTEND_URL)
FRONTEND_URL=http://localhost:3000
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173

# Email: Gmail con app password (https://myaccount.google.com/apppasswords)
# o un servidor propio con SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS y MAIL_FROM
EMAIL_USER=tu_email@gmail.com
EMAIL_APP_PASSWORD=tu_app_password_de_gmail

# URLs públicas (para construir links en emails y URLs de imágenes)
APP_URL=http://localhost:3000
API_URL=http://localhost:3001   # obligatoria en producción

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
│       ├── attachments/     # Imágenes adjuntas: recodificado, cuotas, limpieza
│       ├── config/          # Variables de entorno, base de datos, logger, subidas
│       ├── controllers/     # auth, account, password, reminder, note/, usergroup/
│       ├── email/           # Cola de correos y su worker
│       ├── errors/          # AppError y derivadas
│       ├── media/           # Sesión de medios (imágenes privadas)
│       ├── middleware/      # auth, csrf, validate, rateLimiter, errorHandler...
│       ├── migrator/        # Ejecutor de migraciones
│       ├── reminders/       # Recordatorios y repeticiones
│       ├── routes/
│       ├── services/        # Sesiones, correo, grupos, invitaciones...
│       ├── validation/schemas/  # Esquemas Zod
│       ├── app.ts           # Express: middlewares y rutas
│       └── index.ts         # Arranque, tareas en segundo plano y apagado
├── frontend/
│   └── src/
│       ├── components/      # Layout, Auth, Notes, Reminders, UserGroups
│       ├── contexts/        # Auth, Folders, Notes, Settings
│       ├── hooks/
│       ├── pages/           # Home, Login, Notes, Reminders, Groups, Trash, settings...
│       ├── services/        # api.ts (axios), sesión, adjuntos...
│       ├── styles/
│       └── utils/
├── e2e/                     # Pruebas Playwright
├── scripts/                 # gate.sh y e2e.sh
├── docs/
│   ├── architecture.md      # Arquitectura técnica y decisiones de diseño
│   ├── documentation.md     # Referencia de la API REST y guía funcional
│   ├── despliegue.md        # Despliegue, copias y restauración
│   ├── OBSIDIAN.md          # Guía para tener las notas en Obsidian
│   └── pending-tasks.md     # Tareas pendientes y deuda técnica
└── docker-compose.yml       # postgres, migrate, uploads-perms, backend y frontend
```

---

## Docker

`docker-compose.yml` levanta la aplicación entera: `postgres`, `uploads-perms` (deja el volumen de ficheros
subidos a nombre del usuario sin privilegios del backend), `migrate`, `backend` y `frontend` (nginx), que se sirve
en `127.0.0.1:8080` (`FRONTEND_BIND` y `FRONTEND_PORT` lo cambian):

```bash
cp .env.docker.example .env   # rellena al menos DB_PASSWORD, JWT_SECRET y API_URL
docker compose up -d
```

Despliegue en el servidor, copias y restauración: [docs/despliegue.md](docs/despliegue.md).

---

## Documentación adicional

- [Arquitectura técnica](docs/architecture.md)
- [Referencia de la API y guía funcional](docs/documentation.md)
- [Tareas pendientes y deuda técnica](docs/pending-tasks.md)
- [Despliegue, copias y restauración](docs/despliegue.md)
- [Tus notas en Obsidian](docs/OBSIDIAN.md)
- [Cómo contribuir](CONTRIBUTING.md)
- [Política de seguridad](SECURITY.md)

---

## Licencia

Proyecto académico — TFG Universidad. Uso restringido a fines educativos.
