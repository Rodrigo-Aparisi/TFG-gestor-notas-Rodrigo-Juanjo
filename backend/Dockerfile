# ── Build stage ────────────────────────────────────────────────────────────────
FROM node:18-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

# ── Runtime stage ──────────────────────────────────────────────────────────────
FROM node:18-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./
# Migraciones y manifiesto de adopción para el servicio migrate (node dist/migrate.js, K-22)
COPY --from=builder /app/migrations ./migrations

# Raíz de los ficheros subidos (K-10): compose monta aquí el volumen uploads_data. Las plantillas
# de correo van en dist/templates (las copia el postbuild, K-09).
ENV UPLOADS_DIR=/app/uploads
RUN mkdir -p uploads/profile-images uploads/note-images uploads/group-note-images

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3001/api/health 2>/dev/null || exit 1

CMD ["node", "dist/index.js"]
