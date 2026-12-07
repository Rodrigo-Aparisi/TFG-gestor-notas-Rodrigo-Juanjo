# Lavado A1: finales de línea LF y Prettier en todo el repo (plan de implementación)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dejar en `lavado` los incrementos 1 y 2 del subproyecto A: los finales de línea fijados en LF y todo el código
formateado con una sola configuración de Prettier, para que B parta de ahí sin choques de formato.

**Architecture:** Tres commits pequeños en la rama `lavado-a/01-lf-prettier`, que sale de `lavado`: `.gitattributes`
(commit 1), configuración y formateo de Prettier (commit 2) y `.git-blame-ignore-revs` con los hashes de los dos
(commit 3). No cambia ningún comportamiento. Se acepta con la regla de la spec (3.2): gate completo sobre un
`git archive` sin ningún fallo nuevo frente a la línea base y con `format:check` del frontend en verde.

**Tech Stack:** Git (atributos de texto), Prettier 3.8.3 (la versión del lockfile del frontend), Docker con `node:18`
para instalar y ejecutar (Node 18 sigue siendo el de CI hasta el incremento 6).

**Spec:** `docs/superpowers/specs/2026-12-07-lavado-a-despliegue-y-herramientas-design.md`, secciones 3.2, 4.1 y 5
(incrementos 1 y 2).

## Global Constraints

- Commit 1 solo finales de línea; commit 2 solo Prettier (spec 3.2).
- Los hashes de los commits 1 y 2 van a `.git-blame-ignore-revs`; por eso, después del commit 3, la rama no se
  rebasa, no se aplasta y no se reescribe: entra en `lavado` con fast-forward o con un merge que conserve los commits.
- Regla de aceptación (spec 3.2): gate completo sobre un `git archive` del commit, sin ningún fallo nuevo frente a la
  línea base (los mismos códigos de salida, los mismos errores y avisos sin contar números de línea, tests que pasan,
  nunca menos); un paso que se pone en verde ya no puede volver a fallar (`format:check` desde el commit 2).
- Línea base: el gate de 0d4ca46, cuyo árbol es el de `rodrigo` en d2fd449 (el código de `lavado` es ese más dos
  specs en Markdown).
- Mensajes de commit en castellano, en el estilo del repo (`chore(...)`, `style(...)`). Sin trailer `Co-Authored-By`:
  son commits de configuración y de formateo automático, no trabajo escrito a mano.
- Nada de push sin el permiso de Nix; la rama entra en `lavado` tras la revisión de Codex y el OK de Nix (spec 4.1).

## Decisiones de este plan (para la revisión de Codex y el OK de Nix)

1. **Markdown queda fuera de Prettier** (`*.md` en `.prettierignore`). La spec dice "todo el repo"; formatear los 13
   ficheros `.md` solo rellena tablas (hasta 347 líneas cambiadas en `docs/documentation.md`), tocaría la spec ya
   aprobada y los planes antiguos, y obligaría a formatear con Prettier cada spec y plan que escriban los modelos. El
   formato del código, que es lo que evita choques entre A y B, queda entero. Si Nix prefiere incluirlo, basta con no
   añadir esa línea: el resto del plan no cambia.
2. **`.claude/` y `.beads/` en `.prettierignore`**: en la copia de trabajo principal existen (sin versionar) y
   `.claude/worktrees/` contiene otras copias del repo; `prettier --write .` no debe entrar ahí.
3. **El backend usa el `.prettierignore` de la raíz** (`--ignore-path ../.prettierignore` en sus scripts `format` y
   `format:check`): Prettier solo lee el `.prettierignore` del directorio donde se ejecuta, y sin esto
   `backend/migrations/README.md` contaría como fichero sin formatear.
4. **Una sola versión para formatear, 3.8.3.** El backend tiene 3.8.1 en su lockfile; se comprueba (tarea 3, paso 6)
   que 3.8.1 da por buenos los mismos ficheros, así que no hace falta tocar dependencias en A1. La unificación de
   versiones llega con `npm update` en el incremento 6.

## Hechos comprobados al escribir el plan (en 90d71a7)

- El índice de Git ya está en LF: en 28ea8eb, `git ls-files --eol` da 242 `i/lf`, 4 `i/-text` (los PNG), 2 `i/none`
  (los `.gitkeep` vacíos) y ningún `i/crlf`. (La primera versión de este plan decía 239: era el recuento de `rodrigo`
  en d2fd449, sin las dos specs ni este plan.) El commit 1 no cambia el contenido de ningún fichero; lo que aporta es que, a
  partir de él, un fichero con CRLF se normaliza a LF al hacer `git add` (hoy entraría tal cual) y que cualquier
  checkout sale en LF.
- La copia de trabajo principal tiene 167 ficheros con CRLF en disco que Git no ve por la caché de `stat` (K-93). Eso
  no está en el repo y no lo arregla esta rama; ver tarea 5.
- Prettier 3.8.3 con `endOfLine: "lf"` cambia 139 ficheros de los que 13 son `.md`; sin Markdown, 126: 54 `.ts`, 52
  `.tsx`, 11 `.css`, 5 `.js`, 2 `.json`, 1 `.html` (`frontend/public/index.html`) y 1 `.yml` (`docker-compose.yml`,
  solo comillas dobles a simples).
- `docker compose config --no-interpolate` funciona sin `.env` y sirve para comprobar que el YAML no cambia de
  significado.

## Ficheros

- Crear: `.gitattributes` (commit 1).
- Modificar: `.prettierrc` (`endOfLine`), `.prettierignore` (Markdown, `.claude/`, `.beads/`),
  `backend/package.json` (scripts `format` y `format:check`) y los 126 ficheros que formatea Prettier (commit 2).
- Crear: `.git-blame-ignore-revs` (commit 3).

---

### Task 1: Copia de trabajo aislada y dependencias

**Files:** ninguno del repo.

**Interfaces:**
- Produces: la copia `.claude/worktrees/lavado-a` en la rama `lavado-a/01-lf-prettier`, con `frontend/node_modules`
  y `backend/node_modules` instalados desde sus lockfiles. Las tareas siguientes usan
  `frontend/node_modules/.bin/prettier` (3.8.3) y `backend/node_modules/.bin/prettier` (3.8.1).

- [ ] **Step 1: Crear la rama y la copia de trabajo desde `lavado`**

Desde la copia principal del repo:

```bash
git worktree add -b lavado-a/01-lf-prettier .claude/worktrees/lavado-a lavado
cd .claude/worktrees/lavado-a
git log --oneline -1
export SCRATCH=<directorio temporal propio, fuera del repo (en una sesión de Claude Code, su scratchpad)>
mkdir -p "$SCRATCH"
```

Expected: el último commit de `lavado` (el de este plan). Todos los ficheros temporales de este plan van a
`$SCRATCH`, nunca al repo.

- [ ] **Step 2: Instalar dependencias con Node 18, como CI**

```bash
for p in backend frontend; do
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD/$p":/w -w /w node:18 npm ci --no-audit --no-fund
done
frontend/node_modules/.bin/prettier --version
backend/node_modules/.bin/prettier --version
git status --porcelain
```

Expected: `3.8.3`, `3.8.1` y `git status` vacío (`node_modules/` está en `.gitignore`).

### Task 2: Commit 1, finales de línea en LF

**Files:**
- Create: `.gitattributes`

**Interfaces:**
- Produces: el hash del commit 1, que la tarea 4 escribe en `.git-blame-ignore-revs`.

- [ ] **Step 1: Comprobar que hoy un CRLF entra tal cual (la prueba que debe cambiar)**

```bash
printf 'linea uno\r\nlinea dos\r\n' > probe-crlf.txt
git add probe-crlf.txt
git ls-files --eol probe-crlf.txt
git rm --cached -q probe-crlf.txt
```

Expected: `i/crlf` (sin `.gitattributes`, Git guarda los CRLF).

- [ ] **Step 2: Escribir `.gitattributes`**

```gitattributes
# Finales de línea: LF en el repositorio y en cualquier checkout, también en Windows.
* text=auto eol=lf

# Binarios: sin conversión ni diff de texto.
*.png binary
*.jpg binary
*.jpeg binary
*.gif binary
*.ico binary
*.webp binary
*.pdf binary
*.woff binary
*.woff2 binary
*.ttf binary
*.eot binary
```

- [ ] **Step 3: Repetir la prueba: ahora el CRLF se normaliza**

```bash
git add probe-crlf.txt
git ls-files --eol probe-crlf.txt
git rm --cached -q probe-crlf.txt
rm probe-crlf.txt
```

Expected: `i/lf ... attr/text=auto eol=lf`.

- [ ] **Step 4: Renormalizar y comprobar que no cambia ningún contenido**

```bash
git add --renormalize .
git add .gitattributes
git status --porcelain
git ls-files --eol | awk '{print $1}' | sort | uniq -c
git ls-files --eol | grep -E '\.png$' | awk '{print $1, $3}'
```

Expected: `git status` muestra solo `A  .gitattributes`; los recuentos son 243 `i/lf` (los 242 de 28ea8eb más
`.gitattributes`), 4 `i/-text` y 2 `i/none`; los PNG con `attr/-text` (por `binary`).

- [ ] **Step 5: Commit**

```bash
git commit -m "chore(git): finales de línea LF en el repositorio (.gitattributes)

Fija text=auto eol=lf y marca los binarios. El índice ya estaba en LF,
así que ningún fichero cambia; a partir de aquí un CRLF se normaliza al
hacer git add y cualquier checkout sale en LF (K-93)."
git rev-parse HEAD
```

Anotar el hash: es `COMMIT_1` en la tarea 4.

### Task 3: Commit 2, Prettier en todo el código

**Files:**
- Modify: `.prettierrc:9` (`"endOfLine": "auto"` a `"lf"`)
- Modify: `.prettierignore` (añadir Markdown, `.claude/` y `.beads/`)
- Modify: `backend/package.json` (scripts `format` y `format:check`)
- Modify: los 126 ficheros que reformatea Prettier

**Interfaces:**
- Consumes: los binarios de Prettier de la tarea 1.
- Produces: el hash del commit 2 para la tarea 4; desde aquí `npm run format:check` del frontend y del backend
  terminan con 0 y no pueden volver a fallar.

- [ ] **Step 1: Comprobar el estado de partida (la prueba que debe pasar a verde)**

```bash
(cd frontend && npm run format:check > $SCRATCH/a1-fe-before.txt 2>&1; echo "frontend exit=$?")
grep -c '^\[warn\] src' $SCRATCH/a1-fe-before.txt
docker compose config --no-interpolate > $SCRATCH/a1-compose-before.yml
```

Expected: `frontend exit=1` y 82 ficheros sin formatear (como en la línea base). Si `npm` del host no es usable,
ejecutar la misma orden dentro de `node:18` como en la tarea 1.

- [ ] **Step 2: Configuración**

En `.prettierrc`, cambiar solo la línea de `endOfLine`:

```json
  "endOfLine": "lf"
```

Añadir al final de `.prettierignore`:

```gitignore

# Copias de trabajo y estado local (sin versionar)
.claude/
.beads/

# Documentación: Prettier solo formatea código y configuración (plan A1, decisión 1)
*.md
```

En `backend/package.json`, cambiar los dos scripts:

```json
    "format": "prettier --write . --ignore-path ../.prettierignore",
    "format:check": "prettier --check . --ignore-path ../.prettierignore",
```

- [ ] **Step 3: Formatear todo el repo con 3.8.3**

```bash
frontend/node_modules/.bin/prettier --write . > $SCRATCH/a1-write.txt
git status --porcelain | wc -l
git status --porcelain | grep -vE '^ M ' || true
git diff --name-only | grep -E '\.md$' || echo "ningún .md cambiado"
```

Expected: 129 ficheros modificados (los 126 formateados más `.prettierrc`, `.prettierignore` y
`backend/package.json`), todos ` M` (ninguno nuevo ni borrado) y ningún `.md`.

- [ ] **Step 4: Comprobar que el YAML de compose no cambia de significado**

```bash
docker compose config --no-interpolate > $SCRATCH/a1-compose-after.yml
diff $SCRATCH/a1-compose-before.yml $SCRATCH/a1-compose-after.yml && echo "compose idéntico"
```

Expected: `compose idéntico`.

- [ ] **Step 5: Comprobar que no hay nada más que formato**

El código se compara por su árbol sintáctico con la herramienta del coordinador
`~/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul/05-impl-a/tools/ast-equal.cjs`: analiza cada fichero
`.ts`, `.tsx` y `.js` antes y después con el compilador de TypeScript y compara los árboles sin posiciones,
comentarios, paréntesis, estilo de comillas, comas finales ni comillas en claves de objeto; el texto JSX lo compara
como lo lee React (con `{' '}` igual a un espacio). Se probó al escribir este plan: da 111 ficheros equivalentes y
detecta un `!` añadido, un identificador cambiado, una palabra cambiada en una cadena y un espacio quitado en JSX.

```bash
T=~/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul/05-impl-a/tools
rm -rf $SCRATCH/a1-before && mkdir $SCRATCH/a1-before && git archive HEAD | tar -x -C $SCRATCH/a1-before
git diff --name-only > $SCRATCH/a1-files.txt
node $T/ast-equal.cjs "$PWD/frontend/node_modules/typescript" $SCRATCH/a1-before "$PWD" $SCRATCH/a1-files.txt
for f in $(grep -E '\.json$' $SCRATCH/a1-files.txt); do
  python3 -I -c "import json,sys; a,b=(json.load(open(x)) for x in sys.argv[1:]); sys.exit(a!=b)" $SCRATCH/a1-before/$f $f \
    && echo "JSON igual: $f" || echo "JSON DISTINTO: $f"
done
git diff -- '*.css' '*.html' | grep -E '^[-+]' | grep -vE '^(\+\+\+|---)' | head -60
```

Expected: `111 files compared, 0 with a different syntax tree`; `JSON igual` para `backend/tsconfig.json` y
`frontend/src/config/themeConfig.json`, y `JSON DISTINTO` solo para `backend/package.json`, cuyo único cambio deben
ser los dos scripts del paso 2 (comprobarlo con `git diff backend/package.json`). En CSS, solo sangría, comillas,
saltos de línea, el cero inicial (`.5s` a `0.5s`) y los colores hexadecimales en minúsculas (`#4CAF50` a `#4caf50`);
en HTML, solo sangría, saltos de línea, `<!doctype html>` en minúsculas y `/>` en las etiquetas vacías. Si algo más
cambia, parar y avisar.

- [ ] **Step 6: Las dos versiones de Prettier dan el repo por formateado**

```bash
frontend/node_modules/.bin/prettier --check .; echo "raíz 3.8.3 exit=$?"
(cd backend && npm run format:check > /dev/null 2>&1; echo "backend 3.8.1 exit=$?")
(cd frontend && npm run format:check > /dev/null 2>&1; echo "frontend 3.8.3 exit=$?")
```

Expected: los tres con `exit=0`.

- [ ] **Step 7: Tests rápidos del frontend y del backend con Node 18**

```bash
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e CI=true -v "$PWD/frontend":/w -w /w node:18 npm run test:ci 2>&1 | grep -E '^Tests:'
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e NODE_ENV=test \
  -e JWT_SECRET=test-jwt-secret-key-for-ci-pipeline-only-32chars -e DB_HOST=localhost -e DB_USER=test \
  -e DB_PASSWORD=test -e DB_NAME=test -v "$PWD/backend":/w -w /w node:18 npm run test:ci 2>&1 | grep -E '^Tests:'
```

Expected: `Tests: 100 passed, 100 total` y `Tests: 220 passed, 220 total`. (El gate completo es la tarea 5;
esto solo evita llegar a él con algo roto.)

- [ ] **Step 8: Commit**

```bash
git add -A
git status --porcelain | grep -vE '^M  ' || echo "solo modificaciones"
git commit -q -m "style: Prettier en todo el código con una sola configuración

endOfLine lf en .prettierrc; .prettierignore deja fuera la documentación
en Markdown y las copias locales (.claude/, .beads/); los scripts de
formato del backend usan el .prettierignore de la raíz. Solo formato:
ningún cambio de comportamiento."
git rev-parse HEAD
```

Anotar el hash: es `COMMIT_2` en la tarea 4.

### Task 4: Commit 3, `.git-blame-ignore-revs`

**Files:**
- Create: `.git-blame-ignore-revs`

**Interfaces:**
- Consumes: `COMMIT_1` y `COMMIT_2` (hashes completos de 40 caracteres).

- [ ] **Step 1: Comprobar que hoy `git blame` atribuye líneas al formateo**

`frontend/src/services/accountService.ts` es uno de los ficheros que reformatea el commit 2.

```bash
COMMIT_2=<hash completo de la tarea 3>
git blame --porcelain frontend/src/services/accountService.ts | grep -c "^$COMMIT_2 "
```

Expected: un número mayor que 0.

- [ ] **Step 2: Escribir el fichero con los dos hashes completos**

```text
# Commits de solo formato que `git blame` debe saltarse.
# Uso: git config blame.ignoreRevsFile .git-blame-ignore-revs (GitHub lo aplica solo).

# chore(git): finales de línea LF en el repositorio (.gitattributes)
COMMIT_1
# style: Prettier en todo el código con una sola configuración
COMMIT_2
```

(Sustituir `COMMIT_1` y `COMMIT_2` por los hashes reales de las tareas 2 y 3.)

- [ ] **Step 3: Comprobar que el blame ya no los muestra, salvo las líneas que Git no puede atribuir**

Git no puede atribuir a ningún commit anterior algunas líneas que creó el formateo (sobre todo líneas en blanco y
llaves sueltas); con `--ignore-revs` las deja en el commit ignorado y, con `blame.markUnblamableLines`, las marca con
`*`. Lo que se comprueba es que ninguna otra línea quede atribuida al formateo.

```bash
git blame --porcelain --ignore-revs-file .git-blame-ignore-revs frontend/src/services/accountService.ts \
  | grep -c "^$COMMIT_2 " || true
N=0
for f in $(git diff --name-only HEAD~1 HEAD); do
  n=$(git -c blame.markUnblamableLines=true blame -s --ignore-revs-file .git-blame-ignore-revs "$f" \
    | grep -c "^${COMMIT_2:0:7}")
  N=$((N + n))
done
echo "líneas del formateo sin marca de no atribuible: $N"
```

Expected: `3` en `accountService.ts` (las líneas 108, 117 y 129, marcadas `*`; antes eran 64) y
`líneas del formateo sin marca de no atribuible: 0`. (Esta comprobación se corrigió tras la primera ejecución: el
plan esperaba 0 líneas en `accountService.ts`, que Git no permite.)

- [ ] **Step 4: Commit**

```bash
git add .git-blame-ignore-revs
git commit -m "chore(git): git blame se salta los commits de LF y de Prettier"
git log --oneline -4
```

Expected: los tres commits de A1 sobre el último de `lavado`.

### Task 5: Aceptación y entrada en `lavado` (coordinador)

**Files:** ninguno del repo. La evidencia va a
`~/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul/05-impl-a/a1/`.

- [ ] **Step 1: Gate completo sobre un `git archive` de la rama, dentro de `node:18`**

Con el mismo script del gate del hotfix (`02-hotfix/gate6/gate-script.sh`, salida completa de cada paso):

```bash
E=~/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul
C=$(git rev-parse lavado-a/01-lf-prettier)
S=$SCRATCH/gate-a1
mkdir -p $E/05-impl-a/a1/gate $S && git archive --format=tar $C | tar -x -C $S
printf 'candidate %s\ntree %s\n' $C "$(git rev-parse $C^{tree})" > $E/05-impl-a/a1/gate/candidate.txt
cp $E/02-hotfix/gate6/gate-script.sh $E/05-impl-a/a1/gate/gate-script.sh
docker run --rm -v $S:/w -v $E/05-impl-a/a1/gate/gate-script.sh:/s.sh:ro node:18 bash /s.sh \
  > $E/05-impl-a/a1/gate/node18-run.txt 2>&1
```

- [ ] **Step 2: Comparar con la línea base**

```bash
python3 -I $E/05-impl-a/tools/compare-gate.py $E/02-hotfix/gate6/node18-run.txt \
  $E/05-impl-a/a1/gate/node18-run.txt --must-pass "frontend: npm run format:check" \
  | tee $E/05-impl-a/a1/gate/compare.md
```

Expected: `VERDICT: acceptable (no new failure)`, con `frontend: npm run format:check` en verde, el resto de pasos
con el mismo resultado que la línea base y 220 y 100 tests.

- [ ] **Step 3: Revisión de Codex** (sesión nueva, solo lectura): cumplimiento de este plan y de la spec 3.2, y
  calidad (que el commit 2 sea solo formato). Los hallazgos vuelven al responsable (Claude).

- [ ] **Step 4: OK de Nix y entrada en `lavado` sin reescribir los commits**

```bash
cd .claude/worktrees/lavado
git merge --ff-only lavado-a/01-lf-prettier
git log --oneline -4
```

Si `lavado` avanzó mientras tanto y el fast-forward no es posible, `git merge --no-ff lavado-a/01-lf-prettier`
(nunca rebase: cambiaría los hashes de `.git-blame-ignore-revs`).

- [ ] **Step 5 (opcional, para Nix): poner en LF la copia de trabajo principal.** Tras traer `lavado` a la copia
  principal, sus 167 ficheros con CRLF en disco siguen ahí hasta que se vuelvan a escribir. Con la copia limpia:
  `git rm -r -q --cached . && git reset -q --hard`. Reescribe los ficheros versionados desde el índice; no toca los no
  versionados (`.claude/`, `.beads/`, `.env`).
