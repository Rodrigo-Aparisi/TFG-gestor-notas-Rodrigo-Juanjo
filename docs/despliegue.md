# Despliegue, copias y restauración

Guía para quien despliega Olympus Scribe con Docker Compose: cómo arrancarlo en local, qué comprobar antes de
desplegar, cómo preparar un árbol nuevo, cómo hacer una copia y cómo restaurarla en volúmenes limpios. Sale de la
spec A, sección 4
([lavado A](superpowers/specs/2026-12-07-lavado-a-despliegue-y-herramientas-design.md)), y de los guiones del ensayo
local que la prueban.

La rama que se despliega es `main` (`lavado` mientras el lavado esté en curso).

## Lo primero: no hay vuelta atrás a imágenes viejas

Las migraciones 004_identidad_normalizada.sql, 005_comparticion_privada.sql, 006_sesiones_persistidas.sql, 007_registro_adjuntos.sql, 008_reservas_y_borrado_adjuntos.sql, 009_propiedad_grupos.sql, 010_invitaciones_grupos.sql y 011_retirada_tokens_heredados.sql cambian datos y contratos de B. No hay vuelta atrás arrancando imágenes viejas sobre esos volúmenes. 006 invalida credenciales, 005 revoca concesiones de papelera y 011 retira las tablas de tokens y su función. Recuperar requiere restaurar conjuntamente PostgreSQL y uploads de la pareja consistente previa al corte, en volúmenes limpios y aislados, y repetir B corregido. No se ofrece down ni se reabren estáticos o tokens históricos.

El corte de producción y su recuperación son los de B:

- spec B, sección 5: el preflight que se corre en el servidor antes del corte;
- spec B, sección 8: el corte, las comprobaciones antes de reabrir y la recuperación, que restaura la copia previa
  en volúmenes limpios y aislados del tráfico, sin reabrir el código viejo.

Están en [lavado B](superpowers/specs/2026-12-07-lavado-b-privacidad-y-seguridad-design.md). Este documento no copia
esos pasos; B los completará aquí. Lo que sigue son las piezas de A que ese corte usa: árbol nuevo, imágenes
etiquetadas, copia y restauración.

## Corte C: fiabilidad

Antes de cualquier cambio de C, ejecutar esta consulta de solo lectura en la base en uso y comunicar a Nix el
resultado por usuario y el total de filas repetidas, antes de producción:

```sql
SELECT user_id, count(*) AS filas, count(*) - 1 AS repetidas
FROM settings
GROUP BY user_id
HAVING count(*) > 1
ORDER BY user_id;
```

La 012 conserva el ajuste con `updated_at` más reciente y, a igualdad, el `id` mayor. Un resultado vacío significa
que no hay ajustes repetidos; también se comunica. No se aplica la migración para obtener este recuento.

En el corte, detener el backend viejo **antes de migrar** y mantenerlo parado: de otro modo podría crear un
recordatorio sin su fila de correo. Con él parado, tomar la copia consistente de PostgreSQL y uploads descrita
abajo. Desde el árbol nuevo, ejecutar `docker compose -p olympus-scribe run --rm migrate` y comprobar que termina
con código 0 antes de arrancar el backend nuevo. Se aplican, en orden, `012_ajustes_unicos.sql`,
`013_version_notas.sql`, `014_cola_correo.sql` y `015_fecha_modificacion.sql`. La 014 crea la cola de correo y marca
los avisos ya vencidos como enviados; la 015 impide que fijar o marcar una nota cambie su fecha de modificación.

La vuelta atrás se hace con la copia consistente previa, restaurada en volúmenes limpios y aislados, como en B.
No se arrancan imágenes viejas sobre la base migrada ni se deshacen migraciones a mano; se repite el corte con C
corregido antes de reabrir el tráfico.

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

### B8: liberar el proyecto tras un corte fallido

La recuperación conserva el estado fallido como archivos verificados en el circuito privado de copias y elimina después sus volúmenes. Así se reutiliza `olympus-scribe` con volúmenes vacíos, sin cambiar nombres fijos de contenedores ni publicar otra pila. No basta `down` sin `-v`: dejaría los volúmenes y bloquearía la restauración limpia.

Con mantenimiento público activo, detener y drenar API y workers. No arrancar ejecutables antiguos. Desde el árbol del corte fallido, con su configuración operativa ya cargada, ejecutar:

```bash
set -euo pipefail
B8_FAILED="$PWD/recuperacion-fallida-$(date -u +%Y%m%dT%H%M%SZ)"
install -d -m 700 "$B8_FAILED"
docker compose -p olympus-scribe stop backend frontend
docker compose -p olympus-scribe exec -T postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$B8_FAILED/db.dump"
docker compose -p olympus-scribe exec -T postgres pg_restore -l < "$B8_FAILED/db.dump" > "$B8_FAILED/db.lista"
docker run --rm -v olympus-scribe_uploads_data:/data:ro alpine tar -C /data -cf - . > "$B8_FAILED/uploads.tar"
tar -tf "$B8_FAILED/uploads.tar" > "$B8_FAILED/uploads.lista"
(cd "$B8_FAILED" && sha256sum db.dump uploads.tar > SHA256SUMS && sha256sum -c SHA256SUMS)
chmod 600 "$B8_FAILED"/*
```

Esperado: código 0, catálogo y tar legibles, dos comprobaciones OK. Guardar esta carpeta fuera de los volúmenes, en el circuito privado de recuperación. Si PostgreSQL no permite el dump, no continuar: detener postgres y conservar también una copia física completa de su volumen para diagnóstico. No borrar el único estado fallido.

Conservar los archivos de diagnóstico y sus checksums fuera de Docker. La copia previa al corte sigue siendo la pareja elegida para recuperar el servicio, cuyo procedimiento de restauración real ya debe haberse ensayado con A11; nunca confundirla con esta copia del fallo. Una vez verificados los catálogos, checksums y disponibilidad de la pareja previa:

```bash
docker compose -p olympus-scribe down -v --remove-orphans
test -z "$(docker volume ls -q --filter label=com.docker.compose.project=olympus-scribe)"
```

Esperado: código 0 y ningún volumen del proyecto. Seguir ahora «Restauración en volúmenes limpios» con la pareja previa al corte, en el árbol de B corregido. El migrador debe contener 75164fe, que admite los CHECK varchar IN reparsados por pg_restore. No editar el dump para simular una adopción válida. Mantener el tráfico público cerrado durante la restauración, nueva invalidación de sesiones y reset, reconciliación de revocaciones, migraciones y comprobación sintética autorizada. No reabrir estáticos públicos ni tokens antiguos. Si la copia es posterior a 006, invalidar también auth_sessions y auth_reset_digests antes de arrancar la API; el ledger impide volver a ejecutar 006 como método de invalidación.

Después de restaurar, con API y workers parados, ejecutar primero el runner de B corregido. Ejecutar después `node dist/scripts/backfillAttachments.js --decisiones /run/b15/decisiones.json` y `node dist/scripts/finalizeB.js` con `B_ATTACHMENTS_CUTOVER=writes-stopped`, y `node dist/scripts/verifyB.js --decisiones /run/b15/decisiones.json`. El archivo privado aprobado se monta en /run/b15/decisiones.json fuera del repositorio, sin symlinks, con permisos 0600; es el mismo en ambos comandos y declara explícitamente un array vacío si no hay decisiones. Estos ejecutables existen en la imagen backend; el ensayo local comprueba su ejecución real. El finalizador incrementa auth_version, revoca auth_sessions e invalida auth_reset_digests (las passkeys que valían en la copia siguen valiendo, como las contraseñas), sin consultar tablas retiradas por 011. Nunca usar la reejecución del ledger como sustituto de esa invalidación. Si una copia anterior a 006 bloquea en identidad, propiedad o adjuntos, mantener mantenimiento y resolver localmente antes de continuar. Esta guía no autoriza consultar ni modificar producción.

### Restauración en volúmenes limpios

Restaura una copia (`db.dump` y `uploads.tar`) en un proyecto que no tiene volúmenes, sin arrancar el backend hasta
el final. Se hace en el árbol nuevo, ya sin override: `~/olympus-scribe` cuando el corte de B ha cambiado los
nombres de los árboles, `~/olympus-scribe.next` si aún no.

1. El proyecto no tiene volúmenes. Esta orden no debe imprimir nada:

   ```bash
   docker volume ls -q --filter label=com.docker.compose.project=olympus-scribe
   ```

   Si quedan volúmenes del corte fallido, ejecutar primero B8: liberar el proyecto tras un corte fallido. No restaurar sobre ellos.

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

5. Después de restaurar, con API y workers parados, ejecutar primero el runner de B corregido. Ejecutar después `node dist/scripts/backfillAttachments.js --decisiones /run/b15/decisiones.json` y `node dist/scripts/finalizeB.js` con `B_ATTACHMENTS_CUTOVER=writes-stopped`, y `node dist/scripts/verifyB.js --decisiones /run/b15/decisiones.json`. El archivo privado aprobado se monta en /run/b15/decisiones.json fuera del repositorio, sin symlinks, con permisos 0600; es el mismo en ambos comandos y declara explícitamente un array vacío si no hay decisiones. Estos ejecutables existen en la imagen backend; el ensayo local comprueba su ejecución real. El finalizador incrementa auth_version, revoca auth_sessions e invalida auth_reset_digests (las passkeys que valían en la copia siguen valiendo, como las contraseñas), sin consultar tablas retiradas por 011. Nunca usar la reejecución del ledger como sustituto de esa invalidación. Si una copia anterior a 006 bloquea en identidad, propiedad o adjuntos, mantener mantenimiento y resolver localmente antes de continuar. Esta guía no autoriza consultar ni modificar producción.

6. La pila entera y sus comprobaciones. Antes, la entrada de tráfico del servidor (el Caddy de producción) tiene que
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

## Segundo paso con código

Con `SECOND_STEP_KEY` vacía nadie puede encenderlo y Ajustes no lo ofrece. La clave cifra los secretos de los códigos:
son 64 cifras hexadecimales (`openssl rand -hex 32`), se crea en el servidor, vive en su `.env` y no se imprime ni se
versiona.

- **La copia de seguridad la necesita.** El `.env` se guarda aparte de la base. Con una copia de la base y sin su
  clave, los códigos de la aplicación dejan de valer; los de rescate siguen sirviendo.
- **No se cambia ni se borra** mientras alguien lo tenga encendido, por lo mismo.
- **No se vuelve a una versión anterior a la migración 031** mientras alguien lo tenga encendido: esa versión no lo
  conoce y dejaría entrar solo con la contraseña.

Para quien ha perdido el móvil, las passkeys y los códigos de rescate, lo quita a mano quien administra el servidor,
después de comprobar por otra vía quién lo pide:

```bash
docker compose -p olympus-scribe exec -T backend node dist/scripts/removeSecondStep.js <correo de la cuenta>
```

Responde `segundo_paso_quitado` o `no_lo_tenia_encendido`. La contraseña no cambia.

## La ruta de los ficheros subidos: `/app/uploads`

Dentro del contenedor del backend, los ficheros subidos viven en `/app/uploads` (`UPLOADS_DIR`), que es el volumen
`uploads_data` (`olympus-scribe_uploads_data` en el servidor). Antes estaban en `/app/dist/uploads`. Una copia o un
script que use la ruta vieja de dentro del contenedor deja de copiar nada: hay que pasarlo al contenedor auxiliar de
la copia semanal. En desarrollo, sin Docker, `UPLOADS_DIR` es `uploads`, relativo al directorio del backend.

El backend corre como `node`, no como root. Por eso un volumen restaurado, o uno de antes de este cambio con ficheros
de root, necesita `uploads-perms`, que Compose corre solo en cada `up` antes del backend.

## Corte único de B y recuperación ensayada

B se despliega solo al terminar B15, decisión a5_single_deployment_2026_12_16. La aprobación del plan b15_plan_tonight_ok_2026_12_17 no autoriza código ni producción. Nix autorizó el código mediante b15_code_ok_2026_12_18, después de que el plan entre en lavado; la entrada del código en lavado exige otro OK de Nix, gate, e2e y revisión de Claude. El cambio de dominio se realiza en otra ventana. Caddy productivo requiere su propia aprobación y B no lo modifica.

El ensayo local se ejecuta desde la raíz con Node 24, Docker Compose y las dependencias de la cadena A instaladas, una orden cada vez. El ensayo y la pila e2e comparten los puertos 18443 y 18026: nunca se ejecutan a la vez; scripts/e2e.sh debe haber terminado y limpiado su pila antes de iniciar el ensayo. El último comando de esta lista lo ejecuta el coordinador:

    scripts/rehearse-b15.sh --check
    scripts/rehearse-b15.sh --run
    scripts/scan-b15.sh

El primer comando comprueba ejecutables, archivos y Compose sin crear datos. El segundo solo acepta los proyectos olympus-b15-cutover y olympus-b15-recovery, la configuración sintética .env.ci y volúmenes inicialmente ausentes. Si existen, se detiene sin borrarlos. No acepta un destino productivo. Ejecuta pausa y drenaje, copia PostgreSQL/uploads del mismo instante, runner, relleno, invalidación, verificación posterior, comprobación sintética por HTTP, reanudación del worker, limpieza completa y restauración en otro proyecto. Compara recuentos y hashes privados, vuelve a aplicar B e invalida credenciales otra vez sin abrir la API recuperada. Destruye únicamente sus propios volúmenes al terminar. Conserva recuentos, resultado y duración en .artifacts/b15; elimina dumps, archivos de volumen, listas de paths y material de autenticación del ensayo. La prueba testDb cutoverB confirma asimismo bajas y borrado físico, y los casos de migración comparan vacío con histórico, ledger y checksum.

El tercer comando lo ejecuta el coordinador con gitleaks v8.21.2 preparado y registrado por digest, con --pull never y sin red, sobre el repositorio y artefactos generados exclusivamente dentro de él. Conserva solo el número de hallazgos. El e2e de A ya añade scan-reset-artifacts.cjs sobre logs, HTML y trazas comprimidas; ambos controles son obligatorios. Un fallo conserva la aplicación en mantenimiento. No se copian datos privados, dumps reales ni evidencias operativas a CI.

Antes de proponer el corte productivo, Nix autoriza por separado el preflight agregado; resuelve localmente colisiones, propietarios y referencias ambiguas; fija presupuesto global, reserva libre y espacio para originales, canónicos, temporales, cuarentena y copia; confirma retención y ventana de recuperación. No se inventan números a partir del clon. UPLOADS_DIR debe ser absoluto y no contener componentes symlink. Verificar Node 24, Alpine y aarch64 con el ensayo de sharp aceptado en B12. No se repite ese ensayo en un commit sin cambios nativos. Verificar correo sin volver a rotar Gmail: su rotación de 2026-12-07 ya está cerrada.

Antes del preflight, configurar en el .env del servidor ATTACHMENTS_BUDGET_BYTES y
ATTACHMENTS_FREE_RESERVE_BYTES con los números aprobados por Nix para ese servidor, y
ATTACHMENTS_BACKUP_SAME_DEVICE con true o false según la copia comparta dispositivo con uploads.
Si comparte dispositivo, configurar también ATTACHMENTS_BACKUP_DB_BYTES con el número aprobado.
Sin estas claves obligatorias, el backend rechaza todas las subidas con 503 ATTACHMENT_TEMPORARY
y el preflight informa de que falta el presupuesto.

Antes del corte, listar por nombre las claves RATE_LIMIT_* del .env del servidor y comprobar los orígenes, sin imprimir valores:

```bash
for k in $(grep -oE '^RATE_LIMIT_[A-Z0-9_]+=' .env); do echo "${k%=}"; done
for k in ALLOWED_ORIGINS APP_URL API_URL; do if grep -q "^$k=." .env; then echo "$k: presente"; else echo "$k: falta o vacía"; fi; done
```

Retirar o revisar cada RATE_LIMIT_* configurada frente a B15; ya actúan en todos los entornos. Estos son los máximos y ventanas predeterminados, no valores del servidor. Los máximos vacíos usan el predeterminado; las ventanas son milisegundos positivos y no admiten vacío:

- RATE_LIMIT_LOGIN_MAX (10 por cuenta normalizada) y RATE_LIMIT_LOGIN_IP_MAX (100 por IP): fallos de login (401 o abortos), con RATE_LIMIT_LOGIN_MS (15 min). El mismo máximo por cuenta y la misma ventana, contados aparte, limitan las contraseñas falladas con la sesión abierta (cambiar la cuenta o darla de baja, ceder, dejar o eliminar un grupo y crear una llave).
- RATE_LIMIT_PASSWORD_RESET_MAX (3 por cuenta normalizada) y RATE_LIMIT_RESET_IP_MAX (100 por IP): solicitudes de recuperación, con RATE_LIMIT_RESET_MS (1 h).
- RATE_LIMIT_PASSWORD_VALIDATE_MAX y RATE_LIMIT_PASSWORD_RESET_CONFIRM_MAX (30 cada uno por IP): validaciones del enlace y confirmaciones de contraseña, contadas por separado con RATE_LIMIT_LOGIN_MS (15 min).
- RATE_LIMIT_GENERAL_MAX (300 peticiones API por usuario), RATE_LIMIT_STRICT_MAX (30 operaciones sensibles en users/search-users por usuario), RATE_LIMIT_UPLOADS_MAX (120 peticiones de medios por usuario) y RATE_LIMIT_IP_MAX (6000 peticiones API por IP, salvo salud): con RATE_LIMIT_MINUTE_MS (1 min).
- RATE_LIMIT_ATTACHMENT_MAX (20 subidas de imágenes por usuario): con RATE_LIMIT_UPLOAD_MS (10 min).
- RATE_LIMIT_CONTACT_MAX (5 mensajes de contacto por IP) y RATE_LIMIT_REGISTER_MAX (30 intentos de registro por IP), contados por separado: con RATE_LIMIT_HOUR_MS (1 h).

Si falta ALLOWED_ORIGINS, APP_URL o API_URL, completar antes de seguir. Nix debe confirmar que corresponden a los orígenes públicos https previstos, sin ruta ni barra final. Un origen bien formado pero equivocado, como el http://localhost predeterminado de Compose, permite arrancar el backend y rechaza todas las peticiones del navegador desde el dominio público.

Para el corte, anunciar nuevo login para todos, enlaces pendientes anulados y pausa. Detener también login, refresh, reset, cargas, papelera, recordatorios y worker; drenar operaciones iniciadas y detener la API anterior antes de cambios de esquema. No llamar solo lectura a dejar el código viejo conectado. Con todos los escritores parados, tomar la pareja consistente de PostgreSQL y uploads por el procedimiento A y verificar catálogo, archivo y espacio. La comprobación sintética aún no existe en esa copia. Mantener el commit anterior y configuración en el circuito privado, nunca en fixtures.

Ejecutar el runner de A, completar el delta de backfill y aplicar decisiones locales de cuarentena. Backfill y verificación posterior consumen el mismo archivo privado aprobado mediante --decisiones /run/b15/decisiones.json; nunca se omite para presentar como cero lo que no se comprobó. Ejecutar el finalizador solo después de reconciliar. El modo posterior debe ser apto: ninguna tabla requerida ausente; sin colisiones, escapes, asociaciones incorrectas, archivos activos ausentes, objetos publicables sin recodificación, diferencias de cuota, referencias históricas pendientes, reservas vencidas ni jobs sin avance. Confirmar que cada decisión prevista tiene reason=decision_operador, estado no publicable y ninguna asociación servible. Solo se publican recuentos. Los excesos de cuota no borran datos ni bloquean lectura, pero impiden nuevas subidas. Conservar originales y metadatos privados hasta cerrar la ventana de recuperación; no eliminar huérfanos por edad.

Con tráfico público en mantenimiento, Nix debe autorizar específicamente crear las cuentas de comprobación y sus buzones controlados. Tras la copia, comprobar salud, login nuevo, nota con imagen, compartir/revocar, medio denegado a otro usuario, grupo/invitación aceptada, reset por el transporte previsto y cabeceras reales. El ensayo local usa Mailpit; no afirma haber comprobado SMTP productivo. Reanudar el worker solo después de verificar registro y asociaciones. Borrar primero grupos de comprobación, después sus cuentas por las rutas reautenticadas y esperar a que terminen sus trabajos. Comprobar cero cuentas, contenido, bytes o reservas pendientes de esas pruebas; encolar no es limpiar. Los tombstones técnicos sin identidad pueden permanecer y siguen contados. Nix da conformidad antes de reabrir. Si falta autorización, limpieza o reconciliación, o se supera la pausa aprobada, no reabrir.

Ante fallo, detener API y workers, conservar el estado fallido en el circuito privado y restaurar PostgreSQL/uploads de la misma pareja en volúmenes limpios aislados. No arrancar el código antiguo públicamente, no restaurar solo una mitad y no reutilizar la copia nocturna como si fuera la del corte. Volver a aplicar B corregido, invalidar sesiones y resets y repetir verificaciones. Antes de reabrir escrituras no se pierden cambios nuevos de usuarios porque no se aceptaron; sí se pierde trabajo de migración o comprobación posterior a la copia. Después de reabrir se pierden altas, notas, adjuntos, claves, permisos, membresías y bajas posteriores. Correo, descargas y copias externas no se deshacen. Preferir reparar hacia delante cuando sea viable. Nix reconcilia revocaciones, bajas y transferencias antes de abrir una restauración; si no puede establecer el estado seguro, mantener mantenimiento.

La retención real de backups y de la copia previa queda pendiente de confirmación de Nix y bloquea la propuesta productiva. No se promete borrado instantáneo en copias ni revocación de contenido descargado. Los límites de abuso en memoria se reinician y una segunda réplica exige almacén compartido; cuotas y autorizaciones siguen persistidas. La copia de IONOS sigue siendo una acción externa pendiente de Nix: aceptar B para Oracle no certifica su retirada.
