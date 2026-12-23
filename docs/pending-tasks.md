# Tareas pendientes y deuda técnica — Olympus Scribe

Revisado contra el código el 2026-12-23: solo queda lo que sigue siendo cierto. Las líneas se refieren al código de esa fecha.

Severidades:

- **Crítico**: vulnerabilidad explotable, fallo que rompe funcionalidad en producción o pérdida potencial de datos.
- **Alto**: deuda que degrada seriamente seguridad, fiabilidad o mantenibilidad.
- **Medio**: mejora con impacto visible pero no bloqueante.
- **Bajo**: detalle de calidad o coherencia.

---

## 1. Seguridad

### 1.1 [MEDIO] El inicio de sesión acepta contraseñas débiles antiguas

- **Ubicación**: `backend/src/validation/schemas/user.schema.ts:24` y `:62`.
- **Detalle**: El registro y el cambio exigen la política fuerte; el inicio de sesión solo pide que la contraseña no esté vacía. Una cuenta antigua con contraseña débil sigue entrando.
- **Recomendación**: Pedir el cambio de contraseña a quien no cumpla la política.

### 1.2 [MEDIO] Dependencias con avisos de `npm audit` (estado actual sin comprobar)

- **Ubicación**: `.github/workflows/ci.yml:91`.
- **Detalle**: El propio workflow anota un aviso en `zod` 4.1.13 (GHSA-mrhx-c7xc-m3w5) y por eso el job `audit` no bloquea. No se ha vuelto a ejecutar `npm audit`.
- **Recomendación**: Actualizar `zod` y quitar `continue-on-error`.

### 1.3 [BAJO] El frontend permite estilos en línea en la CSP

- **Ubicación**: `frontend/security-headers.conf:5`.
- **Detalle**: `style-src` incluye `'unsafe-inline'`.
- **Recomendación**: Quitarlo si los estilos en línea se pueden sustituir o firmar.

---

## 2. Fiabilidad

### 2.1 [MEDIO] Sin claves de idempotencia al crear

- **Ubicación**: `backend/src/routes/reminderRoutes.ts:30`, `backend/src/routes/noteRoutes.ts:67`.
- **Detalle**: Si el cliente repite un `POST`, se crea un duplicado.
- **Recomendación**: Aceptar una cabecera `Idempotency-Key`.

### 2.2 [MEDIO] Sin `statement_timeout` en el pool de la aplicación

- **Ubicación**: `backend/src/config/dbConfig.ts:15`.
- **Detalle**: Una consulta colgada retiene su conexión. Solo los scripts de mantenimiento lo fijan.
- **Recomendación**: Añadirlo a la configuración del pool.

### 2.3 [BAJO] `console.*` mezclado con Winston en el backend

- **Ubicación**: `backend/src/controllers/note/NoteCrudController.ts:453`, `backend/src/services/emailService.ts:140`, `backend/src/routes/contact.ts:38`, `backend/src/email/worker.ts:82`, `backend/src/attachments/worker.ts:176`, `backend/src/utils/queryHelpers.ts:51`.
- **Detalle**: Esos mensajes no pasan por el formato ni la redacción del logger y no llevan contexto.
- **Recomendación**: Usar `logger.*`.

---

## 3. Frontend y experiencia

### 3.1 [MEDIO] Las respuestas de la API no se validan en el cliente

- **Ubicación**: `frontend/src/services/api.ts:167`.
- **Detalle**: Los servicios devuelven `response.data` tal cual; un cambio de formato falla en ejecución.
- **Recomendación**: Validar en la capa de servicios.

### 3.2 [MEDIO] Sin traducciones

- **Ubicación**: `frontend/src/pages`, `frontend/src/components`.
- **Detalle**: Los textos están escritos en castellano dentro de los componentes.
- **Recomendación**: Si entra en el alcance, usar un catálogo de textos.

### 3.3 [BAJO] `console.error` en el navegador

- **Ubicación**: `frontend/src/services/api.ts:169`.
- **Detalle**: También se ejecuta en producción.
- **Recomendación**: Un registro de cliente que calle en producción.

### 3.4 [BAJO] Mensajes de error genéricos (sin comprobar)

- **Ubicación**: sin ubicación concreta.
- **Detalle**: No se ha revisado mensaje por mensaje si distinguen la causa.
- **Recomendación**: Asociar `error.code` a un mensaje.

---

## 4. Operativa, pruebas y limpieza

### 4.1 [MEDIO] Los ficheros se guardan en disco local

- **Ubicación**: `backend/src/attachments/storage.ts`, `docker-compose.yml`.
- **Detalle**: Persisten en el volumen `uploads_data`, pero no permiten varias instancias del backend.
- **Recomendación**: Un almacenamiento de objetos si se escala.

### 4.2 [MEDIO] Cobertura sin umbral (porcentaje sin comprobar)

- **Ubicación**: `backend/jest.config.js`, `frontend/vite.config.mts`.
- **Detalle**: Se mide, pero nada falla si baja. No se ha ejecutado la suite en esta revisión.
- **Recomendación**: Fijar un umbral.

### 4.3 [BAJO] El setup de pruebas del frontend oculta avisos de `act()`

- **Ubicación**: `frontend/src/setupTests.ts:53`.
- **Detalle**: Puede tapar problemas de asincronía.
- **Recomendación**: Corregirlos y quitar el filtro.

### 4.4 [BAJO] `middleware/upload.ts` solo lo usan las pruebas

- **Ubicación**: `backend/src/middleware/upload.ts:56`.
- **Detalle**: La aplicación sube ficheros por `backend/src/routes/attachments.ts`.
- **Recomendación**: Borrarlo junto con sus pruebas.

### 4.5 [BAJO] Comentarios en castellano e inglés

- **Ubicación**: `backend/src/app.ts:46`.
- **Detalle**: Mezcla de idiomas en el mismo fichero.
- **Recomendación**: Acordar un idioma.
