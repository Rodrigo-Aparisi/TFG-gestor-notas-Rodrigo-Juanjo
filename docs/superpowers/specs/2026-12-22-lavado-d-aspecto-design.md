# Lavado D: aspecto, facilidad de uso, accesibilidad y textos (diseño)

Estado: aprobado por Nix el 2026-12-22, con la ampliación de la entrega 1 que salió de la prueba a fondo. Base: `lavado` en `15f6378`.
Imágenes: `06-impl-d/brainstorming/` (los problemas de hoy y el estilo A en escritorio y móvil), en la carpeta de
evidencias. Los códigos K son los de `catalogue.md`.

## Objetivo

Que la web se vea entera en cualquier pantalla, parezca una sola aplicación, se pueda usar con teclado y lector de
pantalla, y no prometa lo que no es verdad.

Tres entregas. Cada una entra en `lavado` y en producción por separado, con el OK de Nix.

| Entrega | Construye | Revisa |
|---|---|---|
| 1. Lo roto | Claude | Codex |
| 2. Estilo y pantallas | Claude | Codex |
| 3. Accesibilidad y textos | Codex | Claude |

## 1. Lo roto

- **Notas:** el botón de buscar se ve siempre (hoy se sale de la pantalla con anchos de 820, 1280, 1366 y 1440).
- **Tarjetas:** el número de columnas depende del sitio que haya. Los botones no se montan unos sobre otros.
- **Compartir:** el panel usa los colores oscuros de la web y sus textos se leen (hoy, texto claro sobre fondo claro).
- **Papelera:** "Restaurar" y "Eliminar" quedan dentro de la tarjeta; la cabecera no se descoloca.
- **Semana:** en escritorio se ven los siete días. En móvil es una lista por días, de lunes a domingo, tanto en la
  ventana "Vista Semanal" como en Recordatorios. La X no tapa la flecha.
- **Entrar y registrarse en móvil:** el formulario no se corta aunque salgan mensajes de error (K-71).
- **Portada:** su hoja de estilos esconde bloques de otras páginas cuando se llega a ellas desde la portada, sin
  recargar (K-67). Se limita a la portada.
- **Grupos en tablet:** entre 768 y unos 960 px, el contenido sale justo debajo de la lista de grupos, sin una pantalla
  vacía en medio.

### Mensajes que dicen la razón

- **Fecha de un recordatorio (lo primero):** se puede escribir con el teclado al crear y al editar. Elegir un día en el
  calendario pequeño quita el error de la fecha.
- **Datos que no valen:** la web enseña el motivo que manda el servidor (contraseña corta, sin mayúscula, sin número, correo
  o título no válidos), no "Hay datos inválidos". Ajustes enseña las normas de la contraseña, y rellenar solo la
  confirmación no dice "Datos actualizados".
- **Sin conexión:** la web dice que no hay conexión.
- **Si falla la carga** de la papelera o de la semana, lo dice y ofrece "Reintentar". Nunca parece que esté vacía.
- **Cada acción confirma que se hizo:** borrar la cuenta, recuperar la contraseña, cambiar o quitar permisos, dejar de recibir,
  invitaciones, transferir y eliminar un grupo. El aviso nuevo sustituye al viejo.
- **Contacto:** dice por qué falla, y un error anterior no borra el mensaje de éxito.
- **Buscar** sin resultados lo dice, tanto con notas como con personas.
- **Borrar cuenta:** las casillas se ven y el texto dice que ELIMINAR va en mayúsculas.

### Uso que pierde o confunde

- Cancelar una nota nueva con texto pregunta antes. Cancelar un borrado en bloque, o que falle, conserva las marcas.
- Tab sale de la nota; deja de meter cuatro espacios.
- Exportar y listas no abren la nota. Una nota recibida se abre centrada. Compartir se abre a la vista.
- "Por título" empieza por la A. En las carpetas, Enter guarda, el color se ve y, al eliminar, se dice que las notas no se
  borran. Al salir de un grupo, su invitación deja de verse.

## 2. Estilo y pantallas

**Estilo A, negro y oro, limpio.** Una sola lista de colores, en `index.css`:

| Uso | Color |
|---|---|
| Fondo / panel / tarjeta | `#161513` / `#1d1c19` / `#25231f` |
| Línea de adorno / borde de campos | `#3a372f` / `#8a8371` |
| Texto / texto secundario | `#f3efe4` / `#b3ac9b` |
| Oro / texto sobre oro | `#ffc600` / `#1a1600` |
| Peligro / elegido | `#ff8a80` / `#332d17` |

- El oro queda para la acción principal, lo elegido y el foco del teclado. Los colores que el usuario pone a sus grupos y
  estados se conservan.
- Tres botones: principal (oro), normal (borde) y peligroso (rojo claro).
- Una sola letra, Poppins, en toda la web. Los estilos de una página dejan de afectar a las demás.
- **Menú de arriba:** marca la página actual; "Iniciar Sesión" no sale en la propia página de entrar; los avisos no lo tapan.
- **Entrar, registro y recuperar clave:** mismos colores y botones que el resto.
- **Notas en móvil:** los grupos van en una fila que se desliza. Editar, mover y eliminar un grupo pasan a un menú, también
  en escritorio.
- **Grupos:** "Salir", "Transferir" y "Eliminar" pasan a un menú aparte, lejos de los botones de uso diario.
- **Recordatorios:** la semana arriba; debajo, la lista completa con el mes pequeño al lado. El formulario se abre con
  "Nuevo recordatorio", con el día elegido ya puesto. Las fechas se leen enteras y en minúsculas ("diciembre de 2026").

## 3. Accesibilidad y textos

- **Teclado:** todo lo que se pulsa con el ratón se alcanza y se activa con el teclado, con el foco siempre a la vista.
  Escape cierra notas en grande, la semana, compartir y los menús.
- **Lector de pantalla:** cada página tiene un título principal, cada campo su nombre y cada botón de icono su texto. Los
  menús dicen si están abiertos.
- **Ventanas:** los 12 avisos del navegador se cambian por una ventana propia, con el mismo texto y un botón que dice lo que
  hace ("Eliminar", "Salir del grupo"). Escape cancela y el foco vuelve a donde estaba. El aviso al cerrar o recargar la
  pestaña con texto sin guardar sigue siendo el del navegador: no se puede cambiar.
- **Menús de formato y exportar:** se abren al pulsar, no solo al pasar el ratón, y usan los colores de la web.
- **Contraste:** textos 4,5:1 como mínimo; bordes de campos y foco, 3:1. Botones de al menos 24 px, y de 44 px los
  principales en móvil. Con "reducir movimiento" activado no hay animaciones.
- **Portada:**
  - "Lo que dicen nuestros usuarios" pasa a "Quiénes la hacemos": las mismas dos frases, sin estrellas y firmadas "Autor de
    Olympus Scribe".
  - "Únete a miles de usuarios..." pasa a "Crea tu cuenta y empieza a organizar tus notas".
  - "...solo tú puedes acceder a ellas" pasa a "Tus notas son privadas hasta que tú decides compartirlas".
  - "Saber más" baja a las características, no al contacto.
- **Correos:** el de recuperar clave y el de recordatorio son documentos completos, en castellano, firmados por Olympus
  Scribe y con contraste suficiente. Los textos sin formato, sin sangrías raras.
- **Ficha de la aplicación** (`manifest.json`): nombre e iconos reales, no los de la plantilla (K-110).

## Fuera de D

- Tema claro y cualquier función nueva: son de E. También dos reglas nuevas: no repetir nombres de carpeta y no aceptar como
  contraseña nueva la actual.
- Limpieza sin efecto a la vista: documentación antigua (K-119, K-121, K-134) y código muerto o heredado (K-120, K-122,
  K-123, K-124). Quedan apuntadas para una tarea aparte.
- Servidor, base de datos y cola de correo: D solo toca las plantillas y textos de los correos.

## Pruebas

- **Navegador, tamaños:** en Notas, Papelera, Grupos, Recordatorios, Ajustes, entrar y portada, nada se sale de la pantalla
  con anchos de 360, 390, 768, 820, 1024, 1280, 1366, 1440 y 1920.
- **Navegador, uso:** llegar a cada página desde la portada; crear, compartir y borrar una nota solo con teclado; cancelar
  con Escape cada tipo de ventana.
- **Unidad:** la ventana de confirmar, el menú, los nombres de campos y botones, y las plantillas de correo.
- Las pruebas actuales siguen comprobando lo mismo; solo cambia cómo llegan al botón.
- Antes de cada OK, Nix ve capturas de escritorio y móvil de la entrega.
