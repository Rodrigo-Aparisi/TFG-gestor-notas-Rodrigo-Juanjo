# Lavado C: fiabilidad (diseño)

Estado: APROBADO por Nix el 2026-12-22, con los fallos nuevos V1 a V5 dentro. Base: ea2c0d4.
Lista completa de fallos: `C-funciones-rotas.md` (carpeta de evidencias). Los códigos G, N, S, R, A, P, H, L y X son de ahí.

## Objetivo
Que ningún botón mienta ni pierda datos, y que los avisos por correo lleguen una vez y a tiempo. Una sola entrega.

## 1. No perder datos
- Solo se guarda si el texto cambió, y solo se envían los campos cambiados. "Guardado" sale solo si el servidor respondió bien (N5, S1).
- Si falla, el texto se queda en la tarjeta con "No se ha guardado" y un botón "Reintentar" (N5, G6). Vale igual para notas, compartidas y de grupo.
- Choques: columna nueva `notes.version` (entero, sube con cada cambio de título o contenido). El guardado lleva la versión de partida; si ya no es la actual, el servidor responde 409 `NOTE_CONFLICT` con la nota actual y la pantalla deja elegir entre "Usar la mía" y "Ver la otra". Sin versión (pestaña abierta antes del despliegue) se acepta como hoy.
- Tras guardar se limpia el borrador local, para que se vean los cambios ajenos (N6). La respuesta no pisa lo que se está escribiendo ni quita las imágenes (G6).
- La pantalla de notas pide todas, no 50 (K-26). El título se puede vaciar mientras se escribe, pero no guardar vacío: se avisa y no se pierde el resto (N1).
- Recordatorios: el segundo conserva el día elegido (R1); editar desde el popup del día conserva estado y aviso (R9, R10); una fecha vacía o una hora ya pasada se explican en castellano (R5, V3) y un cambio de mes en día 31 no salta de mes (R6).

## 2. Correos fiables
- Tabla nueva `email_jobs`: tipo, usuario, recordatorio (único, borrado en cascada), hora de envío, hora límite, intentos, próximo intento, reserva y enviado. No guarda direcciones, textos ni enlaces.
- Crear, editar, completar o borrar un recordatorio actualiza su fila en la misma transacción.
- Hora de envío: 1 h antes; sin hora, la víspera a las 9:00 (Madrid). Si esa hora ya pasó, se envía enseguida. Límite: la hora del recordatorio; sin hora, el final de ese día.
- Un proceso revisa cada minuto, reserva con `FOR UPDATE SKIP LOCKED` y reintenta a 1, 5, 15 y 30 min y después cada hora hasta el límite. Sigue el patrón de `attachments/worker.ts` y del apagado ordenado.
- Repetición posible solo si el proceso muere entre el envío y la marca. Aceptado por Nix.
- Restablecer clave: la petición deja una fila y responde lo mismo de siempre, exista o no la cuenta; el enlace se crea al enviar. Límite: 1 h desde la petición.
- Migración: los recordatorios cuya hora de envío ya pasó entran como enviados, para no soltar avisos antiguos.
- Los correos sin hora no inventan una.

## 3. Grupos
- "Salir del grupo" para todos. Miembro: sale, con texto propio. Propietario con miembros: elige a quién se lo cede y sale, en una sola transacción. Propietario solo: se le ofrece eliminarlo (G1). El e2e `propiedad-y-baja` cambia con esto.
- El lápiz abre el grupo pulsado (G2). Nombre y descripción van en una petición, el modal espera la respuesta y la pantalla se refresca (G3). Crear grupo está siempre visible (G9). El enlace `?group=` solo elige al entrar (G8).
- Un rol que falla vuelve al anterior (G4). Las listas se ven al pulsarlas (G5, S2). Se quita la marca en notas de grupo (G7).
- Una nota de grupo la editan y borran su autor, el propietario y los administradores, como ya exige el servidor. Los demás la ven de solo lectura, sin botones que fallan (V1). El lápiz del grupo solo sale a quien puede usarlo (V2).
- Si te expulsan mientras miras el grupo, se cierra con "Ya no formas parte de este grupo" (V4).
- Un fallo de base de datos en grupos personales responde con error normal y no deja la petición colgada.

## 4. Botones y mensajes
- Buscador, fecha y orden se mantienen al guardar, fijar o eliminar (N3); "Por fijadas" y "Por modificación" hacen lo que dicen (N7); los meses no se saltan (N8). Al elegir color en el grupo nuevo, el foco no vuelve al nombre (N10).
- Añadir varias notas a un grupo da un solo aviso con el resultado real (N2). Desmarcar tras una acción se guarda en el servidor.
- Los formularios se cierran solo si se creó (N9, G11). "Exportar" funciona en compartidas de solo lectura y no aparece en una nota sin crear (S4, N11).
- Papelera: se quitan los botones muertos (P1). Recordatorios: "Ver más" abre el día elegido, también desde la vista semanal, un solo "¿seguro?", el buscador mira todos, y se quita el calendario completo (R2 a R8, R11).
- Portada y acceso: "Registrarse" abre el registro, el carrusel sigue, y los botones se bloquean mientras envían (H1, L1).
- Errores: el servidor usa siempre `{error: {message, code}}`; la pantalla lo lee con `getFriendlyErrorMessage`, también para el formato antiguo (A1 a A3). JSON malo da 400, tamaño excesivo 413, CORS 403 (X2). "Cargando", "vacío" y "no se pudo cargar" son tres mensajes distintos (X1, S3, N4, R3). Un fallo grave muestra una página con "Recargar".
- Privacidad: se quitan las tres menciones a IA (Ollama y Tesseract), que la aplicación no usa (V5).

## 5. Base de datos
- Una fila de ajustes por usuario: se queda la más reciente y se añade la restricción única. Antes de producción se cuentan las repetidas y se le dice a Nix.
- Las migraciones empiezan en 012.

## Fuera de C
Zona horaria por usuario, y marca personal o compartida en grupos: E. X3 se deja como está.

## Pruebas
Cada fallo de la lista lleva una prueba que falla antes y pasa después. PostgreSQL real para versiones, correos, cesión y ajustes; Playwright para lo que se ve. Los tiempos se miden en el build.
