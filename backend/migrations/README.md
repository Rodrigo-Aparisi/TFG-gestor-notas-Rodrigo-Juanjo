# Migraciones de la base de datos

El esquema de Postgres lo crea y lo pone al día un ejecutor propio (`backend/src/migrate.ts`, sin
dependencias nuevas). Lee los ficheros `NNN_nombre.sql` de este directorio en orden numérico,
aplica los que faltan y anota cada uno en la tabla `schema_migrations` (versión, nombre, sha256 del
fichero y fecha).

## Cómo se ejecuta

- Con Docker: el servicio `migrate` de `docker-compose.yml` corre `node dist/migrate.js` con la
  imagen del backend en cada `docker compose up`, cuando Postgres está sano, y el backend no arranca
  hasta que termina con código 0.
- En desarrollo, con `backend/.env` (las mismas variables `DB_*` que el backend):
  `npm run migrate`.
- Repetirlo no cambia nada: solo se aplica lo que no está en `schema_migrations`.

## Qué hace

1. Toma un cerrojo de Postgres (`pg_advisory_lock`) durante toda la ejecución: si dos ejecutores
   arrancan a la vez, el segundo espera y luego no encuentra nada pendiente.
2. Base vacía: aplica `000_baseline.sql` y anota 000 a 003 en una sola transacción. 001 a 003 son
   las migraciones históricas; su efecto ya está en 000, así que no se ejecutan.
3. Base con tablas y sin `schema_migrations` (la de producción antes del lavado): compara su esquema
   con `baseline-manifest.json` (tablas, aunque no tengan columnas; columnas con tipo, nulidad y
   valor por defecto; restricciones, con sus disparadores internos activos; índices, vistas,
   funciones y disparadores, activos o no; el orden de las columnas no cuenta).
   Si coincide, crea el registro y anota 000 a 003 en una sola transacción, sin ejecutar nada. Si
   no, se detiene, lista lo que falta, sobra o es distinto, y no anota nada: decide una persona.
4. Después aplica 004 en adelante, cada fichero en su propia transacción. Si un fichero falla, no
   queda nada de él y el ejecutor sale con error. Antes de anotar un fichero comprueba que su
   transacción sigue abierta (un valor fijado con `SET LOCAL` al empezar): si el fichero la cerró
   por su cuenta, no lo anota y se detiene.
5. Se detiene con error si el sha256 de una migración ya aplicada cambió, si una versión anotada
   ya no tiene fichero o si hay una pendiente anterior a la última aplicada.

## Cómo escribir una migración nueva

- Un fichero `NNN_nombre.sql` con el número siguiente al mayor existente, nombre en minúsculas con `_`.
- Sin `BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT` ni ningún otro control de transacción: el
  ejecutor envuelve el fichero en su transacción y rechaza, antes de ejecutar nada, cualquier
  fichero que traiga uno en una sentencia de primer nivel, también con comentarios en medio
  (`COMMIT/*x*/;`). Los `BEGIN ... END` de los cuerpos de funciones y bloques `DO` (entre `$$`)
  sí valen.
- Idempotente cuando sea posible (`IF NOT EXISTS`, `IF EXISTS`).
- Nunca se edita una migración ya aplicada: un cambio es un fichero nuevo.
- Su test corre contra Postgres real (`npm run test:pg`, `src/__tests__/pg/`), con una base propia
  creada por `src/__tests__/helpers/testDb.ts`.

## El manifiesto de adopción

`baseline-manifest.json` es el esquema que dejan 000 a 003 aplicadas en limpio. Se genera en una
base temporal del servidor de `DB_*` (hace falta permiso `CREATEDB`), y al generarlo se comprueba
que 001 a 003 no cambian el esquema de 000:

- `npm run migrate:manifest` lo escribe.
- `npm run migrate:manifest:check` comprueba que el fichero versionado sigue siendo el que sale de
  000 a 003; el gate lo ejecuta en cada candidato.

Compara, por nombre: las tablas y su clase (UNLOGGED o particionada); las columnas con su tipo,
su colación cuando no es la del tipo, NOT NULL, DEFAULT, identity y si son generadas; las
restricciones; los índices; las vistas, y si son materializadas; las funciones; y los disparadores,
y si están activos. No compara el orden de las columnas (producción lo tiene distinto en
`note_groups` y `notes`), propietarios ni permisos, RLS ni políticas, parámetros de las secuencias,
valores de los tipos enum ni restricciones de dominios, opciones de almacenamiento ni herencia.

Los cuerpos de las funciones se comparan sin comentarios ni espacios de más: 001 vuelve a crear
`cleanup_expired_tokens()` con comentarios dentro, y una base que pasó por 001 (producción) tiene
ese texto, mientras que una creada desde 000 tiene el de 000.
