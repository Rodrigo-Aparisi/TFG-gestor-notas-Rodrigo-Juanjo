# Olympus Scribe en Obsidian

Tus notas de Olympus, como archivos de una bóveda de Obsidian, iguales en los dos sitios: lo que cambias en uno
llega al otro. Lo hace un programa pequeño que se queda en marcha en tu ordenador; no es un plugin.

## Ponerlo en marcha

Hace falta Node 22 o posterior.

1. En Olympus, abre Ajustes, «Conectar otros programas», y crea una llave para Obsidian. Ahí eliges qué notas ve:
   todas o solo algunas carpetas. La llave se enseña una vez.
2. Descarga `olympus-obsidian.mjs` desde ese mismo cuadro y guárdalo en un sitio fijo.
3. Prepara la bóveda. Tiene que ser una carpeta nueva o vacía, para que no se mezcle con otras notas:

   ```bash
   node olympus-obsidian.mjs preparar ~/Olympus
   ```

   Pide la dirección de Olympus y la llave.

4. Mira qué haría y, si te convence, sincroniza:

   ```bash
   node olympus-obsidian.mjs sincronizar --simular
   node olympus-obsidian.mjs sincronizar
   ```

5. En Obsidian, elige «Abrir carpeta como bóveda» y abre esa carpeta.

| Orden                              | Qué hace                                                         |
| ---------------------------------- | ---------------------------------------------------------------- |
| `sincronizar`                      | Una pasada en los dos sentidos                                   |
| `sincronizar --cada 60`            | Sigue en marcha, con una pasada cada 60 segundos (de 10 a 86400) |
| `sincronizar --simular`            | Dice qué haría, sin cambiar nada                                 |
| `sincronizar --confirmar-borrados` | Acepta que hayan desaparecido más de cinco notas de golpe        |
| `sincronizar --reconciliar`        | No borra nada y, ante la duda, guarda las dos versiones          |
| `estado`                           | Cómo fue la última pasada y qué se quedó sin sincronizar         |

## Dejarlo siempre en marcha (Linux con systemd)

Guarda esto en `~/.config/systemd/user/olympus-obsidian.service`. Cambia las dos rutas si las tuyas son otras
(`command -v node` dice dónde está Node):

```ini
[Unit]
Description=Olympus Scribe en Obsidian

[Service]
ExecStart=/usr/bin/node %h/.local/bin/olympus-obsidian.mjs sincronizar --cada 60
Restart=on-failure
RestartSec=60

[Install]
WantedBy=default.target
```

```bash
systemctl --user daemon-reload
systemctl --user enable --now olympus-obsidian
journalctl --user -u olympus-obsidian -n 20
```

El registro cuenta cuántas notas se movieron, nunca sus títulos ni sus textos. Los títulos salen solo en `estado`
y en una pasada suelta.

En un equipo sin sesión abierta, como una Raspberry Pi, hace falta además `loginctl enable-linger`.

## Cómo se ve cada cosa

- **Título**: es el nombre del archivo. Si lleva signos que un archivo no admite, el título entero va en la
  propiedad `title`. Renombrar el archivo cambia el título en Olympus.
- **Carpetas**: la carpeta de la bóveda es la de Olympus. Mover el archivo mueve la nota, y una carpeta nueva con
  notas dentro se crea en Olympus. Las subcarpetas solo existen en Obsidian.
- **Enlaces**: `[[otra nota]]` funciona en los dos sitios. Si Obsidian pregunta si quieres actualizar los enlaces al
  renombrar, di que sí.
- **Tareas, negrita, listas y títulos**: igual en los dos.
- **Imágenes**: las que pegas en Obsidian suben con la nota y la web las enseña en su sitio del texto. Las que subes
  desde la web bajan a la carpeta `Imágenes` y se ven al final de la nota. El programa nunca borra ni cambia un archivo
  de imagen tuyo.
- **Propiedades**: las tuyas, como `tags`, se conservan en el archivo y no suben. No toques `olympus_id`: es lo que
  une el archivo con su nota.

## Si cambias la misma nota en los dos sitios

No se pierde nada. El archivo se queda con lo de Olympus y lo que escribiste en Obsidian pasa a otro llamado
`<nombre> (tu versión AAAA-MM-DD HHMMSS)`, que en la pasada siguiente sube como nota nueva. Júntalas a mano y borra
la que sobre.

Los archivos tocados hace menos de diez segundos esperan a la pasada siguiente, para no pillarte escribiendo.

## Si borras

- Borrar el archivo manda la nota a la papelera de Olympus, que dura 30 días.
- Borrar la nota en Olympus mueve el archivo a `.trash`, dentro de la bóveda.
- Si en el otro lado la nota había cambiado, no se borra.
- Si desaparecen más de cinco de golpe, no se borra ninguna hasta que lo confirmes con `--confirmar-borrados`.
- Si la carpeta entera no está (un disco sin montar, por ejemplo), no se toca nada.

## Lo que todavía no hace

- Suben imágenes JPG, PNG, WebP y GIF de hasta 10 MB, y diez por nota. Las que no caben se quedan en la bóveda, el
  texto sube igual y `estado` dice cuáles son y por qué.
- Si la conexión se corta mientras sube una imagen, el programa la vuelve a intentar a los diez minutos.
- Si cambias el contenido de una imagen sin cambiarle el nombre, en Olympus sigue la de antes.
- Quitar la imagen del texto no la borra de la nota: pasa a verse al final. Se borra desde la web.
- Quitarla en la web deja en Obsidian tu archivo y el texto como estaban, y no vuelve a subir.
- Solo van tus notas: las compartidas contigo y las de grupos no.
- Los recordatorios no pasan a Obsidian.
- Renombrar una carpeta entera en Obsidian crea la nueva en Olympus y deja la vieja vacía.
- Una sola bóveda por ordenador y usuario.

## Llave, copias y cambios de equipo

- La llave se guarda en `~/.config/olympus-obsidian` y lo que el programa recuerda, en
  `~/.local/state/olympus-obsidian`. Las dos están fuera de la bóveda y solo las lee tu usuario.
- Para cortar el acceso, quita la llave en Ajustes. Los archivos de la bóveda se quedan.
- Si la llave caduca o la cambias, crea otra y repite `preparar` con la misma carpeta.
- Tras restaurar una copia de la bóveda, o al llevarla a otro equipo, la primera pasada debe ser con `--reconciliar`.
  Si el programa ya no recuerda nada (un equipo nuevo), da por hecho que las imágenes de un texto que no ha cambiado
  son las mismas y van en el mismo orden.
