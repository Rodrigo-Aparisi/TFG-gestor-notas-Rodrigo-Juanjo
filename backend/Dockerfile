# ── Build stage: dependencias completas y compilación ──────────────────────────
FROM node:24.24.0-alpine3.25 AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

# ── Dependencias de producción: sin devDependencies (jest, ts-node, eslint...) ──
# bcrypt 6 trae binarios precompilados para musl (prebuilds/linux-*/bcrypt.musl.node): no hace
# falta compilar nada en Alpine.
FROM node:24.24.0-alpine3.25 AS deps
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

# ── Runtime stage ──────────────────────────────────────────────────────────────
FROM node:24.24.0-alpine3.25 AS runner
WORKDIR /app

ENV NODE_ENV=production

# Todo lo copiado queda de root y solo lectura para node: el proceso no puede cambiar su código.
COPY --from=deps /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/package.json ./
# Migraciones y manifiesto de adopción para el servicio migrate (node dist/migrate.js, K-22)
COPY --from=builder /app/migrations ./migrations

# Raíz de los ficheros subidos (K-10): compose monta aquí el volumen uploads_data. Es la única
# carpeta de node; se crea vacía para que un volumen nuevo nazca con ese dueño. Las subcarpetas
# las crea la app al arrancar (config/uploads.ts), y en un volumen viejo con ficheros de root
# el servicio uploads-perms de compose les pasa el dueño a node antes de arrancar el backend.
# Las plantillas de correo van en dist/templates (las copia el postbuild, K-09).
ENV UPLOADS_DIR=/app/uploads
RUN install -d -o node -g node /app/uploads

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3001/api/health 2>/dev/null || exit 1

USER node
CMD ["node", "dist/index.js"]
