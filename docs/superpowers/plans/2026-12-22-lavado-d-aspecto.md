# Lavado D: aspecto, facilidad de uso, accesibilidad y textos (plan de implementación)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking.

> **Plan corto a propósito** (regla de Nix del 2026-12-15): fija decisiones, ficheros, contratos y pruebas; no trae
> el código escrito ni fase de medición. "Se mide en el build" lo mide quien construye y lo anota en su informe.

**Goal:** Que la web se vea entera en cualquier pantalla, parezca una sola aplicación y se pueda usar con teclado.

**Architecture:** Casi todo es frontend. La entrega 1 arregla en su sitio; la 2 pone los colores en `index.css`, encierra
cada hoja en su página y añade un menú común; la 3 añade una ventana de confirmar común y corrige nombres, foco, textos y
plantillas de correo.

**Tech Stack:** React 18, TypeScript 5.9, Vite 8, Tailwind 4 y CSS propio; Vitest y Playwright; Nodemailer y EJS. Sin
dependencias nuevas: los `package-lock.json` no cambian.

**Spec:** `docs/superpowers/specs/2026-12-22-lavado-d-aspecto-design.md`.

## Global Constraints

- Ramas desde `lavado`, una tras otra: `lavado-d/1-roto` y `lavado-d/2-estilo` (construye Claude, revisa Codex) y
  `lavado-d/3-accesible` (construye Codex, revisa Claude). Un solo dueño de la copia de trabajo cada vez.
- Nada entra en `lavado` ni en producción sin el OK de Nix, entrega por entrega. Sin push salvo que Nix lo pida.
- npm solo en contenedor `node:24`, como el usuario del host. No se lee ningún `.env` real; pruebas con `.env.ci`.
- Cada prueba nueva se ve fallar una vez y pasar una vez. Suites completas y e2e, una vez por entrega, en el commit final.
- Una prueba que ya existe puede cambiar cómo llega a un botón, nunca lo que comprueba. Única excepción: la firma del
  correo (`emailPrivacy.test.ts:63`), que la spec cambia a Olympus Scribe; el resto de esa prueba queda igual.
- Textos en castellano, sin emojis. Commits en castellano, WIP por paso. Nunca `.beads/`.
- Solo lo que está en la spec. Un fallo nuevo se anota y se enseña a Nix.

## Decisiones de este plan

1. **Quitar antes que añadir.** Las reglas repetidas de la semana (`reminders.css`) y de las herramientas (`notes.css`) se
   juntan en una; no se pone otra capa encima. Ningún `!important` nuevo. Se borra solo lo repetido de lo que se toca.
2. **Columnas de tarjetas** en `utils/noteColumns.ts`, para Notas, Compartidas, Papelera y `useUIEffects.tsx:15`, que
   hoy lleva un 5 escrito a mano. Tarjeta de 240 px como mínimo, salvo en pantallas más estrechas. Los cortes se miden en
   el build. Las notas de grupo usan lo mismo si hoy se cortan.
3. **La semana** es un solo componente para escritorio y móvil: cambia el CSS, no el HTML. Columnas `minmax(0, 1fr)`; bajo
   768 px, una columna. Se quitan el envoltorio repetido de `Header.tsx:211` y la propiedad `isInPopup`, que nadie pasa.
4. **Los colores** van en `@theme` de `index.css`. Las variables viejas (`--dorado`, `--theme-*`, `--note-*`) apuntan a las
   nuevas hasta que ninguna hoja las use; entonces se borran. Los oros sueltos desaparecen. `themeService` deja de escribir
   `--theme-*` en la página, porque eso gana a cualquier hoja: conserva la clase de `body` y lo guardado. Se quita
   `.light-theme` de `App.css:319`: quien tuviera "light" guardado ve también negro y oro hasta E.
5. **Estilos encerrados.** `*`, `body`, `button`, `section` y `form button` solo se definen en `index.css` y `App.css`; en las
   demás hojas, siempre bajo la clase de su página. Al quitar una regla global se miran todas las páginas, porque alguna
   puede depender de ella sin decirlo.
6. **Un solo menú, `ActionMenu`,** para grupos de Notas, propiedad del grupo y, en la entrega 3, formato y exportar. Se
   construye accesible desde el principio. El menú para la propagación del clic; `handleDeleteGroup` y `handleEditGroup`
   dejan de recibir el evento.
7. **`window.confirm` paraba la página; la ventana nueva no.** Mientras está abierta puede caducar la sesión o cambiar la
   cuenta, así que quien pregunta vuelve a comprobar la sesión (`tokenStore.epoch()`) antes de actuar. Cerrar sesión o
   cambiar de cuenta responde "no". Una segunda pregunta mientras hay otra abierta también responde "no".
   Puede abrirse encima de otra ventana: `ConfirmHost` va fuera de la zona `inert` y atrapa el teclado antes que nadie
   (`keydown` en captura sobre `window`, sin dejarlo seguir), así Escape cierra solo la de confirmar.
8. **Cerrar sesión con texto sin guardar** comprueba otra vez los borradores tras el "sí": lo escrito no puede cambiar
   mientras la ventana está abierta, porque el resto de la página queda inactivo (`inert`).
   `logout` devuelve si se cerró la sesión; `Header.tsx:42` usa esa respuesta y no `draftStore.hasPending()`, que puede
   quedar vacío si el guardado termina con la ventana abierta.
9. **Tab en las notas** (se hace en la 1.6) sale del campo, sin tecla alternativa. La sangría era una comodidad que atrapaba al teclado.
10. **Grupos como lista de botones,** no `listbox`: dentro llevan un menú, y una opción de lista no puede contener botones.

## Contratos

```ts
// entrega 1: utils/noteColumns.ts
export const noteColumns: { default: number; [maxWidth: number]: number };
export function columnsFor(width: number): number;
// entrega 2: components/ActionMenu.tsx
interface ActionMenuItem { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean }
interface ActionMenuProps { label: string; items: ActionMenuItem[]; icon?: React.ReactNode }
// entrega 3: utils/confirmDialog.ts, usable fuera de React; <ConfirmHost /> se monta una vez en App.tsx
interface ConfirmOptions { title: string; message: string; confirmText: string; danger?: boolean }
export function confirmDialog(options: ConfirmOptions): Promise<boolean>;
export function cancelPendingConfirm(): void;
// AuthContext: logout(options?): Promise<boolean>; false si el usuario cancela
// e2e/helpers/layout.ts
export const WIDTHS = [360, 390, 768, 820, 1024, 1280, 1366, 1440, 1920];
export async function expectInsideScreen(page: Page, selector: string): Promise<void>;
```

`ActionMenu`: botón con `aria-haspopup="menu"` y `aria-expanded`; flechas, Inicio y Fin; Escape o pulsar fuera lo cierra y el
foco vuelve al botón. `expectInsideScreen` mira cada elemento visible, no solo la barra de desplazamiento: `body` esconde lo
que sobra.

## Entrega 1: lo roto (Claude)

Los códigos G, M y U son de `06-impl-d/prueba-a-fondo.md`. Orden: 1.0, 1.5, 1.6 y después 1.1 a 1.4.

### Tarea 1.0: fecha de los recordatorios (G1)

**Ficheros:** `utils/dateFormatter.ts:71`, `ReminderForm.tsx:60`, `ReminderDetail.tsx:154-170`. **Pruebas:** unidad de
`formatDateForInput` y `e2e/tests/recordatorio.spec.ts`.

- [x] Prueba en rojo: año 2 da "0002-12-24"; en el navegador, escribir la fecha tecla a tecla al crear y al editar, y
      elegir un día en el calendario después de un error.
- [x] Año a cuatro cifras, también en `formatDateTimeForInput`; el campo no se vacía mientras se escribe; `dateError` se limpia
      cuando la fecha cambia desde fuera. Pruebas en verde y commit.

### Tarea 1.1: Notas, tarjetas y panel de compartir

**Ficheros:** `styles/notes.css` (:839-857, 1079-1098, 1693-1730, 1932-1976, 2053-2162, 2492, 2602-2631),
`utils/noteColumns.ts` (nuevo), `NotesGrid.tsx`, `SharedNotesGrid.tsx`, `pages/Trash.tsx`, `hooks/useUIEffects.tsx`,
`ShareNote.tsx`, `NotePermissions.tsx` (solo clases). **Pruebas:** `e2e/helpers/layout.ts`, `e2e/tests/aspecto.spec.ts`
(nuevos), prueba de unidad de `columnsFor`.

- [x] Prueba en rojo: con cada ancho, buscar, filtros y botones de tarjeta dentro de la pantalla y sin solaparse.
- [x] `min-width: 0` en `.notes-main`, herramientas que saltan de línea y columnas comunes.
- [x] Panel de compartir y permisos en oscuro. Prueba: contraste calculado de sus textos, 4,5:1 o más.
- [x] Pruebas en verde y commit.

### Tarea 1.2: Papelera

**Ficheros:** `pages/Trash.tsx`, `styles/notes.css` (:1642-1690, 1735-1746, 2658-2744, 2840-2883). **Pruebas:**
`aspecto.spec.ts`, `Trash.privacy.test.tsx`.

- [x] Prueba en rojo: los dos botones dentro de su tarjeta en todos los anchos.
- [x] Clases propias en lugar de selectores atados a Tailwind (`button.px-4.py-2.bg-red-500`); el pie salta de línea y la
      cabecera (30 días, aviso y "Vaciar papelera") no se descoloca.
- [x] Pruebas en verde y commit.

### Tarea 1.3: semana

**Ficheros:** `WeekView.tsx`, `WeekViewPopup.tsx`, `Header.tsx:211-215`, `styles/weekViewPopup.css`, `styles/reminders.css`
(bloques de `.weekdays-header` y `.weekday-header-item`). **Pruebas:** `aspecto.spec.ts`, `Header.test.tsx`,
`recordatorio.spec.ts`.

- [x] Prueba en rojo: siete días visibles, domingo incluido, en la ventana y en la página; en móvil, uno debajo de otro.
      La X y la flecha no se pisan.
- [x] Decisión 3. Pruebas en verde y commit.

### Tarea 1.4: entrar en móvil y portada

**Ficheros:** `styles/login.css` (:447 y alrededores), `styles/home.css` (`:root`, `*`, `section`). **Pruebas:**
`aspecto.spec.ts`.

- [x] Prueba en rojo: registro a 360 px con todos los errores a la vista, sin cortes. Desde la portada, sin recargar: entrar,
      abrir compartir en una nota y un grupo propio; permisos y propiedad se ven (opacidad 1).
- [x] Formularios en el flujo normal en móvil; reglas de la portada bajo `.home-container`.
- [x] Pruebas en verde y commit.

### Tarea 1.5: mensajes que dicen la razón (G2, M1 a M11, U6)

**Ficheros:** `utils/errorMessages.ts`, `services/accountService.ts`, `settings.tsx`, `Home.tsx`, `Trash.tsx`, `WeekView.tsx`,
`Login.tsx`, `ShareNote.tsx`, `NotePermissions.tsx`, `SharedNoteCard.tsx`, `AddMemberModal.tsx`, `GroupNotes.tsx`, y los hooks
`useNotes`, `useNoteGroups`, `useGroupActions`, `useUserGroups`, `useRecipientSelection`. **Pruebas:** las de unidad de cada uno.

- [x] Prueba en rojo por mensaje, con la forma real de la respuesta del servidor (`errors: [{ field, message }]`).
- [x] `getFriendlyErrorMessage`: con `VALIDATION_ERROR`, los mensajes por campo; si no hay, el texto de hoy. Sin respuesta:
      "No hay conexión. Comprueba tu internet e inténtalo de nuevo."
- [x] Papelera y semana con error y "Reintentar"; un mensaje por acción; el temporizador de Contacto se cancela.
- [x] Pruebas en verde y commit.

### Tarea 1.6: uso que pierde o confunde (G3, G4, G5, U1, U2, U3, U5, U7, U8, U9, U12, U13)

**Ficheros:** `CreateNoteModal.tsx`, `useTextEditor.ts:87`, `SharedNoteCard.tsx:115`, `useGroupActions.ts:109-116`,
`useNotes.ts:234-262`, `NoteActionsMenuBase.tsx`, `NoteSort.tsx`, `GroupModal.tsx`, `styles/notes.css:2171`,
`styles/groups.css`, `styles/reminders.css`. **Pruebas:** unidad de cada uno y `e2e/tests/uso.spec.ts` (nueva).

- [x] Prueba en rojo por caso. Tab: pasar por una nota sin escribir no manda ningún PUT.
- [x] Cambios. La pregunta de cancelar usa `window.confirm`, como las demás; la 3.1 pasa a cambiar 13 usos.
- [x] Pruebas en verde y commit.
- [x] Suites y e2e una vez, revisión de Codex, capturas y OK de Nix.

## Entrega 2: estilo y pantallas (Claude)

### Tarea 2.1: colores, letra, botones y estilos encerrados

**Ficheros:** `index.css`, `App.css` y las hojas de `styles/`; `App.tsx` (avisos); `themeService.ts`.
**Pruebas:** `aspecto.spec.ts`.

- [x] Prueba en rojo: misma letra y mismo color de botón en cada página, entrando directo y pasando antes por portada,
      entrar y Ajustes.
- [x] Decisiones 4 y 5; clases `.btn`, `.btn-primary` y `.btn-danger`; avisos por debajo del menú.
- [x] Capturas de todas las páginas antes y después, y commit por hoja.

### Tarea 2.2: menú de arriba, entrar y recuperar clave

**Ficheros:** `Header.tsx`, `Login.tsx`, `ForgotPassword.tsx`, `ResetPassword.tsx`, `login.css`, `pwrecovery.css`. **Pruebas:**
`Header.test.tsx`.

- [x] Prueba en rojo: `aria-current="page"` en la página actual; sin "Iniciar Sesión" en `/login`.
- [x] Cambios, pruebas en verde y commit.

### Tarea 2.3: `ActionMenu`, grupos de Notas y propiedad del grupo

**Ficheros:** `components/ActionMenu.tsx` (nuevo), `GroupSidebar.tsx`, `GroupOwnershipControls.tsx`, `Groups.tsx`
(:379-470), `useNoteGroups.ts:252`, `useGroupActions.ts:62`, `Notes.tsx`, `Trash.tsx`, `notes.css`, `groups.css`.
**Pruebas:** `ActionMenu.test.tsx` (nueva), `GroupOwnershipControls.test.tsx`,
`Groups.leave.test.tsx`, `propiedad-y-baja.spec.ts`, `fiabilidad-grupos.spec.ts`.

- [x] Prueba en rojo del menú: teclado, Escape, pulsar fuera, vuelta del foco.
- [x] Grupos de Notas (decisión 10): fila que se desliza en móvil, lista en escritorio, acciones en el menú.
- [x] "Salir del grupo", "Transferir propiedad" y "Eliminar grupo" en el menú, con los mismos textos y las mismas ventanas
      con contraseña. Las pruebas abren antes el menú.
- [x] Pruebas en verde y commit.

### Tarea 2.4: Recordatorios

**Ficheros:** `pages/Reminders.tsx` (:300-353), `ReminderForm.tsx`, `ReminderDashboard.tsx`, `MiniCalendar.tsx`,
`reminders.css`, `weekViewPopup.css:71`, `notes.css:1840`. **Pruebas:** `Reminders.test.tsx`, `recordatorio.spec.ts`,
`fiabilidad-recordatorios.spec.ts`.

- [x] Prueba en rojo: "Nuevo recordatorio" abre el formulario con el día elegido; crear lo cierra; si falla, sigue abierto
      con lo escrito; cancelar no crea nada.
- [x] Semana arriba, lista completa y mes al lado; la columna de estado y el campo de fecha, enteros; meses en minúsculas.
- [x] Suites y e2e una vez, revisión de Codex, capturas y OK de Nix.

## Entrega 3: accesibilidad y textos (Codex)

### Tarea 3.1: ventana de confirmar

**Ficheros:** `utils/confirmDialog.ts`, `components/ConfirmHost.tsx` (nuevos), `App.tsx`, `Header.tsx`; los 13 usos (12 de hoy y el de la 1.6):
`GroupOwnershipControls.tsx:87`, `NotePermissions.tsx:103`, `AuthContext.tsx:74`, `Reminders.tsx:167`,
`SharedNoteCard.tsx:246`, `exportHelpers.ts:40`, `useNoteGroups.ts:255`, `useNotes.ts:187, 227, 248`, `Groups.tsx:137, 144`.
**Pruebas:** `confirmDialog.test.tsx` (nueva) y las que hoy simulan `window.confirm` o el `dialog` de Playwright
(`grep -rn "confirm\|'dialog'"`).

- [x] Prueba en rojo: aceptar, cancelar, Escape, foco dentro y de vuelta, doble pulsación, segunda pregunta, cierre de
      sesión con la ventana abierta y cambio de cuenta (decisiones 7 y 8). Cancelar con Escape encima del detalle de un
      recordatorio lo deja abierto; cancelar el cierre de sesión justo después de guardarse el texto no lleva a `/login`.
      El foco inicial va a "Cancelar" si es peligroso.
- [x] Cambiar los 13 usos, conservando cada texto. `logout` pasa a `Promise<boolean>`; se revisa quién la llama.
- [x] Prueba: ningún `window.confirm` en `src`. En verde y commit.

### Tarea 3.2: teclado, nombres y foco

**Ficheros:** `useTextEditor.ts:80-130`, `SharedNoteCard.tsx`, `useUserGroups.ts:412-428`, `NoteCard.tsx`, `GroupNotes.tsx`,
`WeekView.tsx`, `WeekViewPopup.tsx`, `ReminderDashboard.tsx`, `ReminderCard.tsx`, `MiniCalendar.tsx`, `NotesContent.tsx`,
`Trash.tsx`, `Reminders.tsx`, `Groups.tsx`, `NoteSort.tsx`, `GroupTabs.tsx`,
`UserGroupSidebar.tsx`, `NoteActionsMenuBase.tsx`, `Header.tsx`, `Login.tsx`, `settings.tsx`, `GroupModal.tsx`, las hojas con
`outline: none`. **Pruebas:** `e2e/tests/teclado.spec.ts` (nueva) y las de unidad de cada componente.

- [x] Prueba en rojo: crear, compartir y borrar una nota, abrir la semana y ordenar la lista, solo con teclado.
- [x] Elementos que se pulsan: `button` de verdad. Un `h1` por página, nombre en cada campo y botón de icono, semana como
      `role="dialog"` con Escape, días del mes pequeño como botones con la fecha entera de nombre, formato y exportar con
      `ActionMenu`, Escape cierra notas en grande, semana, compartir y menús.
- [x] `:focus-visible` común de 2 px en oro; `prefers-reduced-motion` sin animaciones.
- [x] Contrastes por debajo del mínimo en `06-impl-d/brainstorming/report.json`: se vuelven a medir y se corrigen. Botones de
      24 px como mínimo, y de 44 px los principales en móvil, con prueba en `aspecto.spec.ts`.
- [x] Pruebas en verde y commit.

### Tarea 3.3: portada, ficha y correos

**Ficheros:** `Home.tsx`, `home.css`, `public/manifest.json`, `backend/src/services/emailService.ts`,
`backend/src/templates/emails/reminder.ejs` y `reminder.txt.ejs`. **Pruebas:** `Home.test.tsx`,
`emailService.templates.test.ts`, `emailPrivacy`, `emailTransport`.

- [x] Prueba en rojo: los textos nuevos de la spec, "Saber más" lleva a las características; cada HTML con `lang="es"` y firma
      Olympus Scribe; textos sin sangría; nombres y enlaces siguen escapados.
- [x] Cambios. La ficha usa los dibujos que ya hay en `public/`. Asuntos, destinatarios y enlaces no cambian.
- [x] Suites y e2e una vez, revisión de Claude, capturas (correos incluidos, en Mailpit) y OK de Nix.

## Riesgos

- **Quitar reglas globales** puede descolocar algo que dependía de ellas: por eso las capturas de antes y después.
- **Pestañas abiertas** durante el despliegue: ya las cubre `lazyPage.tsx`. D no cambia el API ni la base de datos, así que
  volver atrás es poner la imagen anterior.
