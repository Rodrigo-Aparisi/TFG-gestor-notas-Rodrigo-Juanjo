# ── Build stage ────────────────────────────────────────────────────────────────
FROM node:24.24.0-alpine3.25 AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

ARG VITE_API_URL=http://localhost:3001/api
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

# ── Runtime stage ──────────────────────────────────────────────────────────────
# nginx sin root (usuario nginx): escucha en el 8080 (plan A5, decisión 3)
FROM nginxinc/nginx-unprivileged:1.31.7-alpine3.24 AS runner

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY security-headers.conf /etc/nginx/security-headers.conf

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/ 2>/dev/null || exit 1

CMD ["nginx", "-g", "daemon off;"]
