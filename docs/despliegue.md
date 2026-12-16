# Despliegue, copias y restauración

Guía para quien despliega Olympus Scribe con Docker Compose: cómo arrancarlo en local, qué comprobar antes de
desplegar, cómo preparar un árbol nuevo, cómo hacer una copia y cómo restaurarla en volúmenes limpios. Sale de la
spec A, sección 4
([lavado A](superpowers/specs/2026-12-07-lavado-a-despliegue-y-herramientas-design.md)), y de los guiones del ensayo
local que la prueban.

La rama que se despliega es `main` (`lavado` mientras el lavado esté en curso).

## Lo primero: no hay vuelta atrás a imágenes viejas

Las migraciones 004 y 005 son del subproyecto B y cambian datos (por ejemplo, 005 quita las concesiones de las notas
compartidas que están en la papelera). Una vez aplicadas, volver a arrancar las imágenes o el árbol anteriores sobre
los mismos volúmenes no es una vuelta atrás válida: el código viejo leería un esquema que ya no es el suyo.

El corte de producción y su recuperación son los de B:

- spec B, sección 5: el preflight que se corre en el servidor antes del corte;
- spec B, sección 8: el corte, las comprobaciones antes de reabrir y la recuperación, que restaura la copia previa
  en volúmenes limpios y aislados del tráfico, sin reabrir el código viejo.

Están en [lavado B](superpowers/specs/2026-12-07-lavado-b-privacidad-y-seguridad-design.md). Este documento no copia
esos pasos; B los completará aquí. Lo que sigue son las piezas de A que ese corte usa: árbol nuevo, imágenes
etiquetadas, copia y restauración.

## Arranque en local

1. Copia la plantilla de variables a `.env`, junto a `docker-compose.yml`, y rellena al menos `DB_PASSWORD`,
   `JWT_SECRET` y `API_URL` (la plantilla explica cada clave; el `.env` no se versiona):

   ```bash
   cp .env.docker.example .env
   ```

2. Construye y arranca la pila:

   ```bash
   docker compose up -d --build
   ```

3. Comprueba que `postgres`, `backend` y `frontend` están sanos y que `uploads-perms` y `migrate` han terminado con
   0:

   ```bash
   docker compose ps -a
   curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3001/api/health
   ```

   La salud debe dar `200`. La aplicación se sirve en `http://127.0.0.1:8080` (`FRONTEND_BIND` y `FRONTEND_PORT`
   lo cambian; `BACKEND_BIND` y `BACKEND_PORT` hacen lo mismo con el 3001).

## Gate y e2e

Antes de desplegar un commit, en local o en CI:

```bash
scripts/gate.sh
scripts/e2e.sh
```

- `scripts/gate.sh` corre los pasos del backend y del frontend (`scripts/gate.sh backend` o
  `scripts/gate.sh frontend` corre solo uno). Necesita Node 24 y, para los tests con PostgreSQL, un servidor con
  usuario, clave y base `test` en `GATE_PG_HOST` (por defecto `localhost`). Pasa solo si todos los pasos pasan.
- `scripts/e2e.sh` levanta una pila aparte, el proyecto `olympus-e2e` con `.env.ci`, Mailpit y un Caddy de prueba,
  y corre Playwright contra ella, también tras recrear `backend` y `frontend`. Al salir borra los contenedores y
  volúmenes de `olympus-e2e`, y nada más.

## Producción: todas las órdenes con `-p olympus-scribe`

En el servidor, cada orden de Compose lleva `-p olympus-scribe`, en el árbol viejo y en el nuevo, y se lanza desde
el directorio del árbol, donde está su `.env`. Las del árbol en uso, desde `~/olympus-scribe`.

### Comprobación previa (solo lectura)

- Las claves del `.env` del servidor, sin imprimir ningún valor:

  ```bash
  for k in API_URL DB_PASSWORD JWT_SECRET REACT_APP_API_URL EMAIL_USER EMAIL_APP_PASSWORD; do if grep -q "^$k=." .env; then echo "$k: presente"; else echo "$k: falta o vacía"; fi; done
  ```

- El proyecto en marcha se llama `olympus-scribe`; se anotan sus volúmenes y las imágenes de sus contenedores. El
  nombre exacto del volumen de ficheros subidos (`olympus-scribe_uploads_data`) se toma de aquí:

  ```bash
  docker compose ls
  docker volume ls
  docker inspect --format '{{.Name}} {{.Config.Image}} {{.Image}} {{index .Config.Labels "com.docker.compose.project"}} {{json .Mounts}}' olympus_scribe_backend olympus_scribe_frontend
  ```

  Si el proyecto no se llama `olympus-scribe`, no se sigue.

  `docker inspect` va siempre con ese `--format`: sin él imprime también `Config.Env`, con las credenciales de la
  base, del JWT y del correo.

### Árbol nuevo e imágenes etiquetadas, sin parar nada

1. Las imágenes en uso, con una etiqueta propia (el origen es la imagen anotada en la comprobación previa; en un
   proyecto `olympus-scribe` sin `image:` propio se llama así):

   ```bash
   docker tag olympus-scribe-backend olympus-scribe-backend:pre-lavado-a
   docker tag olympus-scribe-frontend olympus-scribe-frontend:pre-lavado-a
   ```

   Con el esquema de B estas imágenes no sirven para volver atrás (ver arriba); se guardan para diagnóstico.

2. El árbol nuevo, desde una copia del repositorio que tenga el commit, con el `.env` del árbol en uso y sin el
   override:

   ```bash
   mkdir ~/olympus-scribe.next
   git archive <commit> | tar -x -C ~/olympus-scribe.next
   install -m 600 ~/olympus-scribe/.env ~/olympus-scribe.next/.env
   ```

   En `~/olympus-scribe.next` no debe haber `docker-compose.override.yml`.

3. Las imágenes nuevas, en el árbol nuevo:

   ```bash
   cd ~/olympus-scribe.next
   docker compose -p olympus-scribe build
   ```

   Si el build falla, no se ha tocado nada de lo que está en marcha.

### Copia consistente

La base y los ficheros subidos del mismo instante, con el backend parado para que nadie escriba mientras se copia.
Las copias guardan datos personales: van a una carpeta solo del usuario que despliega.

```bash
cd ~/olympus-scribe
install -d -m 700 <carpeta de la copia>
docker compose -p olympus-scribe stop backend
docker compose -p olympus-scribe exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > <carpeta de la copia>/db.dump
docker compose -p olympus-scribe exec -T postgres pg_restore -l < <carpeta de la copia>/db.dump > <carpeta de la copia>/db.lista
docker run --rm -v olympus-scribe_uploads_data:/data:ro alpine tar -C /data -cf - . > <carpeta de la copia>/uploads.tar
tar -tf <carpeta de la copia>/uploads.tar > <carpeta de la copia>/uploads.lista
```

`pg_restore -l` y `tar -tf` deben terminar sin error. Para comparar después una restauración, guarda también los
recuentos por tabla y el sha256 de cada fichero (si `DB_USER` y `DB_NAME` no son los de por defecto, cambia
`olympus` y `olympus_scribe`):

```bash
docker compose -p olympus-scribe exec -T postgres psql -X -q -At -v ON_ERROR_STOP=1 -U olympus -d olympus_scribe -c "SELECT table_name || ' ' || (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', table_name), false, true, '')))[1]::text FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'" | LC_ALL=C sort > <carpeta de la copia>/recuentos.txt
docker run --rm -v olympus-scribe_uploads_data:/data:ro alpine sh -c 'cd /data && find . -type f -exec sha256sum {} + | sort -k2' > <carpeta de la copia>/ficheros.txt
```

El backend se queda parado. Si no sigue ningún corte, se vuelve a arrancar en el mismo árbol, sin que haya cambiado
nada:

```bash
docker compose -p olympus-scribe start backend
```

En un corte, el backend no vuelve a arrancar con el código viejo después de la copia (spec B 8).

### Copia semanal del volumen

El volumen de ficheros subidos se copia con un contenedor auxiliar, no con la ruta de dentro del contenedor de la
app. Así la copia no depende de esa ruta y vale antes del corte, después y tras una recuperación:

```bash
docker run --rm -v olympus-scribe_uploads_data:/data:ro alpine tar -C /data -cf - . > uploads-<fecha>.tar
tar -tf uploads-<fecha>.tar > /dev/null
```

Esta copia no para el backend: no forma pareja consistente con un volcado de la base. La pareja consistente es la
de la sección anterior. El script de copia de la VM lo cambian Nix o quien lleve la VM; este documento solo da la
orden.

### Restauración en volúmenes limpios

Restaura una copia (`db.dump` y `uploads.tar`) en un proyecto que no tiene volúmenes, sin arrancar el backend hasta
el final. Se hace en el árbol nuevo, ya sin override: `~/olympus-scribe` cuando el corte de B ha cambiado los
nombres de los árboles, `~/olympus-scribe.next` si aún no.

1. El proyecto no tiene volúmenes. Esta orden no debe imprimir nada:

   ```bash
   docker volume ls -q --filter label=com.docker.compose.project=olympus-scribe
   ```

   Si imprime algo (por ejemplo, los volúmenes de un corte fallido, que se guardan para diagnóstico), este
   documento no dice cómo liberarlos: es la recuperación de la spec B 8.

2. Solo Postgres, sin puertos publicados, y la base:

   ```bash
   docker compose -p olympus-scribe up -d --wait postgres
   docker compose -p olympus-scribe ps postgres --format '{{.Ports}}'
   docker compose -p olympus-scribe exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --exit-on-error' < <carpeta de la copia>/db.dump
   ```

   `ps` debe mostrar solo `5432/tcp`, sin dirección del anfitrión.

3. Los ficheros subidos. Si `docker volume ls` aún no muestra `olympus-scribe_uploads_data`, créalo con Compose,
   para que lleve las etiquetas del proyecto (un `docker run` lo crearía sin ellas):

   ```bash
   docker compose -p olympus-scribe run --rm uploads-perms
   ```

   Después, el contenido de la copia y sus permisos:

   ```bash
   docker run --rm -i -v olympus-scribe_uploads_data:/data alpine tar -C /data -xf - < <carpeta de la copia>/uploads.tar
   docker compose -p olympus-scribe run --rm uploads-perms
   ```

   `uploads-perms` va siempre después de restaurar el volumen: deja los ficheros en manos del usuario `node`, con el
   que corre el backend.

4. Lo restaurado coincide con la copia: las órdenes de `recuentos.txt` y `ficheros.txt` de la copia consistente,
   corridas ahora, dan lo mismo que los ficheros guardados.

5. La pila entera y sus comprobaciones. Antes, la entrada de tráfico del servidor (el Caddy de producción) tiene que
   estar cerrada, como manda la spec B 8: si no lo está, no se sigue, porque `up` publica el backend y el frontend en
   sus puertos y el Caddy volvería a mandarles tráfico al momento.

   ```bash
   docker compose -p olympus-scribe up -d --wait
   docker compose -p olympus-scribe ps -a
   docker compose -p olympus-scribe logs --no-color migrate
   curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3001/api/health
   ```

   Los tres servicios sanos, `migrate` y `uploads-perms` terminados con 0 y la salud en `200`. Si la copia es del
   mismo esquema que el árbol, el log de `migrate` acaba en `Listo (existing); nuevas: ninguna`.

Una copia tomada antes de un corte de B trae los tokens y permisos de entonces: antes de servir tráfico hay que
seguir la spec B 8. Aquí no se reabre nada.

## La ruta de los ficheros subidos: `/app/uploads`

Dentro del contenedor del backend, los ficheros subidos viven en `/app/uploads` (`UPLOADS_DIR`), que es el volumen
`uploads_data` (`olympus-scribe_uploads_data` en el servidor). Antes estaban en `/app/dist/uploads`. Una copia o un
script que use la ruta vieja de dentro del contenedor deja de copiar nada: hay que pasarlo al contenedor auxiliar de
la copia semanal. En desarrollo, sin Docker, `UPLOADS_DIR` es `uploads`, relativo al directorio del backend.

El backend corre como `node`, no como root. Por eso un volumen restaurado, o uno de antes de este cambio con ficheros
de root, necesita `uploads-perms`, que Compose corre solo en cada `up` antes del backend.
