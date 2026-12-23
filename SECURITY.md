# Security Policy — Olympus Scribe

## Versiones soportadas

| Versión | Soporte de seguridad |
|---|---|
| rama `main` | Activo |
| ramas de feature | No |

## Reportar una vulnerabilidad

Para reportar una vulnerabilidad de seguridad:

1. **NO abras un issue público** — podría exponer la vulnerabilidad antes de que esté parcheada.
2. Envía un email a rodrigop.aparisi.olivar@gmail.com con el asunto `[SECURITY] <descripción breve>`.
3. Incluye: descripción del problema, pasos para reproducirlo, impacto estimado y, si es posible, un PoC (proof of concept).
4. Recibirás respuesta en menos de 72 horas con el plan de acción.

## Medidas de seguridad implementadas

- Sesiones revocables en base de datos: token de acceso JWT de 10 minutos en memoria y refresh token opaco rotatorio en cookie `HttpOnly`, `Secure`, `SameSite=Strict` (sesión de 7 días).
- Imágenes privadas: cada descarga comprueba la sesión y el permiso.
- Protección CSRF: cabecera `X-Requested-With` y comprobación de `Origin`.
- bcrypt (10 rondas) para el hash de contraseñas.
- Rate limiting en memoria por IP, cuenta o usuario (login, registro, reset de contraseña, contacto, subidas y API).
- Validación de inputs con Zod (`.strict()`).
- Las imágenes subidas se recodifican y se guardan con nombres generados por el servidor.
- CSP restrictiva y HSTS en producción vía Helmet.
- CORS con whitelist explícita (`ALLOWED_ORIGINS`).
- Logs con redacción automática de campos sensibles (`redactSensitive`).
- TLS opcional hacia PostgreSQL (`DB_SSL`, desactivado por defecto).

## Dependencias con vulnerabilidades conocidas

El frontend se construye con Vite: `react-scripts` y sus CVEs transitivas de webpack salieron del proyecto
con esa migración.
