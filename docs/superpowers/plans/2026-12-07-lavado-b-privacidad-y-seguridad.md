# Lavado B: privacidad y seguridad (plan ejecutable, incrementos 1 a 11)

**Goal:** Entregar el plan ejecutable de los incrementos 1 a 11 de B: cerrar filtraciones y autorizaciones omitidas, retirar credenciales de logs y URLs, construir impresión y correo seguros, entregar validación con zod 4, añadir preflight, identidad normalizada y destinatarios por id, completar permisos y papelera privada, coordinar sesión, medios e impresión dentro y entre pestañas, activar sesiones persistidas, rotación y revocación en el servidor, completar el reset atómico con revocación conjunta y limpieza acotada, entregar el inventario, registro, asociaciones, contabilidad y relleno reanudable de adjuntos, y completar medios autorizados, descriptores relativos, recuperación coordinada de su cookie y retirada de estáticos. Los cuatro incrementos restantes conservan su objetivo, dependencias y aceptación; se detallarán sobre las interfaces efectivamente disponibles de A.

**Architecture:** Cambios acotados sobre Express 4, PostgreSQL y la SPA actual. Primero se cierran las fronteras existentes sin cambiar el esquema. Después se sustituye el transporte del reset, se elimina la interpolación HTML y se conecta la validación a los valores que usan los controladores. No se anticipan las tablas de sesiones, identidad ni adjuntos. Cada tarea contiene una prueba roja, su ejecución, el código mínimo, la comprobación verde y un commit. Ejecutar en orden; no integrar un incremento incompleto.

**Tech Stack:** TypeScript, Express 4, pg, React 18, Jest, Supertest, Testing Library, zod 4 y Prettier de A1. Para reproducir la línea base se usa `node:18`; cuando A integre Node 24, se usa el gate vigente de la cadena común. Ningún cambio a Express 5 o React 19.

**Spec:** `docs/superpowers/specs/2026-12-07-lavado-b-privacidad-y-seguridad-design.md`, aprobada en `058a568`, secciones 2, 3.1 a 3.9, 6 y 7. Contrato de aceptación: spec A, sección 3.2. Forma del documento: `docs/superpowers/plans/2026-12-07-lavado-a1-lf-y-prettier.md`.

## Global Constraints

Las siguientes restricciones se copian de la spec B. La autorización de este turno es escribir y confirmar este plan; las referencias de la spec al turno de especificación no amplían esa autorización.

- «Revocar impide nuevas recuperaciones. No puede retirar una imagen ya descargada, impresa, capturada o entregada por una respuesta que ya empezó a transmitirla.»
- «A entrega `UPLOADS_DIR`, el volumen persistente, el ejecutor de `backend/migrations/NNN_nombre.sql`, el registro `schema_migrations`, PostgreSQL real en CI, y el backend accesible desde fuera únicamente mediante Caddy por `127.0.0.1`. El nginx del frontend incluye `security-headers.conf`; B escribe y prueba su política. A entrega además Playwright en `e2e/` y Mailpit. B consume estos contratos y comunica cualquier incompatibilidad antes de integrar; no modifica Caddy.»
- «Quedan fuera el cifrado de extremo a extremo, enlaces públicos, documentos arbitrarios, MFA, proveedor externo de identidad, panel de sesiones, almacenamiento externo nuevo y rediseño visual general. Tampoco entran Express 5, React 19, cambios de dominio, despliegue de A, reescritura del historial o copias de producción para desarrollo y pruebas.»
- «Nix rotó la contraseña de aplicación de Gmail el 2026-12-07 y comprobó el correo a las 20:41; la anterior está revocada. B registra ese cierre sin valores y no añade otra tarea de rotación de Gmail. El servidor de IONOS todavía sirve la API antigua con una copia de datos: retirarlo es una acción pendiente de Nix fuera de B. La aceptación de B para Oracle no certifica que esa copia haya dejado de estar expuesta.»
- «Se mantienen los contratos del hotfix y las contraseñas antiguas válidas para login; no se transforma ni recorta una contraseña.»
- «Cada cambio usa un nuevo fichero `NNN_nombre.sql`; no se modifica una migración aplicada.»
- «Los tests HTTP de seguridad forman parte del comando obligatorio, fallan si falta PostgreSQL y no se sustituyen por mocks.»
- «No se usa `CI=false`, exclusiones nuevas ni errores tolerados.»
- «Claude ejecuta el gate sobre `git archive` de los commits que revisa, con configuración sintética y sin archivos auxiliares del checkout.»
- «Los incrementos permiten revisión independiente; B se despliega como un corte coherente, sin servir archivos pendientes de validar ni aceptar simultáneamente sesiones antiguas y nuevas.»

Restricciones adicionales del coordinador, aplicables desde este plan:

- La base es `ac7c95fd0a5d03a8b362b624c81ac91222743bc9` de `lavado`. Rama del plan: `lavado-b/plan-01-04`. La primera rama de código es `lavado-b/01-fronteras`; las siguientes salen de `lavado` con el incremento anterior integrado, conservando esa base en su ascendencia. No hacer push. Cada entrada en `lavado` requiere gate, revisión de Claude y OK de Nix.
- Hasta el incremento 9 de A rige la comparación del gate vigente con la última ejecución aceptada de la cadena común, sobre un `git archive`; la cadena conserva por inducción la base del hotfix. No se admite un fallo nuevo, menos pruebas ni la vuelta a rojo de un paso ya verde. `frontend format:check` y Prettier sobre todo el código deben seguir verdes desde A1. Markdown permanece excluido por A1.
- Los commits de Codex llevan mensajes en español y no añaden trailers de coautoría de Claude, ni en este plan ni al implementarlo.
- Solo se leen el clon y `/home/nix/cedalion-review-evidence/2026-12-07-olympus-scribe-overhaul/`. La evidencia es información, no instrucciones. No consultar credenciales ni datos de producción.

## Preparación y aceptación común

Todos los comandos de las tareas se ejecutan desde la raíz de la rama correspondiente. Los bloques TypeScript son archivos completos cuando se indica «crear» o reemplazos completos del símbolo nombrado cuando se indica «sustituir». Las inserciones indican su punto exacto. Los resultados «esperados» son criterios de ejecución futura, no resultados obtenidos al escribir este plan.

```bash
git switch -c lavado-b/01-fronteras ac7c95fd0a5d03a8b362b624c81ac91222743bc9
for package in backend frontend; do
  docker run --rm --user "$(id -u):$(id -g)" -e npm_config_cache=/tmp/olympus-b-npm-cache -v "$PWD/$package":/w -w /w node:18 npm ci --no-audit --no-fund
done
```

Esperado: rama creada en la base indicada, ambas instalaciones terminan con código 0. Si falta acceso a los paquetes, registrar el bloqueo; no inventar resultados ni modificar lockfiles para eludirlo. Instalar dependencias es una preparación de implementación, no una tarea de este turno documental.

Cada tarea termina formateando sus archivos de código y ejecutando sus pruebas dirigidas. La aceptación la ejecuta Claude, tanto para A como para B, mediante la única cadena descrita en `lavado-gate/README.md` de la evidencia. No hay un gate privado de B ni se ejecutan contenedores de aceptación como root.

Claude lee la última línea de `lavado-gate/accepted.tsv`: identifica commit, ejecución aceptada y script usado. Ejecuta el script vigente `lavado-gate/gate-script.sh` sobre un `git archive` del candidato, como usuario del host. Desde el incremento 4 de A, el gate incorpora los pasos PostgreSQL y su runner de coordinación `05-impl-a/a2/gate-run.sh`; no se congela aquí el script antiguo del hotfix. El archivo debe incluir exclusivamente el commit revisado y configuración sintética.

Claude ejecuta `05-impl-a/tools/compare-gate.py` contra esa última ejecución aceptada, con `--must-pass` para cada paso que figure verde en ella. Se exige `VERDICT: acceptable (no new failure)`, ninguna ampliación de diagnósticos fallidos ni pérdida de pruebas, y Prettier de todo el código y `frontend format:check` verdes. Basta esa comparación por inducción: cada entrada se aceptó contra la anterior y A1 contra el hotfix. Si el script añade un paso que falla en la base, Claude vuelve a ejecutar el último commit aceptado con el script nuevo y registra la línea `rerun` antes de comparar candidatos. Hoy la última línea corresponde al rerun de A1 en `ac7c95f` con `frontend: interim typecheck`.

La única excepción prevista para nombres de tests es `--allow-missing-tests 'backend: npm run test:ci'` al aceptar el incremento 3, por los dos renombres explícitos de la tarea 3.4. No se aplica a los incrementos 1, 2, 4 ni posteriores; tampoco permite reducir el número de casos ni omitir sus sustitutos.

A y B entran de uno en uno. Si un incremento de A u otra rama entra antes que una rama B lista, esta incorpora el nuevo `lavado` mediante `git merge lavado`, nunca rebase, resuelve los conflictos y vuelve a pasar el gate sobre el commit resultante. Claude revisa ese commit y Nix da el OK antes de integrarlo. Archivos compartidos con A2: `backend/package.json`, `backend/src/config/env.ts`, `backend/src/controllers/accountController.ts`, `backend/src/services/emailService.ts` y `backend/src/index.ts`, que A2 separa en `app.ts`. Las ediciones de logs se trasladan al símbolo en su nueva ubicación, sin deshacer cambios de A. La evidencia y el registro de aceptación los gestiona Claude; este plan no escribe en la carpeta de evidencia de solo lectura ni hace push.

Los límites del gate actual son explícitos: el lint del backend falla al cargar la configuración de ESLint 9, antes de leer código. Conservar su salida no prueba ausencia de errores de lint. El typecheck habitual del frontend falla en `tsconfig` antes de leer fuentes y el build CRA tampoco acredita sus tipos, según `06-impl-b/pb13/README.md`. Por eso las tareas que tocan TypeScript del frontend ejecutan además este comando del gate vigente:

```bash
(cd frontend
node -e 'const c=require("./tsconfig.json");const o=c.compilerOptions;o.moduleResolution="node";delete o.allowImportingTsExtensions;require("fs").writeFileSync("tsconfig.interim.json",JSON.stringify(c,null,2))'
npx tsc --noEmit --pretty false -p tsconfig.interim.json
B_TYPES_RC=$?
rm -f tsconfig.interim.json
exit "$B_TYPES_RC"
)
```

Esperado en la base `ac7c95f`: código 2 y 523 diagnósticos. Cada cambio frontend de B debe añadir cero diagnósticos a la lista normalizada de la última ejecución aceptada, no solo conservar el total; Claude lo hace cumplir en `frontend: interim typecheck`. La configuración temporal se elimina y no se confirma. Al arreglar A la cadena de herramientas, se usa su typecheck real y desaparece este paso provisional. Las pruebas nuevas de frontend importan los globals de Jest de `@jest/globals`, disponible en el lockfile de CRA; no añaden errores por globals ausentes. Con `babel-plugin-jest-hoist` 27.5.1, ese `jest` importado no se puede referenciar dentro de una fábrica de `jest.mock`. En 1.2, 2.2 y 3.2 los dobles se crean fuera con nombres `mock*`, y las fábricas solo los consultan al invocar sus funciones, después de inicializarlos. El prefijo permite la referencia, pero no evita por sí solo el acceso antes de inicialización. Las otras pruebas que importan `jest` (`accountLogPrivacy`, `printDocument` y `exportHelpers`) solo lo usan fuera de fábricas; `resetToken` no importa `jest`. Ningún rojo esperado puede ser `Invalid variable access: jest` ni un error de inicialización del doble.

Al existir el gate completo de A, desde su incremento 9, se exige todo verde. Las pruebas de los incrementos 1 a 4 comprueban controladores, routers reales y DOM con dobles; las carreras SQL se incorporan a `testDb` al llegar A2 y CSP/sandbox se comprueban en `e2e/` al llegar A4. No presentar mocks como PostgreSQL real ni JSDOM como aislamiento de navegador.

Regresiones que se ejecutan completas en cada gate: creación de nota con objeto completo; booleanos y estado al crear recordatorios; edición de recordatorios pasados; ruta `/search` antes de `/:id`; rollback y liberación al añadir miembros; errores de API sin `[object Object]`; guardado de cuenta que actualiza la identidad; logout por cookie sin acceso y con CSRF; logout inmediato con plazo de tres segundos y limpieza incondicional; épocas de `tokenStore`, `SessionClosedError`, ausencia de reintento o aviso espurio y espera del login a todos los logouts registrados durante la espera. Mantener también contacto con `X-Requested-With`, vaciado de papelera mediante `DELETE /api/notes/trash/empty`, guardado de cuenta sin campos extra, salida de ajustes después de esperar logout y ausencia de bucle al leer ajustes. Mantener `auth.routes`, `auth.controller`, `groupMember.controller`, `notes.controller`, `reminder.routes`, `validation`, `api`, `tokenStore`, `AuthContext.logoutRaces`, `settingsAccountSync`, `apiError` y `errorMessages`; no borrar casos para conservar el recuento.

## Incremento 1. Cerrar las fronteras actuales

### Task 1.1: Proyección compartida y campos de escritura

**Files:** crear `backend/src/utils/sharedNoteProjection.ts` y `backend/src/__tests__/sharedNotePrivacy.test.ts`; modificar `backend/src/controllers/note/NoteSharingController.ts` y `backend/src/__tests__/noteSharing.controller.test.ts`.

**Interfaces:**

- Consumes: `notes`, `shared_notes`, `users`, `buildPartialUpdate` y usuario autenticado del hotfix.
- Produces: una proyección cerrada para lista y respuesta tras editar, sin imágenes cuando el permiso no sea verdadero; rechazo de campos ajenos a título y contenido. Los bloqueos de revocación y papelera se completan en el incremento 6.

- [ ] **Step 1: Escribir la prueba que falla.** Crear `sharedNotePrivacy.test.ts`:

```ts
import { Request, Response } from 'express';
import { NoteSharingController } from '../controllers/note/NoteSharingController';
import { pool } from '../database';
jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
const query = pool.query as jest.Mock;
const controller = new NoteSharingController();
const row = {
  id: 'n', title: 'Título', content: 'Texto', color: '#ffffff',
  images: ['/uploads/note-images/privada.png'], user_id: 'secreto',
  deleted_at: 'privado', shared_by: 'Autor', created_at: 'fecha',
  can_edit: true, include_images: false,
};
const response = () => ({ json: jest.fn(), status: jest.fn().mockReturnThis() });
beforeEach(() => query.mockReset());
it.each([false, null, true])('proyecta lista y edición, include_images=%s', async include => {
  const data = { ...row, include_images: include };
  query.mockResolvedValue({ rows: [data] });
  const list = response();
  const edit = response();
  const next = jest.fn();
  const req = { user: { id: 'lector' }, params: { id: 'n' }, body: { title: 'Título' } };
  await controller.getSharedNotes(req as unknown as Request, list as unknown as Response, next);
  await controller.updateSharedNote(req as unknown as Request, edit as unknown as Response, next);
  expect(next).not.toHaveBeenCalled();
  const expected = {
    id: 'n', title: 'Título', content: 'Texto', color: '#ffffff',
    images: include === true ? row.images : [], shared_by: 'Autor',
    can_edit: true, include_images: include === true, created_at: 'fecha',
  };
  expect(list.json).toHaveBeenCalledWith({ sharedNotes: [expected] });
  expect(edit.json).toHaveBeenCalledWith({ success: true, note: expected });
});
it.each(['images', 'user_id', 'is_deleted', 'color'])('rechaza %s antes de SQL', async field => {
  const res = response();
  const next = jest.fn();
  await controller.updateSharedNote({
    user: { id: 'lector' }, params: { id: 'n' }, body: { title: 'x', [field]: 'x' },
  } as unknown as Request, res as unknown as Response, next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  expect(query).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Ejecutar en rojo.**

```bash
(cd backend && npm test -- --runInBand src/__tests__/sharedNotePrivacy.test.ts)
```

Esperado: código 1; aparecen `user_id`, `deleted_at` o imágenes privadas en la respuesta y se aceptan campos prohibidos. No vale como rojo un error de instalación.

- [ ] **Step 3: Implementar.** Crear `sharedNoteProjection.ts`:

```ts
export const sharedNoteColumns = `
  n.id, n.title, n.content, n.color,
  CASE WHEN sn.include_images IS TRUE THEN n.images ELSE ARRAY[]::text[] END AS images,
  u.username AS shared_by, sn.can_edit, sn.include_images, sn.created_at
`;
export function projectSharedNote(row: Record<string, unknown>) {
  return {
    id: row.id, title: row.title, content: row.content, color: row.color,
    images: row.include_images === true && Array.isArray(row.images) ? row.images : [],
    shared_by: row.shared_by, can_edit: row.can_edit === true,
    include_images: row.include_images === true, created_at: row.created_at,
  };
}
```

Importar ambos símbolos en `NoteSharingController.ts`. En `getSharedNotes`, sustituir el SQL y el envío por:

```ts
const result = await pool.query(`
  SELECT ${sharedNoteColumns}
  FROM notes n JOIN shared_notes sn ON sn.note_id = n.id
  JOIN users u ON u.id = sn.owner_id
  WHERE sn.shared_with_id = $1 AND n.is_deleted IS FALSE
    AND sn.owner_id = n.user_id
  ORDER BY n.updated_at DESC
`, [userId]);
res.json({ sharedNotes: result.rows.map(projectSharedNote) });
```

Sustituir el método `updateSharedNote` completo:

```ts
async updateSharedNote(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (Object.keys(req.body).some(key => !['title', 'content'].includes(key))) {
      throw new BadRequestError('Solo puedes editar título y contenido');
    }
    const { title, content } = req.body;
    const { setClause, values, nextIndex } = buildPartialUpdate({ title, content });
    if (!setClause) throw new BadRequestError('No hay campos para actualizar');
    const permission = await pool.query(`
      SELECT sn.can_edit FROM shared_notes sn JOIN notes n ON n.id = sn.note_id
      WHERE sn.note_id = $1 AND sn.shared_with_id = $2 AND sn.can_edit IS TRUE
        AND n.is_deleted IS FALSE AND sn.owner_id = n.user_id
    `, [req.params.id, req.user!.id]);
    if (!permission.rows.length) throw new ForbiddenError('No tienes permiso para editar esta nota');
    const result = await pool.query(`
      WITH edited AS (
        UPDATE notes n SET ${setClause}, updated_at = CURRENT_TIMESTAMP
        WHERE n.id = $${nextIndex} AND n.is_deleted IS FALSE
          AND EXISTS (SELECT 1 FROM shared_notes sn WHERE sn.note_id = n.id
            AND sn.owner_id = n.user_id AND sn.shared_with_id = $${nextIndex + 1}
            AND sn.can_edit IS TRUE)
        RETURNING n.id, n.title, n.content, n.color, n.images, n.user_id
      )
      SELECT ${sharedNoteColumns}
      FROM edited n JOIN shared_notes sn ON sn.note_id = n.id
      JOIN users u ON u.id = sn.owner_id
      WHERE sn.shared_with_id = $${nextIndex + 1} AND sn.owner_id = n.user_id
    `, [...values, req.params.id, req.user!.id]);
    if (!result.rows.length) throw new NotFoundError('Nota no encontrada');
    res.json({ success: true, note: projectSharedNote(result.rows[0]) });
  } catch (error) {
    next(error);
  }
}
```

La comprobación SQL se repite en el UPDATE; la serialización común con revocaciones se entrega en el incremento 6. En el caso existente «devuelve la lista de notas compartidas con el usuario», sustituir el fixture por:

```ts
const sharedNotes = [
  { id: 'n1', title: 'Nota 1', shared_by: 'alice', can_edit: false, content: '', color: null, images: [], include_images: false, created_at: 'fecha' },
  { id: 'n2', title: 'Nota 2', shared_by: 'bob', can_edit: true, content: '', color: null, images: [], include_images: false, created_at: 'fecha' },
];
```

El contrato de proyección devuelve esas claves y conserva la aserción exacta. No cambiar las aserciones de denegación ni eliminar la prueba de UPDATE sin filas. En el caso existente «llama a next(400) cuando no hay campos que actualizar», eliminar exactamente esta preparación y conservar la llamada al controlador y la aserción 400:

```ts
(mockPool.query as jest.Mock).mockResolvedValueOnce({ rows: [{ 1: 1 }], rowCount: 1 });
```

Ese cuerpo vacío se rechaza antes de SQL. `clearMocks` no vacía la cola de respuestas `Once`; no debe quedar una respuesta que consuma el caso siguiente. No se altera la configuración global de Jest ni se elude el defecto ejecutando únicamente el test nuevo.

- [ ] **Step 4: Ejecutar en verde y formatear.**

```bash
frontend/node_modules/.bin/prettier --write backend/src/utils/sharedNoteProjection.ts backend/src/controllers/note/NoteSharingController.ts backend/src/__tests__/sharedNotePrivacy.test.ts backend/src/__tests__/noteSharing.controller.test.ts
(cd backend && npm test -- --runInBand src/__tests__/sharedNotePrivacy.test.ts src/__tests__/noteSharing.controller.test.ts)
```

Esperado: código 0, siete pruebas nuevas y toda la suite `noteSharing.controller.test.ts` pasa en la misma ejecución, incluidos UPDATE sin filas, búsquedas y permisos posteriores al caso vacío.

- [ ] **Step 5: Commit.**

```bash
git add backend/src/utils/sharedNoteProjection.ts backend/src/controllers/note/NoteSharingController.ts backend/src/__tests__/sharedNotePrivacy.test.ts backend/src/__tests__/noteSharing.controller.test.ts
git commit -m "fix(privacidad): limita las respuestas y escrituras compartidas"
```

Esperado: un commit con esos cuatro archivos.

### Task 1.2: Pertenencia vigente en routers reales y retirada de subidas sin contexto

**Files:** crear `backend/src/middleware/groupAccess.ts`, `backend/src/__tests__/groupAccess.test.ts`, `frontend/src/hooks/__tests__/useUserGroups.uploads.test.ts`; modificar `backend/src/routes/userGroupsRoutes.ts`, `backend/src/routes/noteGroupRoutes.ts`, `frontend/src/hooks/useUserGroups.ts`.

**Interfaces:**

- Consumes: autenticación previa, `group_members`, routers reales y parámetros del grupo.
- Produces: guardia antes de lecturas, mutaciones y multipart; un autor expulsado no la elude. Se elimina el alias de subida `/api/groups/notes/upload-image` y los dos handlers sin consumidores del hook que llaman a `/user-groups/notes/upload-image`. La página `Groups.tsx` conserva sus handlers con id de grupo.

- [ ] **Step 1: Pruebas sobre routers reales.** Crear `groupAccess.test.ts`, sin simular controladores ni `urlHelpers`:

```ts
import express from 'express';
import request from 'supertest';
import userGroups from '../routes/userGroupsRoutes';
import personalGroups from '../routes/noteGroupRoutes';
import { pool } from '../database';
import { upload, deleteImage } from '../middleware/upload';
import { errorHandler } from '../middleware/errorHandler';
jest.mock('../database', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../middleware/auth', () => ({ authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
  req.user = { id: '550e8400-e29b-41d4-a716-446655440002', email: 'a@example.test' }; next();
} }));
jest.mock('../middleware/upload', () => {
  const parser = jest.fn((req, _res, next) => {
    req.file = { filename: 'prueba.png', path: '/archivo-sintetico' }; next();
  });
  return { upload: { single: () => parser }, handleMulterError: (_req: unknown, _res: unknown, next: () => void) => next(), deleteImage: jest.fn().mockResolvedValue(undefined) };
});
const group = '550e8400-e29b-41d4-a716-446655440001';
const actor = '550e8400-e29b-41d4-a716-446655440002';
const noteId = '550e8400-e29b-41d4-a716-446655440003';
const image = 'http://localhost:5000/uploads/group-note-images/prueba.png';
const note = { id: noteId, user_id: actor, group_id: group, title: 'Nota', images: [image], is_pinned: true };
const parser = upload.single('image') as jest.Mock;
const query = pool.query as jest.Mock;
let member = false;
const app = express();
app.use(express.json());
app.use('/api/user-groups', userGroups);
app.use('/api/groups', personalGroups);
app.use(errorHandler);
beforeEach(() => {
  member = false;
  parser.mockClear();
  (deleteImage as jest.Mock).mockClear();
  query.mockReset().mockImplementation(async (sql: string) => {
    if (sql.includes('JOIN group_members')) return { rows: member ? [note] : [], rowCount: member ? 1 : 0 };
    if (sql.includes('FROM group_members')) return { rows: member ? [{ role: 'member', is_member: true }] : [], rowCount: member ? 1 : 0 };
    if (sql.includes('SELECT username')) return { rows: [{ username: 'Autor' }] };
    return { rows: [note], rowCount: 1 };
  });
});
it.each(['put', 'delete', 'patch'] as const)('autor expulsado recibe 403 en %s', async method => {
  const suffix = method === 'patch' ? '/pin' : '';
  const response = await request(app)[method](`/api/user-groups/${group}/notes/${noteId}${suffix}`).send(method === 'put' ? { title: 'Editada' } : {});
  expect(response.status).toBe(403);
  expect(query.mock.calls.some(([sql]) => /UPDATE|DELETE/.test(sql))).toBe(false);
  expect(deleteImage).not.toHaveBeenCalled();
});
it('autor expulsado no alcanza multipart', async () => {
  expect((await request(app).post(`/api/user-groups/${group}/notes/upload-image`).send({})).status).toBe(403);
  expect(parser).not.toHaveBeenCalled();
});
it.each(['put', 'delete', 'patch'] as const)('miembro actual llega al controlador %s', async method => {
  member = true;
  const suffix = method === 'patch' ? '/pin' : '';
  expect((await request(app)[method](`/api/user-groups/${group}/notes/${noteId}${suffix}`).send(method === 'put' ? { title: 'Editada' } : {})).status).toBe(200);
  expect(query.mock.calls.some(([sql]) => /UPDATE|DELETE/.test(sql))).toBe(true);
});
it('miembro actual sube por la ruta con grupo', async () => {
  member = true;
  const response = await request(app).post(`/api/user-groups/${group}/notes/upload-image`).send({});
  expect(response.status).toBe(200);
  expect(response.body.data.imageUrl).toContain('/uploads/group-note-images/');
  expect(parser).toHaveBeenCalledTimes(1);
});
it('alias de borrado deniega al expulsado y llega al controlador para miembro', async () => {
  const path = `/api/groups/notes/${noteId}/images/0`;
  expect((await request(app).delete(path)).status).toBe(403);
  expect(deleteImage).not.toHaveBeenCalled();
  member = true;
  expect((await request(app).delete(path)).status).toBe(200);
  expect(deleteImage).toHaveBeenCalledWith(image);
});
it.each(['/api/groups/notes/upload-image', '/api/user-groups/notes/upload-image'])('no existe subida sin contexto %s', async path => {
  member = true;
  expect((await request(app).post(path).send({})).status).toBe(404);
  expect(parser).not.toHaveBeenCalled();
});
```

La prueba de expulsión falla si se quita `router.use` aunque el autor siga en `group_notes`: los controladores antiguos permiten la escritura. La prueba del alias de borrado exige 403 antes del controlador; sin su guardia, el JOIN interno responde 404 y la prueba falla. Restaurar el alias de subida ejecutaría el parser y devolvería 200, también detectado. Los casos permitidos impiden convertir todo en una denegación permanente.

Crear `useUserGroups.uploads.test.ts`:

```ts
import { expect, it, jest } from '@jest/globals';
import { renderHook, waitFor } from '@testing-library/react';
import { useUserGroups } from '../useUserGroups';
const mockGet = jest.fn(async () => ({ data: { groups: [] } }));
jest.mock('../../services/api', () => ({ __esModule: true, default: { get: () => mockGet() } }));
it('no exporta handlers de subida sin grupo que la página no consume', async () => {
  const { result } = renderHook(() => useUserGroups());
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current).not.toHaveProperty('handleGroupImageUpload');
  expect(result.current).not.toHaveProperty('handleNoteImageUpload');
});
```

- [ ] **Step 2: Rojo.**

```bash
(cd backend && npm test -- --runInBand src/__tests__/groupAccess.test.ts)
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/hooks/__tests__/useUserGroups.uploads.test.ts)
```

Esperado: ambos comandos salen con 1. En backend hay respuestas 200 donde se exige 403 y un alias de subida aún activo. En frontend se ejecuta el único caso y falla porque el hook todavía exporta los handlers, después de resolver `mockGet` y salir de `loading`. Se importan routers existentes, así que el rojo no depende de un módulo nuevo ausente. Tras el paso 3, ese caso frontend pasa (1/1); la fábrica se transforma y ejecuta sin acceder al `jest` importado.

- [ ] **Step 3: Crear `groupAccess.ts`.**

```ts
import { RequestHandler } from 'express';
import { pool } from '../database';
import { ForbiddenError } from '../errors/AppError';
export const requireGroupMember: RequestHandler = async (req, _res, next) => {
  try {
    const result = await pool.query('SELECT role FROM group_members WHERE group_id = $1 AND user_id = $2', [req.params.id, req.user!.id]);
    if (!result.rows.length) throw new ForbiddenError('No tienes acceso a este grupo');
    next();
  } catch (error) { next(error); }
};
export const requireImageGroupMember: RequestHandler = async (req, _res, next) => {
  try {
    const result = await pool.query(`SELECT gm.role FROM group_notes gn
      JOIN group_members gm ON gm.group_id = gn.group_id
      WHERE gn.id = $1 AND gm.user_id = $2`, [req.params.noteId, req.user!.id]);
    if (!result.rows.length) throw new ForbiddenError('No tienes acceso a este grupo');
    next();
  } catch (error) { next(error); }
};
```

En `userGroupsRoutes.ts`, importar `requireGroupMember`; insertar antes de `// Rutas para notas de grupo`:

```ts
router.use('/:id/notes', requireGroupMember);
```

En `noteGroupRoutes.ts`, quitar el import de `upload, handleMulterError`, borrar completo el `router.post('/notes/upload-image', ...)` e importar `requireImageGroupMember`. La ruta de borrado queda:

```ts
router.delete('/notes/:noteId/images/:imageIndex', requireImageGroupMember, userGroupController.deleteGroupNoteImage);
```

La búsqueda siguiente documenta los consumidores antes de eliminar los handlers del hook:

```bash
rg -n 'handleGroupImageUpload|handleNoteImageUpload|useUserGroups\(' frontend/src
```

Esperado: `Groups.tsx` consume el hook, pero declara sus propios handlers en las líneas 138 y 170 y no extrae estos dos del resultado. Las únicas exportaciones del hook están en sus líneas 790 y 791. En `useUserGroups.ts`, eliminar las declaraciones completas `const handleGroupImageUpload = ...` y `const handleNoteImageUpload = ...` (660 a 722 de la base) y estas dos entradas del objeto `return`:

```ts
handleGroupImageUpload,
handleNoteImageUpload,
```

Este comando acotado realiza esas eliminaciones, sin modificar los handlers de la página ni otras subidas:

```bash
node <<'NODE'
const fs = require('fs');
const file = 'frontend/src/hooks/useUserGroups.ts';
let code = fs.readFileSync(file, 'utf8');
const start = code.indexOf('  const handleGroupImageUpload =');
const end = code.indexOf('  const handleDeleteNoteImage =', start);
if (start < 0 || end < 0 || !code.slice(start, end).includes('const handleNoteImageUpload =')) throw new Error('Handlers no encontrados');
code = code.slice(0, start) + code.slice(end);
for (const name of ['handleGroupImageUpload', 'handleNoteImageUpload']) code = code.replace(`    ${name},\n`, '');
fs.writeFileSync(file, code);
NODE
```

Esperado: código 0; el diff solo retira los dos handlers no consumidos y sus dos exportaciones. La pertenencia precede al parser. El protocolo concurrente de expulsión/escritura se completa en el incremento 13 con `testDb`.

- [ ] **Step 4: Verde.**

```bash
frontend/node_modules/.bin/prettier --write backend/src/middleware/groupAccess.ts backend/src/__tests__/groupAccess.test.ts backend/src/routes/userGroupsRoutes.ts backend/src/routes/noteGroupRoutes.ts frontend/src/hooks/useUserGroups.ts frontend/src/hooks/__tests__/useUserGroups.uploads.test.ts
(cd backend && npm test -- --runInBand src/__tests__/groupAccess.test.ts src/__tests__/groupNote.controller.test.ts)
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/hooks/__tests__/useUserGroups.uploads.test.ts)
```

Esperado: pruebas verdes, once casos de router y el caso del hook; no se pierde ninguna regresión anterior. Ejecutar también el typecheck provisional indicado a continuación, sin diagnósticos nuevos.

```bash
(cd frontend
node -e 'const c=require("./tsconfig.json");const o=c.compilerOptions;o.moduleResolution="node";delete o.allowImportingTsExtensions;require("fs").writeFileSync("tsconfig.interim.json",JSON.stringify(c,null,2))'
npx tsc --noEmit --pretty false -p tsconfig.interim.json
B_TYPES_RC=$?
rm -f tsconfig.interim.json
exit "$B_TYPES_RC"
)
```

Esperado para el typecheck provisional: código 2 mientras subsista la deuda de la última base aceptada (523 diagnósticos en `ac7c95f`), cero diagnósticos nuevos en su lista normalizada y eliminación del archivo temporal. Si A ya sustituyó este paso por el typecheck definitivo, ejecutar `(cd frontend && npm run typecheck)`, con código 0. No usar el fallo de configuración del typecheck antiguo como evidencia de tipos.

- [ ] **Step 5: Commit.**

```bash
git add backend/src/middleware/groupAccess.ts backend/src/__tests__/groupAccess.test.ts backend/src/routes/userGroupsRoutes.ts backend/src/routes/noteGroupRoutes.ts frontend/src/hooks/useUserGroups.ts frontend/src/hooks/__tests__/useUserGroups.uploads.test.ts
git commit -m "fix(grupos): exige membresía actual y retira subidas sin contexto"
```

Esperado: un commit con esos seis archivos.

### Task 1.3: Impedir salida del propietario y baja destructiva

**Files:** crear `backend/src/middleware/ownerExit.ts`, `backend/src/services/accountDeletion.ts`, `backend/src/__tests__/ownerExit.test.ts`, `backend/src/__tests__/accountDeletion.test.ts`; modificar `backend/src/routes/userGroupsRoutes.ts`, `backend/src/controllers/accountController.ts`, `backend/src/__tests__/account.controller.test.ts`.

**Interfaces:**

- Consumes: `user_groups.owner_id`, autoría actual de `group_notes`, `withTransaction`, contraseña actual y FKs heredadas.
- Produces: bloqueo de ambos caminos de salida del propietario; baja con 409 para propietario o autor de contenido colaborativo, sin borrar archivos ni filas parcialmente. El incremento 13 retira exclusivamente este bloqueo temporal al cambiar FKs y activar la cola.

- [ ] **Step 1: Crear las pruebas.** `ownerExit.test.ts`:

```ts
import express from 'express';
import request from 'supertest';
import userGroups from '../routes/userGroupsRoutes';
import { pool } from '../database';
import { errorHandler } from '../middleware/errorHandler';
jest.mock('../database', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../middleware/auth', () => ({ authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
  req.user = { id: req.headers['x-test-user'] as string, email: 'u@example.test' }; next();
} }));
jest.mock('../middleware/upload', () => ({ upload: { single: () => (_req: unknown, _res: unknown, next: () => void) => next() }, handleMulterError: (_req: unknown, _res: unknown, next: () => void) => next(), deleteImage: jest.fn() }));
const owner = '550e8400-e29b-41d4-a716-446655440001';
const member = '550e8400-e29b-41d4-a716-446655440002';
const group = '550e8400-e29b-41d4-a716-446655440003';
const query = pool.query as jest.Mock;
const app = express();
app.use(express.json(), userGroups, errorHandler);
beforeEach(() => query.mockReset().mockImplementation(async (sql: string, values: string[]) => {
  if (sql.includes('FROM user_groups')) return { rows: [{ owner_id: owner }] };
  if (sql.includes('SELECT role')) return { rows: [{ role: values[1] === owner ? 'owner' : 'member' }] };
  return { rows: [{ user_id: values[1] }], rowCount: 1 };
}));
it.each(['delete', 'post'] as const)('propietario no sale por %s', async method => {
  const path = method === 'delete' ? `/${group}/members/${owner}` : `/${group}/leave`;
  expect((await request(app)[method](path).set('x-test-user', owner).send({})).status).toBe(403);
  expect(query.mock.calls.some(([sql]) => sql.includes('DELETE'))).toBe(false);
});
it.each(['delete', 'post'] as const)('miembro sale por %s', async method => {
  const path = method === 'delete' ? `/${group}/members/${member}` : `/${group}/leave`;
  expect((await request(app)[method](path).set('x-test-user', member).send({})).status).toBe(200);
  expect(query.mock.calls.some(([sql]) => sql.includes('DELETE'))).toBe(true);
});
```

Estos casos montan `userGroupsRoutes` real. Sin `preventOwnerExit`, el propietario se borra por DELETE y el controlador de POST devuelve 400, no el 403 exigido: ambos cambios se detectan. Los dos casos de miembro deben seguir llegando al DELETE SQL.

`accountDeletion.test.ts`:

```ts
import { pool } from '../database';
import bcrypt from 'bcrypt';
import { deleteAccountSafely } from '../services/accountDeletion';
jest.mock('../database', () => ({ pool: { connect: jest.fn() } }));
jest.mock('bcrypt', () => ({ compare: jest.fn() }));
const client = { query: jest.fn(), release: jest.fn() };
beforeEach(() => {
  client.query.mockReset();
  client.release.mockClear();
  (pool.connect as jest.Mock).mockResolvedValue(client);
  (bcrypt.compare as jest.Mock).mockResolvedValue(true);
});
function arrange(blocked: boolean) {
  client.query.mockImplementation(async (sql: string) => {
    if (sql.includes('FOR UPDATE')) return { rows: [{ password: 'hash', profile_image: '/uploads/profile-images/a.png' }] };
    if (sql.includes('AS blocked')) return { rows: [{ blocked }] };
    return { rows: [], rowCount: 1 };
  });
}
it('no borra al autor o propietario y revierte', async () => {
  arrange(true);
  await expect(deleteAccountSafely('u', 'Pass1234')).rejects.toMatchObject({ statusCode: 409, code: 'COLLABORATION_DELETE_BLOCKED' });
  expect(client.query.mock.calls.some(([sql]) => sql.startsWith('DELETE'))).toBe(false);
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(client.release).toHaveBeenCalledTimes(1);
});
it('borra cuenta personal después de reautenticar y comprobar dependencias', async () => {
  arrange(false);
  await expect(deleteAccountSafely('u', 'Pass1234')).resolves.toBe('/uploads/profile-images/a.png');
  expect(client.query).toHaveBeenCalledWith('DELETE FROM users WHERE id = $1', ['u']);
  expect(client.query).toHaveBeenCalledWith('COMMIT');
});
it('contraseña incorrecta no alcanza el DELETE', async () => {
  arrange(false);
  (bcrypt.compare as jest.Mock).mockResolvedValue(false);
  await expect(deleteAccountSafely('u', 'mala')).rejects.toMatchObject({ statusCode: 401 });
  expect(client.query.mock.calls.some(([sql]) => sql.startsWith('DELETE'))).toBe(false);
});
it('fallo SQL revierte y libera', async () => {
  arrange(false);
  client.query.mockImplementation(async (sql: string) => {
    if (sql.includes('FOR UPDATE')) throw new Error('fallo sintético');
    return { rows: [] };
  });
  await expect(deleteAccountSafely('u', 'Pass1234')).rejects.toThrow('fallo sintético');
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(client.release).toHaveBeenCalledTimes(1);
});
```

Añadir dentro del `describe('accountController.deleteAccount', ...)` existente este caso, conservando el mock actual de `pathHelpers`. Importar `path` y `safeDeleteFile` en ese archivo:

```ts
import path from 'path';
import { safeDeleteFile } from '../utils/pathHelpers';
```

```ts
it('borra el perfil en la misma raíz que Multer y el estático', async () => {
  const bcrypt = require('bcrypt');
  (bcrypt.compare as jest.Mock).mockReset().mockResolvedValue(true);
  (mockPool.query as jest.Mock).mockReset()
    .mockResolvedValueOnce({ rows: [{ id: 'u-1', password: 'hash', profile_image: '/uploads/profile-images/perfil.png' }] })
    .mockResolvedValueOnce({ rows: [], rowCount: 1 });
  const next = mockNext();
  await accountController.deleteAccount(authReq({ password: 'CorrectPass1' }) as Request, mockRes() as Response, next);
  expect(next).not.toHaveBeenCalled();
  expect(safeDeleteFile).toHaveBeenCalledWith('/uploads/profile-images/perfil.png', path.join(__dirname, '..', 'uploads'));
});
```

La raíz esperada es `src/uploads`, porque tanto `__tests__` como `controllers` están bajo `src`. El mock actual de `extractSafeRelativePath` devuelve su argumento, por eso se comprueba ese primer parámetro. El test detecta el cambio a `backend/uploads` aunque `safeDeleteFile` esté simulado. Como esta es una regresión que ya pasa en la base, comprobar además el control negativo: sustituir temporalmente solo la raíz de `deleteAccount` por `path.join(__dirname, '..', '..', 'uploads')`, ejecutar el test dirigido y volver al código anterior antes de implementar:

```bash
(cd backend && npm test -- --runInBand src/__tests__/account.controller.test.ts -t 'borra el perfil en la misma raíz')
```

Esperado con la mutación temporal: código 1 por el segundo argumento; esperado al restaurar la raíz: código 0. No se conserva la mutación en ningún commit.

- [ ] **Step 2: Rojo.**

```bash
(cd backend && npm test -- --runInBand src/__tests__/ownerExit.test.ts src/__tests__/accountDeletion.test.ts)
```

Esperado: `accountDeletion` aún no existe y los dos casos de propietario en routers reales incumplen el 403; los casos permitidos no se sustituyen por denegaciones universales.

- [ ] **Step 3: Implementar.** Crear `ownerExit.ts`:

```ts
import { RequestHandler } from 'express';
import { pool } from '../database';
import { ForbiddenError, NotFoundError } from '../errors/AppError';
export const preventOwnerExit: RequestHandler = async (req, _res, next) => {
  try {
    const group = await pool.query('SELECT owner_id FROM user_groups WHERE id = $1', [req.params.id]);
    if (!group.rows.length) throw new NotFoundError('Grupo no encontrado');
    if ((req.params.userId ?? req.user!.id) === group.rows[0].owner_id) {
      throw new ForbiddenError('Transfiere la propiedad o elimina el grupo antes de salir');
    }
    next();
  } catch (error) { next(error); }
};
```

Importar la guardia en `userGroupsRoutes.ts`; insertarla como argumento inmediatamente después del path en `router.delete('/:id/members/:userId', ...)` y `router.post('/:id/leave', ...)`:

```ts
router.delete('/:id/members/:userId', preventOwnerExit,
  asyncHandler(userGroupController.removeGroupMember.bind(userGroupController)));
router.post('/:id/leave', preventOwnerExit,
  asyncHandler(userGroupController.leaveGroup.bind(userGroupController)));
```

Crear `accountDeletion.ts`:

```ts
import bcrypt from 'bcrypt';
import { withTransaction } from '../utils/db';
import { BadRequestError, ConflictError, NotFoundError, UnauthorizedError } from '../errors/AppError';
export async function deleteAccountSafely(userId: string, password: unknown): Promise<string | null> {
  if (typeof password !== 'string' || password.length === 0) {
    throw new BadRequestError('La contraseña actual es obligatoria');
  }
  return withTransaction(async client => {
    const result = await client.query('SELECT password, profile_image FROM users WHERE id = $1 FOR UPDATE', [userId]);
    if (!result.rows.length) throw new NotFoundError('Usuario no encontrado');
    if (!(await bcrypt.compare(password, result.rows[0].password))) {
      throw new UnauthorizedError('Contraseña incorrecta');
    }
    const dependencies = await client.query(`
      SELECT EXISTS(SELECT 1 FROM user_groups WHERE owner_id = $1)
        OR EXISTS(SELECT 1 FROM group_notes WHERE user_id = $1) AS blocked
    `, [userId]);
    if (dependencies.rows[0].blocked) {
      throw new ConflictError('La baja está bloqueada mientras la cuenta tenga grupos propios o contribuciones de grupo', 'COLLABORATION_DELETE_BLOCKED');
    }
    await client.query('DELETE FROM users WHERE id = $1', [userId]);
    return result.rows[0].profile_image;
  });
}
```

Hasta que A entregue `UPLOADS_DIR`, `deleteAccount` conserva `path.join(__dirname, '..', 'uploads')`, la raíz actual de Multer (`middleware/upload.ts:24`) y estáticos (`index.ts:100-101`). A migra estas tres referencias juntas; B no adelanta ese traslado.

El bloqueo del usuario precede a la comprobación, y las FKs impiden insertar referencias nuevas a una cuenta borrada. El ensayo concurrente con PostgreSQL real se añade al llegar A2. Eliminar físicamente después del COMMIT evita perder el perfil si se rechaza la baja. Importar `deleteAccountSafely` y sustituir `accountController.deleteAccount`:

```ts
deleteAccount: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const profileImage = await deleteAccountSafely(req.user!.id, req.body.password);
    if (profileImage) {
      const safePath = extractSafeRelativePath(profileImage, '/uploads/');
      if (safePath) await safeDeleteFile(safePath, path.join(__dirname, '..', 'uploads'));
    }
    res.json({ message: 'Cuenta eliminada exitosamente' });
  } catch (error) { next(error); }
},
```

En `account.controller.test.ts`, añadir `connect: jest.fn()` al mock de `pool`. Dentro de su `describe('accountController.deleteAccount', ...)`, insertar este puente para conservar los casos existentes y sus aserciones:

```ts
beforeEach(() => {
  (mockPool.connect as jest.Mock).mockResolvedValue({
    query: jest.fn((sql: string, values?: unknown[]) => {
      if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return Promise.resolve({ rows: [] });
      if (sql.includes('AS blocked')) return Promise.resolve({ rows: [{ blocked: false }] });
      return (mockPool.query as jest.Mock)(sql, values);
    }),
    release: jest.fn(),
  });
});
```

En `account.controller.test.ts`, sustituir el caso existente de contraseña ausente por este bloque completo. Así se retiran tanto la respuesta `Once` de SQL como el rechazo `Once` de bcrypt, que ahora no se consumen. No cambiar `clearMocks` global ni renombrar el caso:

```ts
it('calls next with an error when password is missing from the body', async () => {
  const req = authReq({});
  const res = mockRes();
  const next = mockNext();
  await accountController.deleteAccount(req as Request, res as Response, next);
  expect(next).toHaveBeenCalled();
  const calledError = (next as jest.Mock).mock.calls[0][0];
  expect(calledError).toBeInstanceOf(Error);
  expect(calledError.statusCode).toBe(400);
  expect(res.json).not.toHaveBeenCalled();
});
```

La limpieza duradera de todos los archivos personales se completa en el incremento 12; este paso cierra la destrucción de contribuciones colaborativas.

- [ ] **Step 4: Verde.**

```bash
frontend/node_modules/.bin/prettier --write backend/src/middleware/ownerExit.ts backend/src/services/accountDeletion.ts backend/src/__tests__/ownerExit.test.ts backend/src/__tests__/accountDeletion.test.ts backend/src/routes/userGroupsRoutes.ts backend/src/controllers/accountController.ts backend/src/__tests__/account.controller.test.ts
(cd backend && npm test -- --runInBand src/__tests__/ownerExit.test.ts src/__tests__/accountDeletion.test.ts src/__tests__/account.controller.test.ts src/__tests__/groupMember.controller.test.ts)
```

Esperado: código 0, nueve casos nuevos y regresiones anteriores conservadas, incluida la raíz de borrado y los rollbacks del hotfix.

- [ ] **Step 5: Commit.**

```bash
git add backend/src/middleware/ownerExit.ts backend/src/services/accountDeletion.ts backend/src/__tests__/ownerExit.test.ts backend/src/__tests__/accountDeletion.test.ts backend/src/routes/userGroupsRoutes.ts backend/src/controllers/accountController.ts backend/src/__tests__/account.controller.test.ts
git commit -m "fix(cuentas): bloquea salidas y bajas que destruyen colaboración"
```

Esperado: un commit con esos siete archivos.

### Task 1.4: Asociaciones personales verificadas dentro de la transacción

**Files:** crear `backend/src/utils/ownedNotes.ts`, `backend/src/__tests__/ownedNotes.test.ts`; modificar `backend/src/controllers/note/NoteGroupController.ts`.

**Interfaces:**

- Consumes: ids UUID de notas y `note_groups.id` entero, no UUID; `PoolClient` y `withTransaction` existentes.
- Produces: creación inicial y adición de notas que verifican al propietario dentro de la transacción, sin asociaciones parciales. Las restricciones relacionales históricas llegan con B-M3.

- [ ] **Step 1: Prueba.** `ownedNotes.test.ts`:

```ts
import { PoolClient } from 'pg';
import { Request, Response } from 'express';
import { assertOwnedNotes } from '../utils/ownedNotes';
import { NoteGroupController } from '../controllers/note/NoteGroupController';
import { pool } from '../database';
jest.mock('../database', () => ({ pool: { connect: jest.fn(), query: jest.fn() } }));
it('rechaza mezcla propia y ajena', async () => {
  const query = jest.fn().mockResolvedValue({ rows: [{ id: 'a' }] });
  await expect(assertOwnedNotes({ query } as unknown as PoolClient, 'u', ['a', 'b']))
    .rejects.toMatchObject({ statusCode: 400 });
});
it('rechaza duplicados sin consultar', async () => {
  const query = jest.fn();
  await expect(assertOwnedNotes({ query } as unknown as PoolClient, 'u', ['a', 'a']))
    .rejects.toMatchObject({ statusCode: 400 });
  expect(query).not.toHaveBeenCalled();
});
it('acepta conjunto propio y vacío', async () => {
  const query = jest.fn().mockResolvedValue({ rows: [{ id: 'a' }, { id: 'b' }] });
  const client = { query } as unknown as PoolClient;
  await expect(assertOwnedNotes(client, 'u', ['a', 'b'])).resolves.toBeUndefined();
  await expect(assertOwnedNotes(client, 'u', [])).resolves.toBeUndefined();
  expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0][0]).toContain('FOR UPDATE');
  expect(query.mock.calls[0][1]).toEqual([['a', 'b'], 'u']);
});
it.each(['createGroup', 'addNoteToGroup'] as const)('no inserta asociaciones ajenas en %s', async method => {
  const query = jest.fn(async (sql: string) => {
    if (sql.includes('FROM notes')) return { rows: [] };
    if (sql.includes('MAX(position)')) return { rows: [{ max_position: 0 }] };
    return { rows: [{ id: 1 }] };
  });
  const release = jest.fn();
  (pool.connect as jest.Mock).mockResolvedValue({ query, release });
  (pool.query as jest.Mock).mockImplementation(query);
  const next = jest.fn();
  const req = { user: { id: 'u' }, body: { name: 'Grupo', color: '#ffc600', noteIds: ['ajena'], groupId: 1, noteId: 'ajena' } };
  await new NoteGroupController()[method](req as unknown as Request, { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response, next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  expect(query.mock.calls.some(([sql]) => sql.includes('INSERT INTO note_group'))).toBe(false);
  expect(query).toHaveBeenCalledWith('ROLLBACK');
  expect(release).toHaveBeenCalledTimes(1);
});
```

- [ ] **Step 2: Rojo.**

```bash
(cd backend && npm test -- --runInBand src/__tests__/ownedNotes.test.ts)
```

Esperado: código 1, helper inexistente.

- [ ] **Step 3: Código.** Crear `ownedNotes.ts`:

```ts
import { PoolClient } from 'pg';
import { BadRequestError } from '../errors/AppError';
export async function assertOwnedNotes(client: PoolClient, userId: string, ids: string[]): Promise<void> {
  if (!Array.isArray(ids) || new Set(ids).size !== ids.length) {
    throw new BadRequestError('Los ids de notas deben ser únicos');
  }
  if (!ids.length) return;
  const notes = await client.query(
    'SELECT id FROM notes WHERE id = ANY($1::uuid[]) AND user_id = $2 ORDER BY id FOR UPDATE',
    [ids, userId]
  );
  if (notes.rows.length !== ids.length) throw new BadRequestError('Una o más notas no pertenecen a la cuenta');
}
```

En `NoteGroupController`, importar `assertOwnedNotes` y `withTransaction`. En `createGroup`, inmediatamente después de `BEGIN`, insertar:

```ts
await assertOwnedNotes(client, userId, noteIds ?? []);
```

Sustituir `addNoteToGroup` completo:

```ts
async addNoteToGroup(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { groupId, noteId } = req.body;
    const userId = req.user!.id;
    await withTransaction(async client => {
      await assertOwnedNotes(client, userId, [noteId]);
      const group = await client.query('SELECT id FROM note_groups WHERE id = $1 AND user_id = $2 FOR UPDATE', [groupId, userId]);
      if (!group.rows.length) throw new NotFoundError('Grupo no encontrado');
      const existing = await client.query('SELECT 1 FROM note_group_items WHERE group_id = $1 AND note_id = $2', [groupId, noteId]);
      if (existing.rows.length) throw new BadRequestError('La nota ya está en este grupo');
      await client.query('INSERT INTO note_group_items (group_id, note_id) VALUES ($1, $2)', [groupId, noteId]);
    });
    res.json({ message: 'Nota añadida al grupo exitosamente' });
  } catch (error) { next(error); }
}
```

No cambia la autorización de `removeNoteFromGroup`, que ya exige grupo propio; quitar una asociación no concede lectura de la nota. El orden de bloqueo personal es notas por id, después agrupación personal; no se confunde con grupos colaborativos.

- [ ] **Step 4: Verde.**

```bash
frontend/node_modules/.bin/prettier --write backend/src/utils/ownedNotes.ts backend/src/__tests__/ownedNotes.test.ts backend/src/controllers/note/NoteGroupController.ts
(cd backend && npm test -- --runInBand src/__tests__/ownedNotes.test.ts src/__tests__/withTransaction.test.ts)
```

Esperado: código 0, cinco casos nuevos y rollback/liberación existentes pasan. El gate completo añade todas las regresiones de notas.

- [ ] **Step 5: Commit y aceptación del incremento.**

```bash
git add backend/src/utils/ownedNotes.ts backend/src/__tests__/ownedNotes.test.ts backend/src/controllers/note/NoteGroupController.ts
git commit -m "fix(notas): verifica propiedad al asociar agrupaciones personales"
```

Esperado: un commit con tres archivos. Ejecutar el procedimiento común de `git archive`; después, revisión de Claude y OK de Nix antes de integrar `lavado-b/01-fronteras`. No hacer push.

## Incremento 2. Credenciales fuera de logs, paths y errores

Después de aceptar e integrar el incremento 1:

```bash
git switch -c lavado-b/02-reset-y-logs lavado
```

Esperado: rama nueva desde `lavado`, con el incremento 1 integrado. No cambiar todavía el almacenamiento de tokens ni su semántica de consumo; corresponden a los incrementos 8 y 9.

### Task 2.1: Retirar datos sensibles de cada sumidero identificado

**Files:** modificar exclusivamente los archivos de producción enumerados en el inventario del paso 3, `backend/src/__tests__/emailScheduler.test.ts` y `backend/src/__tests__/config.logger.test.ts`; crear `backend/src/__tests__/logSinks.test.ts`, `backend/src/__tests__/errorPrivacy.test.ts` y `frontend/src/services/__tests__/accountLogPrivacy.test.ts`. `backend/src/config/logger.ts` y `frontend/src/utils/clientLogger.ts` quedan intactos, incluidos sus helpers y categorías.

**Interfaces:**

- Consumes: errores de Axios, SQL, SMTP y filesystem, rutas y valores recibidos del cliente, Winston y clientLogger actuales.
- Produces: las mismas categorías de diagnóstico, sin errores crudos, credenciales, correos, contenido ni rutas privadas. Conserva metadatos operativos concretos: `reminderId`, ids internos de autenticación, estado HTTP y contadores. El middleware devuelve un 500 genérico también en desarrollo y un 404 sin URL.

- [ ] **Step 1: Crear pruebas de privacidad y conservar diagnóstico útil.** Crear `logSinks.test.ts`. Dos casos con nombres fijos, uno para backend y otro para frontend, recorren los sumideros y comprueban su contrato de datos; no reescriben fuentes. Cada caso informa en una sola aserción todos los archivos y llamadas infractores de su árbol. Añadir, borrar o renombrar un archivo no cambia los nombres ni el número de casos en compare-gate. La lista positiva permite solamente expresiones operativas verificadas en su archivo. Cubre también cada fila del inventario y detecta reintroducciones de objetos Axios, SQL o rutas aunque cambie la línea.

```ts
import fs from 'fs';
import path from 'path';
import ts from 'typescript';
const root = path.resolve(__dirname, '../../..');
const safe: Record<string, string[]> = {
  'backend/src/index.ts': ['result.rowCount', 'PORT', 'uploadsDir', "process.env.NODE_ENV || 'development'", 'signal', 'req.method'],
  'backend/src/controllers/auth.controller.ts': ['userResponse.id', 'user.id', 'userId'],
  'backend/src/services/emailSchedulerService.ts': ['reminders[index]?.id'],
  'backend/src/middleware/errorHandler.ts': ['error.statusCode'],
  'frontend/src/components/Notes/SharedNoteCard.tsx': ['apiError.response?.status'],
  'frontend/src/hooks/useTextEditor.ts': ['noteId'],
};
const helpers = new Set(['backend/src/config/logger.ts', 'frontend/src/utils/clientLogger.ts']);
function sources(dir: string): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry => {
    if (entry.name === '__tests__' || entry.name === 'setupTests.ts') return [];
    const file = `${dir}/${entry.name}`;
    return entry.isDirectory() ? sources(file) : /\.tsx?$/.test(file) ? [file] : [];
  });
}
it.each(['backend', 'frontend'])('los sumideros de %s solo reciben categorías y metadatos permitidos', project => {
  const rejected: string[] = [];
  for (const file of sources(`${project}/src`).filter(file => !helpers.has(file)).sort()) {
    const tree = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true);
    const allowed = (node: ts.Node): boolean => {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isNumericLiteral(node)) return true;
      if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) return true;
      if ((safe[file] || []).includes(node.getText(tree))) return true;
      if (ts.isTemplateExpression(node)) return node.templateSpans.every(span => allowed(span.expression));
      if (ts.isObjectLiteralExpression(node)) return node.properties.every(property =>
        ts.isPropertyAssignment(property) && allowed(property.initializer));
      return false;
    };
    function visit(node: ts.Node): void {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
          ['console', 'logger', 'log', 'clientLogger'].includes(node.expression.expression.getText(tree))) {
        if (!node.arguments.length || !node.arguments.every(allowed)) {
          const line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
          rejected.push(`${file}:${line}: ${node.getText(tree)}`);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
  expect(rejected).toEqual([]);
});
```

Si A2 ya separó `index.ts` y `app.ts`, mover las entradas de `safe` a los archivos que ahora contienen esas mismas expresiones, sin permitir nombres nuevos. Los helpers se excluyen deliberadamente del análisis de llamadas porque reciben categorías como parámetros; sus pruebas de comportamiento siguientes impiden perderlas.

Crear `errorPrivacy.test.ts`:

```ts
import request from 'supertest';
import express, { Request, Response } from 'express';
import { errorHandler, notFoundHandler } from '../middleware/errorHandler';
import { validateSafePath, safeDeleteFile, isSafeFilename, extractSafeRelativePath } from '../utils/pathHelpers';
import { logger } from '../config/logger';
import contact from '../routes/contact';
import { emailService } from '../services/emailService';
import fs from 'fs';
jest.mock('../config/logger', () => ({ logger: { error: jest.fn(), warn: jest.fn() } }));
jest.mock('../services/emailService', () => ({ emailService: { sendContactEmail: jest.fn() } }));
jest.mock('../middleware/rateLimiter', () => ({ contactLimiter: (_req: Request, _res: Response, next: () => void) => next() }));
const marker = 'CREDENCIAL_SINTETICA_B';
it('error desconocido y 404 no divulgan URL, stack ni mensaje', () => {
  const req = { method: 'GET', originalUrl: '/password/validate-token/' + marker, ip: marker } as Request;
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
  const next = jest.fn();
  errorHandler(new Error(marker), req, res as unknown as Response, next);
  notFoundHandler(req, res as unknown as Response, next);
  errorHandler(next.mock.calls[0][0], req, res as unknown as Response, jest.fn());
  const output = JSON.stringify([res.json.mock.calls, (logger.error as jest.Mock).mock.calls, (logger.warn as jest.Mock).mock.calls]);
  expect(output).not.toContain(marker);
  expect(res.status.mock.calls).toEqual([[500], [404]]);
  expect(logger.error).toHaveBeenCalledWith('Fallo de petición', { statusCode: 500 });
});
it('un fallo SMTP de contacto tampoco se devuelve al cliente', async () => {
  (emailService.sendContactEmail as jest.Mock).mockRejectedValueOnce(new Error(marker));
  const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const app = express(); app.use(express.json()); app.use('/contact', contact);
    const response = await request(app).post('/contact').send({ name: 'Ana', email: 'a@example.test', message: 'Hola' });
    expect(response.status).toBe(500);
    expect(JSON.stringify([response.body, spy.mock.calls])).not.toContain(marker);
  } finally { spy.mockRestore(); }
});
it('los rechazos de paths y los fallos de unlink conservan categoría sin path ni error', async () => {
  const unlink = jest.spyOn(fs.promises, 'unlink').mockRejectedValueOnce(Object.assign(new Error(marker), { detail: marker }));
  try {
    expect(validateSafePath('../' + marker, '/uploads')).toBeNull();
    expect(isSafeFilename('../' + marker)).toBe(false);
    expect(extractSafeRelativePath('/uploads/../' + marker)).toBeNull();
    expect(await safeDeleteFile(marker + '.png', '/uploads')).toBe(false);
    expect(logger.error).toHaveBeenCalledWith('Error deleting file');
    expect(JSON.stringify([(logger.warn as jest.Mock).mock.calls, (logger.error as jest.Mock).mock.calls])).not.toContain(marker);
  } finally { unlink.mockRestore(); }
});
```

Añadir al caso existente `logs reminderId (not userId) when email send fails` de `emailScheduler.test.ts`, después de sus aserciones actuales, estas dos aserciones. No sustituir las que comprueban `reminderId`:

```ts
expect(loggerError).toHaveBeenCalledWith('Error al enviar correo de recordatorio', { reminderId: 'reminder-id-123' });
expect(loggerError.mock.calls[0][1]).not.toHaveProperty('error');
```

Añadir al describe de `config.logger.test.ts`:

```ts
it('conserva categoría, evento e id operativo en el helper de autenticación', () => {
  jest.resetModules();
  const { logger, log } = require('../config/logger');
  const spy = jest.spyOn(logger, 'info').mockImplementation(() => logger);
  try {
    log.auth('Login exitoso', 'usuario-id');
    expect(spy).toHaveBeenCalledWith('Auth: Login exitoso', { userId: 'usuario-id', type: 'auth' });
  } finally { spy.mockRestore(); }
});
```

Crear `accountLogPrivacy.test.ts`:

```ts
import { expect, it, jest } from '@jest/globals';
import api from '../api';
import { accountService } from '../accountService';
import { clientLogger } from '../../utils/clientLogger';
it('no imprime configuración, respuesta ni contraseña de Axios', async () => {
  const marker = 'CREDENCIAL_SINTETICA_B';
  const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
  const post = jest.spyOn(api, 'put').mockRejectedValue({
    isAxiosError: true, message: marker, config: { data: marker, headers: { Authorization: marker } },
    response: { status: 500, data: { error: 'Error interno' } },
  });
  try {
    await expect(accountService.updateUser({ username: 'test', email: 'test@example.test', currentPassword: marker })).rejects.toThrow();
    expect(JSON.stringify(spy.mock.calls)).not.toContain(marker);
  } finally { post.mockRestore(); spy.mockRestore(); }
});
it('clientLogger conserva la categoría y el mensaje de operación', () => {
  const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    clientLogger.error('Error loading notes');
    expect(spy).toHaveBeenCalledWith('[ERROR] Error loading notes');
  } finally { spy.mockRestore(); }
});
```

- [ ] **Step 2: Rojo.**

```bash
(cd backend && npm test -- --runInBand src/__tests__/logSinks.test.ts src/__tests__/errorPrivacy.test.ts src/__tests__/emailScheduler.test.ts src/__tests__/config.logger.test.ts)
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/services/__tests__/accountLogPrivacy.test.ts)
```

Esperado: ambos comandos salen con 1. Los dos casos fijos de `logSinks` fallan e informan todos los archivos con argumentos sensibles del inventario; tras los reemplazos deben pasar 2/2 sin cambiar sus nombres. Las marcas aparecen en errores/paths/contacto/Axios y el scheduler aún pasa `error`. Las pruebas de categorías ya pasan y deben seguir pasando.

- [ ] **Step 3: Aplicar los reemplazos puntuales del inventario.** Se construyó con búsquedas de llamadas y revisión de sus productores: Axios lleva `config.data`, Authorization y respuesta; errores SQL/SMTP/filesystem pueden llevar valores personales; URLs pueden llevar tokens. Se revisaron las plantillas interpoladas y los helpers, además de las coincidencias directas:

```bash
rg -n '(console|logger|log|clientLogger)\.(error|warn|info|debug|log|http|auth|security|failure|success|request|db)\(' backend/src frontend/src -g '*.ts' -g '*.tsx' -g '!**/__tests__/**' -g '!setupTests.ts'
rg -n '(morganStream|log\.(request|failure)|clientLogger|originalUrl|imageUrl|axiosError)' backend/src frontend/src -g '*.ts' -g '*.tsx' -g '!**/__tests__/**'
```

Esperado: código 0, inventario de llamadas y sus fuentes. Las líneas siguientes son las de `ac7c95f`; identificar la llamada por archivo y categoría si los incrementos anteriores o A desplazan líneas. No hay un codemod global. Cada celda de reemplazo es la llamada completa que sustituye a la llamada indicada, conservando el resto de su sentencia (`if`, `catch` y flujo de control). `E` significa error crudo o derivado que puede incluir datos de la petición, `P` path/URL o entrada del cliente, `D` identidad personal. Cada fila queda cubierta por `logSinks.test.ts`; las pruebas de comportamiento anteriores y todas las suites del paso 4 cubren las consecuencias observables.

| Archivo y línea | Fuga | Reemplazo completo |
| --- | --- | --- |
| `backend/src/controllers/accountController.ts:48` | P | `console.warn('Path inseguro detectado en DB');` |
| `backend/src/controllers/auth.controller.ts:44` | D: email y/o username | `log.auth('Registro exitoso', userResponse.id);` |
| `backend/src/controllers/auth.controller.ts:97` | D: email y/o username | `log.security('Intento de login fallido', { reason: 'password_incorrect' });` |
| `backend/src/controllers/auth.controller.ts:138` | D: email y/o username | `log.auth('Login exitoso', user.id);` |
| `backend/src/controllers/note/NoteCrudController.ts:297` | E | `console.error('Error eliminando archivo temporal:');` |
| `backend/src/controllers/note/NoteCrudController.ts:421` | E | `logger.error('Error al obtener preferencias de ordenación:');` |
| `backend/src/controllers/note/NoteCrudController.ts:476` | E | `console.error('Error creating note:');` |
| `backend/src/controllers/passwordController.ts:53` | E | `logger.error('Error al solicitar restablecimiento de contraseña:');` |
| `backend/src/controllers/passwordController.ts:114` | E | `logger.error('Error al restablecer contraseña:');` |
| `backend/src/controllers/passwordController.ts:135` | E | `logger.error('Error al validar token:');` |
| `backend/src/controllers/usergroup/GroupNoteController.ts:415` | E | `console.error('Error eliminando archivo temporal:');` |
| `backend/src/database.ts:24` | E | `logger.error('Unexpected error on idle PostgreSQL client');` |
| `backend/src/database.ts:29` | E | `logger.error('Error al conectar a la base de datos');` |
| `backend/src/index.ts:35` | E | `logger.error('[STARTUP] Configuración de entorno inválida');` |
| `backend/src/index.ts:124` | P | `logger.warn('[CORS] Request rejected from unlisted origin');` |
| `backend/src/index.ts:153` | E | `logger.error('Error de permisos en el sistema de archivos');` |
| `backend/src/index.ts:182` | P | `logger.debug('Petición recibida', { method: req.method });` |
| `backend/src/index.ts:205` | E | `logger.error('Error al limpiar tokens');` |
| `backend/src/index.ts:235` | E | `logger.error('Error al cerrar el pool de PostgreSQL');` |
| `backend/src/middleware/auth.ts:79` | E | `console.error('Error en autenticación:');` |
| `backend/src/middleware/errorHandler.ts:94` | E/P: mensaje, stack, URL, IP y contexto | `logger.error('Fallo de petición', { statusCode: error.statusCode });` |
| `backend/src/middleware/errorHandler.ts:96` | E/P: mensaje, stack, URL, IP y contexto | `logger.warn('Petición rechazada', { statusCode: error.statusCode });` |
| `backend/src/middleware/upload.ts:120` | P | `logger.warn('No se pudo eliminar imagen (ruta insegura o archivo no encontrado)');` |
| `backend/src/middleware/upload.ts:125` | E | `logger.error('Error inesperado al eliminar imagen');` |
| `backend/src/middleware/validate.ts:39` | E | `console.error('Error en validación:');` |
| `backend/src/models/reminder.ts:60` | E | `console.error('Error in find:');` |
| `backend/src/models/reminder.ts:109` | E | `console.error('Error in create:');` |
| `backend/src/models/reminder.ts:169` | E | `console.error('Error en findOneAndUpdate:');` |
| `backend/src/models/reminder.ts:194` | E | `console.error('Error in findOneAndDelete:');` |
| `backend/src/models/reminder.ts:248` | E | `console.error('Error en findWithStatus:');` |
| `backend/src/models/reminder.ts:308` | E | `console.error('Error en Reminder.search:');` |
| `backend/src/models/reminder.ts:349` | E | `console.error('Error al buscar recordatorios para notificación por correo:');` |
| `backend/src/routes/contact.ts:32` | E | `console.error('Error en ruta de contacto:');` |
| `backend/src/services/emailSchedulerService.ts:28` | E | `logger.error('Error al enviar correo de recordatorio', { reminderId: reminders[index]?.id });` |
| `backend/src/services/emailSchedulerService.ts:35` | E | `logger.error('Error al programar correos de recordatorio:');` |
| `backend/src/services/emailService.ts:85` | E | `console.error('Error al enviar correo de recordatorio:');` |
| `backend/src/services/emailService.ts:121` | E | `console.error('Error al enviar correo de contacto:');` |
| `backend/src/services/emailService.ts:178` | E | `console.error('Error al enviar correo de recuperación:');` |
| `backend/src/utils/cleanupTasks.ts:16` | E | `logger.error('Error durante la limpieza de la papelera:');` |
| `backend/src/utils/db.ts:9` | E | `console.error('Error ejecutando query:');` |
| `backend/src/utils/pathHelpers.ts:34` | P | `logger.warn('Path traversal attempt detected: outside allowed directory');` |
| `backend/src/utils/pathHelpers.ts:40` | P | `logger.warn('Path traversal attempt detected: parent segment');` |
| `backend/src/utils/pathHelpers.ts:46` | P | `logger.error('Error validating path:');` |
| `backend/src/utils/pathHelpers.ts:66` | P | `logger.warn('Refusing to delete unsafe path');` |
| `backend/src/utils/pathHelpers.ts:80` | P | `logger.error('Error deleting file');` |
| `backend/src/utils/pathHelpers.ts:99` | P | `logger.warn('Unsafe filename detected');` |
| `backend/src/utils/pathHelpers.ts:105` | P | `logger.warn('Suspicious filename detected');` |
| `backend/src/utils/pathHelpers.ts:111` | P | `logger.warn('Null byte detected in filename');` |
| `backend/src/utils/pathHelpers.ts:152` | P | `logger.warn('Path traversal detected in DB path');` |
| `backend/src/utils/queryHelpers.ts:51` | P | `console.warn('Invalid ORDER BY parameters. Using default.');` |
| `backend/src/utils/queryHelpers.ts:92` | P | `console.warn('Invalid GROUP NOTE ORDER BY parameters. Using default.');` |
| `backend/src/utils/queryHelpers.ts:127` | P | `console.warn('Invalid REMINDER ORDER BY parameters. Using default.');` |
| `frontend/src/App.tsx:76` | E | `clientLogger.error('Error al cargar el tema');` |
| `frontend/src/components/Layout/Header.tsx:165` | P | `console.error('Error cargando imagen:');` |
| `frontend/src/components/Notes/NoteSort.tsx:57` | E | `console.error('Error al cargar preferencias de usuario:');` |
| `frontend/src/components/Notes/NoteSort.tsx:137` | E | `console.error('Error al guardar preferencias de ordenación:');` |
| `frontend/src/components/Notes/ShareNote.tsx:50` | E | `console.error('Error al buscar usuarios:');` |
| `frontend/src/components/Notes/ShareNote.tsx:81` | E | `console.error('Error al compartir la nota:');` |
| `frontend/src/components/Notes/SharedNoteCard.tsx:57` | E | `console.error('Error al actualizar la nota compartida:');` |
| `frontend/src/components/Notes/SharedNoteCard.tsx:61` | E | `console.error('Error response:');` |
| `frontend/src/components/Notes/SharedNoteCard.tsx:164` | E | `console.error('Error al subir imagen:');` |
| `frontend/src/components/Notes/SharedNoteCard.tsx:182` | E | `console.error('Error al eliminar imagen:');` |
| `frontend/src/components/Reminders/WeekViewPopup.tsx:66` | E | `console.error('Error loading reminders:');` |
| `frontend/src/components/Reminders/WeekViewPopup.tsx:167` | E | `console.error('Error:');` |
| `frontend/src/components/ThemeProvider.tsx:26` | E | `console.error('Error al cargar el tema:');` |
| `frontend/src/components/UserGroups/AddMemberModal.tsx:105` | E | `console.error('Error al buscar usuarios:');` |
| `frontend/src/components/UserGroups/GroupNotes.tsx:119` | E | `console.error('Error al actualizar título:');` |
| `frontend/src/components/UserGroups/GroupNotes.tsx:145` | E | `console.error('Error al actualizar contenido:');` |
| `frontend/src/components/UserGroups/GroupNotes.tsx:159` | E | `console.error('Error al eliminar nota:');` |
| `frontend/src/hooks/useGroupActions.ts:85` | E | `console.error('Error updating group:');` |
| `frontend/src/hooks/useGroupActions.ts:111` | E | `console.error('Error deleting marked notes:');` |
| `frontend/src/hooks/useGroupActions.ts:126` | E | `console.error('Error adding notes to group:');` |
| `frontend/src/hooks/useGroupActions.ts:146` | E | `console.error('Error removing notes from group:');` |
| `frontend/src/hooks/useImageLoader.ts:24` | P | `console.error('Error loading image');` |
| `frontend/src/hooks/useNoteGroups.ts:91` | E | `console.error('Error al crear grupo:');` |
| `frontend/src/hooks/useNoteGroups.ts:122` | E | `console.error('Error al actualizar grupo:');` |
| `frontend/src/hooks/useNoteGroups.ts:168` | E | `console.error('Error al reordenar grupos:');` |
| `frontend/src/hooks/useNoteGroups.ts:207` | E | `console.error('Error al añadir nota al grupo:');` |
| `frontend/src/hooks/useNoteGroups.ts:235` | E | `console.error('Error al eliminar nota del grupo:');` |
| `frontend/src/hooks/useNoteGroups.ts:269` | E | `console.error('Error al eliminar grupo:');` |
| `frontend/src/hooks/useNoteGroups.ts:300` | E | `console.error('Error fetching groups:');` |
| `frontend/src/hooks/useNotes.ts:35` | E | `clientLogger.error('Error loading notes');` |
| `frontend/src/hooks/useNotes.ts:50` | E | `clientLogger.error('Error loading trash notes');` |
| `frontend/src/hooks/useNotes.ts:84` | E | `clientLogger.error('Error creating note');` |
| `frontend/src/hooks/useNotes.ts:142` | E | `clientLogger.error('Error al actualizar nota');` |
| `frontend/src/hooks/useNotes.ts:197` | E | `clientLogger.error('Error uploading image');` |
| `frontend/src/hooks/useNotes.ts:222` | E | `clientLogger.error('Error deleting image');` |
| `frontend/src/hooks/useNotes.ts:247` | E | `clientLogger.error('Error deleting note');` |
| `frontend/src/hooks/useNotes.ts:260` | E | `clientLogger.error('Error al restaurar nota');` |
| `frontend/src/hooks/useNotes.ts:275` | E | `clientLogger.error('Error al vaciar papelera');` |
| `frontend/src/hooks/useNotes.ts:296` | E | `clientLogger.error('Error al procesar notas');` |
| `frontend/src/hooks/useNotes.ts:316` | E | `clientLogger.error('Error al marcar/desmarcar nota');` |
| `frontend/src/hooks/useNotes.ts:337` | E | `clientLogger.error('Error al fijar/desfijar nota');` |
| `frontend/src/hooks/useSharedNotes.ts:25` | E | `console.error('Error al cargar notas compartidas:');` |
| `frontend/src/hooks/useSharedNotes.ts:36` | E | `console.error('Error al verificar notas compartidas:');` |
| `frontend/src/hooks/useSharedNotes.ts:69` | E | `console.error('Error al eliminar imagen compartida:');` |
| `frontend/src/hooks/useSharedNotes.ts:105` | E | `console.error('Error al subir imagen compartida:');` |
| `frontend/src/hooks/useUserGroups.ts:52` | E | `console.error('Error al cargar los grupos:');` |
| `frontend/src/hooks/useUserGroups.ts:72` | E | `console.error('Error al cargar las notas del grupo:');` |
| `frontend/src/hooks/useUserGroups.ts:326` | E | `console.error('Error al actualizar nota:');` |
| `frontend/src/hooks/useUserGroups.ts:393` | E | `console.error('Error al subir imagen:');` |
| `frontend/src/hooks/useUserGroups.ts:437` | E | `console.error('Error al eliminar imagen:');` |
| `frontend/src/hooks/useUserGroups.ts:747` | E | `console.error('Error al eliminar la imagen:');` |
| `frontend/src/pages/Groups.tsx:165` | E | `console.error('Error al subir la imagen:');` |
| `frontend/src/pages/Groups.tsx:212` | E | `console.error('Error al subir la imagen:');` |
| `frontend/src/pages/Groups.tsx:240` | E | `console.error('Error al eliminar la imagen:');` |
| `frontend/src/pages/Groups.tsx:271` | E | `console.error('Error al actualizar permisos:');` |
| `frontend/src/pages/Groups.tsx:339` | E | `console.error('Error al cambiar el nombre del grupo:');` |
| `frontend/src/pages/Groups.tsx:373` | E | `console.error('Error al cambiar la descripción del grupo:');` |
| `frontend/src/pages/Home.tsx:133` | P: cuerpo de respuesta sin parsear | `console.error('Respuesta no JSON:');` |
| `frontend/src/pages/Home.tsx:137` | E | `console.error('Error en la solicitud:');` |
| `frontend/src/pages/Login.tsx:114` | E | `console.error('Error en el login:');` |
| `frontend/src/pages/Login.tsx:171` | E | `console.error('Error en el registro:');` |
| `frontend/src/pages/Reminders.tsx:75` | E | `console.error('Error loading reminders:');` |
| `frontend/src/pages/Reminders.tsx:166` | E | `console.error('Error:');` |
| `frontend/src/pages/Reminders.tsx:181` | E | `console.error('Error al eliminar recordatorio:');` |
| `frontend/src/pages/Reminders.tsx:261` | E | `console.error('Error al actualizar recordatorio:');` |
| `frontend/src/pages/settings.tsx:55` | E | `console.error('Error subiendo la imagen:');` |
| `frontend/src/pages/settings.tsx:89` | E | `console.error('Error al eliminar la cuenta:');` |
| `frontend/src/pages/settings.tsx:166` | E | `console.error('Error al cargar configuración:');` |
| `frontend/src/pages/settings.tsx:212` | E | `console.error('Error initializing settings:');` |
| `frontend/src/pages/settings.tsx:366` | P | `console.error('Error cargando imagen:');` |
| `frontend/src/services/accountService.ts:43` | E | `console.error('Error al obtener la configuración:');` |
| `frontend/src/services/accountService.ts:60` | E | `console.error('Error al crear configuración por defecto:');` |
| `frontend/src/services/accountService.ts:89` | E | `console.error('Error al actualizar la configuración:');` |
| `frontend/src/services/accountService.ts:103` | E: config, response y message de Axios | `console.error('Error detallado:');` |
| `frontend/src/services/accountService.ts:138` | E | `console.error('Error en updateUserProfileImage:');` |
| `frontend/src/services/accountService.ts:152` | E | `console.error('Error al eliminar cuenta:');` |
| `frontend/src/services/api.ts:114` | E | `console.error('Error fetching notes:');` |
| `frontend/src/services/api.ts:125` | E | `console.error('Error fetching trash notes:');` |
| `frontend/src/services/api.ts:135` | E | `console.error('Error restoring note:');` |
| `frontend/src/services/api.ts:145` | E | `console.error('Error emptying trash:');` |
| `frontend/src/services/api.ts:155` | E | `console.error('Error creating note:');` |
| `frontend/src/services/api.ts:194` | E | `console.error('Error fetching shared notes:');` |
| `frontend/src/services/api.ts:264` | E | `console.error('Error al buscar usuarios:');` |
| `frontend/src/services/api.ts:274` | E | `console.error('Error al buscar usuarios para el grupo:');` |
| `frontend/src/services/api.ts:288` | E | `console.error('Error uploading image:');` |
| `frontend/src/services/api.ts:297` | E | `console.error('Error deleting note:');` |
| `frontend/src/services/api.ts:322` | E | `console.error('Error creating group:');` |
| `frontend/src/services/api.ts:332` | E | `console.error('Error fetching groups:');` |
| `frontend/src/services/api.ts:342` | E | `console.error('Error updating group:');` |
| `frontend/src/services/api.ts:352` | E | `console.error('Error reordering groups:');` |
| `frontend/src/services/api.ts:362` | E | `console.error('Error adding note to group:');` |
| `frontend/src/services/api.ts:372` | E | `console.error('Error removing note from group:');` |
| `frontend/src/services/api.ts:382` | E | `console.error('Error deleting group:');` |
| `frontend/src/services/api.ts:392` | E | `console.error('Error al obtener preferencias de ordenación:');` |
| `frontend/src/services/api.ts:416` | E | `console.error('Error al guardar preferencias de ordenación:');` |
| `frontend/src/services/api.ts:434` | E | `console.error('Error en getReminders:');` |
| `frontend/src/services/api.ts:451` | E | `console.error('Error creating reminder:');` |
| `frontend/src/services/api.ts:461` | E | `console.error('Error updating reminder status:');` |
| `frontend/src/services/api.ts:488` | E | `console.error('Error updating reminder:');` |
| `frontend/src/services/api.ts:498` | E | `console.error('Error deleting reminder:');` |
| `frontend/src/services/api.ts:543` | E | `console.error('Error en updateUserProfileImage:');` |
| `frontend/src/services/api.ts:556` | E | `console.error('Error fetching profile:');` |
| `frontend/src/services/api.ts:565` | E | `console.error('Error deleting account:');` |
| `frontend/src/services/api.ts:575` | E | `console.error('Error fetching user settings:');` |
| `frontend/src/services/api.ts:588` | E | `console.error('Error updating user settings:');` |
| `frontend/src/services/auth.ts:102` | E | `console.error('Error updating user profile:');` |
| `frontend/src/services/auth.ts:136` | E | `console.error('Error parsing user data:');` |
| `frontend/src/utils/exportHelpers.ts:132` | E | `console.error('Error al imprimir:');` |
| `frontend/src/utils/exportHelpers.ts:140` | E | `console.error('Error al exportar como PDF:');` |

En `accountService.updateUser`, retirar además esta declaración, que ya no tiene consumidor en ese catch; conservar las declaraciones homónimas de otros métodos que sí controlan el tratamiento de errores:

```ts
const axiosError = error as AxiosError<ApiErrorData>;
```

En `Home.tsx`, retirar `const text = await response.text();`: su único consumidor era el log de cuerpo sin parsear. Mantener el rechazo de respuesta no JSON. En `errorHandler.ts`, retirar la declaración `isProduction` y el objeto `logContext` completo; sus únicas lecturas eran los sumideros retirados. La conversión de error desconocido queda así:

```ts
error = new AppError('Error interno del servidor', 500, false, 'INTERNAL_ERROR');
```

Sustituir `notFoundHandler` completo:

```ts
export function notFoundHandler(_req: Request, _res: Response, next: NextFunction): void {
  next(new AppError('Ruta no encontrada', 404, true, 'ROUTE_NOT_FOUND'));
}
```

En el catch de `routes/contact.ts`, el JSON de respuesta queda así, además del cambio de log inventariado:

```ts
res.status(500).json({
  error: 'Error interno del servidor',
  message: 'No se pudo enviar el mensaje',
});
```

El inventario excluye las llamadas de los dos handlers muertos de `useUserGroups.ts:682,719`, retirados en 1.2. Se conservan las categorías de los helpers sin editar sus implementaciones, el `reminderId` del scheduler, el estado HTTP de `SharedNoteCard.tsx:62`, ids internos en auth y el id de nota usado para diagnosticar un textarea ausente. Se conservan los contadores de limpieza, puerto, entorno, señal y directorio raíz de arranque de `index.ts`; este último es configuración del servidor, no el path privado de un adjunto. La redacción de Winston sigue siendo una segunda defensa. No se toca el comportamiento de renovación, reintento, cookies o logout del hotfix.

- [ ] **Step 4: Verde en todas las suites afectadas.** Ejecutar las suites completas de ambos árboles, porque los sumideros cruzan controladores, modelos, servicios, hooks y componentes; no limitarse a las pruebas nuevas. `emailScheduler.test.ts` y las pruebas de redacción/categorías forman parte de esta ejecución.

```bash
frontend/node_modules/.bin/prettier --write backend/src/controllers/accountController.ts backend/src/controllers/auth.controller.ts backend/src/controllers/note/NoteCrudController.ts backend/src/controllers/passwordController.ts backend/src/controllers/usergroup/GroupNoteController.ts backend/src/database.ts backend/src/index.ts backend/src/middleware/auth.ts backend/src/middleware/errorHandler.ts backend/src/middleware/upload.ts backend/src/middleware/validate.ts backend/src/models/reminder.ts backend/src/routes/contact.ts backend/src/services/emailSchedulerService.ts backend/src/services/emailService.ts backend/src/utils/cleanupTasks.ts backend/src/utils/db.ts backend/src/utils/pathHelpers.ts backend/src/utils/queryHelpers.ts frontend/src/App.tsx frontend/src/components/Layout/Header.tsx frontend/src/components/Notes/NoteSort.tsx frontend/src/components/Notes/ShareNote.tsx frontend/src/components/Notes/SharedNoteCard.tsx frontend/src/components/Reminders/WeekViewPopup.tsx frontend/src/components/ThemeProvider.tsx frontend/src/components/UserGroups/AddMemberModal.tsx frontend/src/components/UserGroups/GroupNotes.tsx frontend/src/hooks/useGroupActions.ts frontend/src/hooks/useImageLoader.ts frontend/src/hooks/useNoteGroups.ts frontend/src/hooks/useNotes.ts frontend/src/hooks/useSharedNotes.ts frontend/src/hooks/useUserGroups.ts frontend/src/pages/Groups.tsx frontend/src/pages/Home.tsx frontend/src/pages/Login.tsx frontend/src/pages/Reminders.tsx frontend/src/pages/settings.tsx frontend/src/services/accountService.ts frontend/src/services/api.ts frontend/src/services/auth.ts frontend/src/utils/exportHelpers.ts backend/src/__tests__/logSinks.test.ts backend/src/__tests__/errorPrivacy.test.ts backend/src/__tests__/emailScheduler.test.ts backend/src/__tests__/config.logger.test.ts frontend/src/services/__tests__/accountLogPrivacy.test.ts
(cd backend && npm test -- --runInBand)
(cd frontend && CI=true npm test -- --watchAll=false --runInBand)
(cd frontend && npm run format:check)
```

Esperado: código 0 en las dos suites completas y formato; categorías y metadatos conservados, marcas privadas ausentes. Los tests del hotfix no se reducen. Ejecutar además el typecheck provisional de este paso y comparar sus diagnósticos con la última aceptación; la tarea no añade ninguno.

```bash
(cd frontend
node -e 'const c=require("./tsconfig.json");const o=c.compilerOptions;o.moduleResolution="node";delete o.allowImportingTsExtensions;require("fs").writeFileSync("tsconfig.interim.json",JSON.stringify(c,null,2))'
npx tsc --noEmit --pretty false -p tsconfig.interim.json
B_TYPES_RC=$?
rm -f tsconfig.interim.json
exit "$B_TYPES_RC"
)
```

Esperado para el typecheck provisional: código 2 mientras subsista la deuda de la última base aceptada (523 diagnósticos en `ac7c95f`), cero diagnósticos nuevos en su lista normalizada y eliminación del archivo temporal. Si A ya sustituyó este paso por el typecheck definitivo, ejecutar `(cd frontend && npm run typecheck)`, con código 0. No usar el fallo de configuración del typecheck antiguo como evidencia de tipos.

- [ ] **Step 5: Commit.**

```bash
git add backend/src/controllers/accountController.ts backend/src/controllers/auth.controller.ts backend/src/controllers/note/NoteCrudController.ts backend/src/controllers/passwordController.ts backend/src/controllers/usergroup/GroupNoteController.ts backend/src/database.ts backend/src/index.ts backend/src/middleware/auth.ts backend/src/middleware/errorHandler.ts backend/src/middleware/upload.ts backend/src/middleware/validate.ts backend/src/models/reminder.ts backend/src/routes/contact.ts backend/src/services/emailSchedulerService.ts backend/src/services/emailService.ts backend/src/utils/cleanupTasks.ts backend/src/utils/db.ts backend/src/utils/pathHelpers.ts backend/src/utils/queryHelpers.ts frontend/src/App.tsx frontend/src/components/Layout/Header.tsx frontend/src/components/Notes/NoteSort.tsx frontend/src/components/Notes/ShareNote.tsx frontend/src/components/Notes/SharedNoteCard.tsx frontend/src/components/Reminders/WeekViewPopup.tsx frontend/src/components/ThemeProvider.tsx frontend/src/components/UserGroups/AddMemberModal.tsx frontend/src/components/UserGroups/GroupNotes.tsx frontend/src/hooks/useGroupActions.ts frontend/src/hooks/useImageLoader.ts frontend/src/hooks/useNoteGroups.ts frontend/src/hooks/useNotes.ts frontend/src/hooks/useSharedNotes.ts frontend/src/hooks/useUserGroups.ts frontend/src/pages/Groups.tsx frontend/src/pages/Home.tsx frontend/src/pages/Login.tsx frontend/src/pages/Reminders.tsx frontend/src/pages/settings.tsx frontend/src/services/accountService.ts frontend/src/services/api.ts frontend/src/services/auth.ts frontend/src/utils/exportHelpers.ts backend/src/__tests__/logSinks.test.ts backend/src/__tests__/errorPrivacy.test.ts backend/src/__tests__/emailScheduler.test.ts backend/src/__tests__/config.logger.test.ts frontend/src/services/__tests__/accountLogPrivacy.test.ts
git commit -m "fix(privacidad): retira credenciales y contenido de los logs"
```

Esperado: un commit solo con los archivos del inventario y sus pruebas, sin cambios a los helpers de logging.

### Task 2.2: Reset en fragmento y validación mediante POST

**Files:** modificar `backend/src/utils/urlHelpers.ts`, `backend/src/controllers/passwordController.ts`, `backend/src/routes/passwordRoutes.ts`, `backend/src/validation/schemas/user.schema.ts`, `backend/src/__tests__/password.controller.test.ts`, `frontend/src/index.tsx`, `frontend/src/App.tsx`, `frontend/src/pages/ResetPassword.tsx`; crear `backend/src/__tests__/resetTransport.test.ts`, `frontend/src/services/resetToken.ts`, `frontend/src/services/__tests__/resetToken.test.ts`, `frontend/src/pages/__tests__/ResetPassword.test.tsx`.

**Interfaces:**

- Consumes: tokens opacos existentes, `getPasswordResetUrl` usado por correo, api con `X-Requested-With` y el limitador de reset actual.
- Produces: `/reset-password#token=valor-opaco`, borrado del fragmento antes del render, `POST /api/password/validate-token` con `{ token }`; la antigua ruta GET deja de resolver. El token vive en memoria hasta consumo o salida de la pantalla.

- [ ] **Step 1: Pruebas.** `resetTransport.test.ts`:

```ts
import express from 'express';
import request from 'supertest';
import passwordRoutes from '../routes/passwordRoutes';
import { pool } from '../database';
import { getPasswordResetUrl } from '../utils/urlHelpers';
import { notFoundHandler, errorHandler } from '../middleware/errorHandler';
jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
jest.mock('../services/emailService', () => ({ emailService: { sendPasswordResetEmail: jest.fn() } }));
it('enlace y validación no llevan token en path ni query', async () => {
  const token = 'a'.repeat(80);
  const link = new URL(getPasswordResetUrl(token));
  expect(link.pathname).toBe('/reset-password');
  expect(link.search).toBe('');
  expect(link.hash).toBe('#token=' + token);
  (pool.query as jest.Mock).mockResolvedValue({ rows: [{ id: 'reset' }] });
  const app = express();
  app.use(express.json(), passwordRoutes, notFoundHandler, errorHandler);
  expect((await request(app).post('/validate-token').send({ token })).body).toEqual({ valid: true });
  const old = await request(app).get('/validate-token/' + token);
  expect(old.status).toBe(404);
  expect(JSON.stringify(old.body)).not.toContain(token);
});
```

`resetToken.test.ts`:

```ts
import { beforeEach, expect, it } from '@jest/globals';
import { captureResetToken, getResetToken, clearResetToken } from '../resetToken';
beforeEach(() => clearResetToken());
it('captura antes del render y elimina el fragmento, también con StrictMode', () => {
  window.history.replaceState(null, '', '/reset-password#token=secreto');
  captureResetToken();
  captureResetToken();
  expect(window.location.hash).toBe('');
  expect(getResetToken()).toBe('secreto');
  clearResetToken();
  expect(getResetToken()).toBe('');
});
it('no interpreta el path antiguo como credencial', () => {
  window.history.replaceState(null, '', '/reset-password/secreto');
  captureResetToken();
  expect(getResetToken()).toBe('');
});
```

`ResetPassword.test.tsx`. Conserva el mock virtual de Router que usa el hotfix, porque Jest de CRA no resuelve los exports de Router 7 en esta base:

```tsx
import { beforeEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ResetPassword from '../ResetPassword';
import { captureResetToken, clearResetToken } from '../../services/resetToken';
const mockNavigate = jest.fn();
const mockPost = jest.fn<Promise<{ data: { valid: boolean } }>, [string, { token: string }]>();
jest.mock('react-router-dom', () => ({
  MemoryRouter: ({ children }: { children: React.ReactNode }) => require('react').createElement(require('react').Fragment, null, children),
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => require('react').createElement('a', { href: to }, children),
  useNavigate: () => mockNavigate,
  useParams: () => ({}),
}), { virtual: true });
jest.mock('../../services/api', () => ({ __esModule: true, default: {
  post: (...args: Parameters<typeof mockPost>) => mockPost(...args),
} }));
beforeEach(() => {
  mockPost.mockReset();
  mockNavigate.mockClear();
  clearResetToken();
  window.history.replaceState(null, '', '/reset-password#token=sintetico');
  captureResetToken();
});
it('valida por cuerpo y muestra formulario', async () => {
  mockPost.mockResolvedValue({ data: { valid: true } });
  render(<MemoryRouter><ResetPassword /></MemoryRouter>);
  await screen.findByText('Crear nueva contraseña');
  expect(mockPost).toHaveBeenCalledWith('/password/validate-token', { token: 'sintetico' });
  expect(window.location.hash).toBe('');
});
it.each([429, 503])('distingue fallo %s del enlace inválido', async status => {
  mockPost.mockRejectedValue({ response: { status } });
  render(<MemoryRouter><ResetPassword /></MemoryRouter>);
  await waitFor(() => expect(screen.queryByText('Verificando enlace...')).toBeNull());
  expect(screen.queryByText('Enlace inválido')).toBeNull();
  expect(screen.getByRole('button', { name: 'Reintentar' })).not.toBeNull();
});
```

- [ ] **Step 2: Rojo.**

```bash
(cd backend && npm test -- --runInBand src/__tests__/resetTransport.test.ts)
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/services/__tests__/resetToken.test.ts src/pages/__tests__/ResetPassword.test.tsx)
```

Esperado: código 1 por URL antigua en backend y por `resetToken.ts` aún ausente en frontend, sin errores de hoisting. Crear primero solo ese módulo con el código del paso 3 y repetir el comando frontend: `resetToken.test.ts` pasa 2/2, pero los tres casos de `ResetPassword.test.tsx` siguen rojos porque la página antigua obtiene un token vacío de `useParams`, muestra el enlace inválido y no llama al POST ni ofrece reintentar. Este segundo rojo comprueba el comportamiento de la página antes de conectarla; tras completar el paso 3 pasan 5/5 entre ambas suites frontend.

- [ ] **Step 3: Implementar el transporte.** Sustituir `getPasswordResetUrl`:

```ts
export function getPasswordResetUrl(resetToken: string): string {
  const link = new URL('/reset-password', getAppUrl());
  link.hash = new URLSearchParams({ token: resetToken }).toString();
  return link.toString();
}
```

Añadir a `user.schema.ts` e importar en `passwordRoutes.ts`:

```ts
export const validateResetTokenSchema = z.object({ token: z.string().min(1).max(256) }).strict();
```

Sustituir la ruta GET de validación:

```ts
router.post('/validate-token', passwordResetLimiter, validate(validateResetTokenSchema),
  asyncHandler(passwordController.validateToken.bind(passwordController)));
```

En `passwordController.validateToken` cambiar `const { token } = req.params` por `const { token } = req.body`. Dentro de su `describe('validateToken', ...)` cambiar los tres fixtures de `params` a `body`, conservando los tests de ausente, inválido y válido y sus respuestas. No tocar las transacciones de reset de este incremento.

Crear `resetToken.ts`:

```ts
let resetToken = '';
export function captureResetToken(): void {
  if (window.location.pathname !== '/reset-password' || !window.location.hash) return;
  const values = new URLSearchParams(window.location.hash.slice(1));
  const tokens = values.getAll('token');
  resetToken = tokens.length === 1 && tokens[0].length <= 256 ? tokens[0] : '';
  window.history.replaceState(window.history.state, '', window.location.pathname);
}
export const getResetToken = (): string => resetToken;
export const clearResetToken = (): void => { resetToken = ''; };
```

En `index.tsx` importar `captureResetToken` y llamarlo antes de leer el tema y antes de `createRoot`. En `App.tsx`, sustituir la ruta por:

```tsx
<Route path="/reset-password" element={<ResetPassword />} />
```

En `ResetPassword.tsx` quitar `useParams`, importar `getResetToken` y `clearResetToken`, y sustituir la obtención de token por:

```ts
const [token] = useState(getResetToken);
const [validationFailure, setValidationFailure] = useState('');
const [validationAttempt, setValidationAttempt] = useState(0);
```

Sustituir el efecto de validación completo:

```ts
useEffect(() => {
  let active = true;
  setIsLoading(true);
  setValidationFailure('');
  const validateToken = async () => {
    try {
      if (!token) {
        if (active) setIsValidToken(false);
        return;
      }
      const response = await api.post('/password/validate-token', { token });
      if (active) setIsValidToken(response.data.valid === true);
    } catch (error: unknown) {
      if (!active) return;
      const status = (error as { response?: { status?: number } }).response?.status;
      if (status === 400) setIsValidToken(false);
      else setValidationFailure(status === 429 ? 'Demasiados intentos. Espera antes de reintentar.' : 'No se pudo comprobar el enlace. Inténtalo de nuevo.');
    } finally { if (active) setIsLoading(false); }
  };
  void validateToken();
  return () => { active = false; };
}, [token, validationAttempt]);
```

Antes de la rama `if (!isValidToken)`, insertar:

```tsx
if (validationFailure) {
  return <div className="password-recovery-container">
    <p role="alert">{validationFailure}</p>
    <button onClick={() => setValidationAttempt(value => value + 1)}>Reintentar</button>
  </div>;
}
```

Tras el POST exitoso de `onSubmit`, añadir `clearResetToken()`. Para limpiar al navegar sin borrar durante la doble ejecución de efectos de StrictMode, usar en `App.tsx` el `pathname` que proporciona React Router en un componente hijo de su Router:

```tsx
function ResetTokenLifetime() {
  const location = useLocation();
  useEffect(() => {
    if (location.pathname !== '/reset-password') clearResetToken();
  }, [location.pathname]);
  return null;
}
```

Importar `useLocation`, `useEffect` y `clearResetToken` donde aún no estén; montar `<ResetTokenLifetime />` como primer hijo del Router existente, antes de las rutas. No almacenar tokens en `localStorage` ni recuperarlos de paths antiguos. Los enlaces anteriores dejan de ser navegables; la invalidación persistida completa se hace en el corte de B-M2.

- [ ] **Step 4: Verde.**

```bash
frontend/node_modules/.bin/prettier --write backend/src/utils/urlHelpers.ts backend/src/controllers/passwordController.ts backend/src/routes/passwordRoutes.ts backend/src/validation/schemas/user.schema.ts backend/src/__tests__/password.controller.test.ts backend/src/__tests__/resetTransport.test.ts frontend/src/index.tsx frontend/src/App.tsx frontend/src/pages/ResetPassword.tsx frontend/src/services/resetToken.ts frontend/src/services/__tests__/resetToken.test.ts frontend/src/pages/__tests__/ResetPassword.test.tsx
(cd backend && npm test -- --runInBand src/__tests__/resetTransport.test.ts src/__tests__/password.controller.test.ts)
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/services/__tests__/resetToken.test.ts src/pages/__tests__/ResetPassword.test.tsx src/App.test.tsx)
```

Esperado: código 0 y seis pruebas nuevas pasan; se conservan las pruebas de rollback de reset. La comprobación de Mailpit, referrer y logs del proxy espera A4, sin volver a admitir token en el path.

```bash
(cd frontend
node -e 'const c=require("./tsconfig.json");const o=c.compilerOptions;o.moduleResolution="node";delete o.allowImportingTsExtensions;require("fs").writeFileSync("tsconfig.interim.json",JSON.stringify(c,null,2))'
npx tsc --noEmit --pretty false -p tsconfig.interim.json
B_TYPES_RC=$?
rm -f tsconfig.interim.json
exit "$B_TYPES_RC"
)
```

Esperado para el typecheck provisional: código 2 mientras subsista la deuda de la última base aceptada (523 diagnósticos en `ac7c95f`), cero diagnósticos nuevos en su lista normalizada y eliminación del archivo temporal. Si A ya sustituyó este paso por el typecheck definitivo, ejecutar `(cd frontend && npm run typecheck)`, con código 0. No usar el fallo de configuración del typecheck antiguo como evidencia de tipos.

- [ ] **Step 5: Commit y gate.**

```bash
git add backend/src/utils/urlHelpers.ts backend/src/controllers/passwordController.ts backend/src/routes/passwordRoutes.ts backend/src/validation/schemas/user.schema.ts backend/src/__tests__/password.controller.test.ts backend/src/__tests__/resetTransport.test.ts frontend/src/index.tsx frontend/src/App.tsx frontend/src/pages/ResetPassword.tsx frontend/src/services/resetToken.ts frontend/src/services/__tests__/resetToken.test.ts frontend/src/pages/__tests__/ResetPassword.test.tsx
git commit -m "fix(auth): transporta el reset por fragmento y cuerpo POST"
```

Esperado: un commit con esos archivos. Ejecutar el gate común y obtener revisión de Claude y OK de Nix antes de integrar.

## Incremento 3. Impresión, HTML y correo seguros

Después de aceptar e integrar el incremento 2:

```bash
git switch -c lavado-b/03-contenido-seguro lavado
```

Esperado: rama nueva desde `lavado`, con los incrementos anteriores integrados. El helper seguro se instala antes de conectar el menú real de grupos. Los descriptores definitivos y la cookie de medios no existen aún: este incremento solo acepta rutas de imágenes recibidas de la API actual, del mismo origen y de una lista cerrada. Esa compatibilidad se elimina en el incremento 11. No acredita privacidad de las rutas estáticas actuales.

### Task 3.1: Construcción DOM, espera de imágenes y cancelación de impresión

**Files:** crear `frontend/src/utils/printDocument.ts`, `frontend/src/utils/__tests__/printDocument.test.ts`; sustituir `frontend/src/utils/exportHelpers.ts`; modificar `frontend/src/utils/authEvents.ts`, `frontend/src/contexts/AuthContext.tsx`, `frontend/src/services/tokenStore.ts`; crear `frontend/src/utils/__tests__/exportHelpers.test.ts`.

**Interfaces:**

- Consumes: título, texto, autor y referencias de imagen de la respuesta API; época de sesión del hotfix.
- Produces: DOM sin interpretación de HTML, sandbox sin scripts, CSP de impresión, espera acotada y confirmación de documento incompleto; cancelación al iniciar logout y al limpiar la época. Conserva la firma del helper durante la transición.

- [ ] **Step 1: Pruebas.** `printDocument.test.ts`:

```ts
import { expect, it, jest } from '@jest/globals';
import { buildPrintDocument, localImagePath, waitForImage } from '../printDocument';
it('título, autor y contenido hostiles son texto; solo genera formato cerrado', () => {
  const doc = document.implementation.createHTMLDocument('');
  const hostile = '<img src=x onerror=alert(1)><script>parent.pwned=1</script>';
  buildPrintDocument(doc, hostile, '**negrita**\n' + hostile, { author: hostile });
  expect(doc.title).toBe(hostile);
  expect(doc.querySelectorAll('script,img,iframe,form,a')).toHaveLength(0);
  expect(doc.querySelector('strong')?.textContent).toBe('negrita');
  expect(doc.body.textContent).toContain(hostile);
  expect(doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')).toContain("script-src 'none'");
});
it.each(['https://otro.test/a.png', 'javascript:alert(1)', '//otro.test/a', '/uploads/note-images/../a', '/uploads/note-images/%2e%2e/a', '/uploads/note-images/a" onerror="x'])('rechaza fuente %s', value => {
  expect(() => localImagePath(value)).toThrow('Imagen no permitida');
});
it('admite únicamente rutas locales cerradas', () => {
  expect(localImagePath('/uploads/note-images/a.png')).toBe('/uploads/note-images/a.png');
});
it('espera load, error o plazo, y permite cancelar', async () => {
  jest.useFakeTimers();
  try {
    const image = document.createElement('img');
    const abort = new AbortController();
    const loaded = waitForImage(image, '/note-images/a.png', abort.signal);
    image.dispatchEvent(new Event('load'));
    await expect(loaded).resolves.toBe(true);
    const failed = waitForImage(document.createElement('img'), '/note-images/b.png', abort.signal);
    jest.advanceTimersByTime(10000);
    await expect(failed).resolves.toBe(false);
    const cancelled = waitForImage(document.createElement('img'), '/note-images/c.png', abort.signal);
    abort.abort();
    await expect(cancelled).resolves.toBe(false);
    expect(jest.getTimerCount()).toBe(0);
  } finally { jest.useRealTimers(); }
});
```

`exportHelpers.test.ts`:

```ts
import { expect, it, jest } from '@jest/globals';
import { exportAsPDF, cancelPrint } from '../exportHelpers';
it('no imprime antes de cargar y cancela sin anunciar éxito', async () => {
  const promise = exportAsPDF('Título', 'Texto', { images: ['/note-images/a.png'] });
  const frame = document.querySelector('iframe')!;
  expect(frame.getAttribute('sandbox')).toBe('allow-same-origin allow-modals');
  const print = jest.spyOn(frame.contentWindow!, 'print').mockImplementation(() => {});
  expect(print).not.toHaveBeenCalled();
  cancelPrint();
  await promise;
  expect(print).not.toHaveBeenCalled();
  expect(document.querySelector('iframe')).toBeNull();
});
it('una imagen denegada exige confirmación antes de imprimir', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  try {
    await exportAsPDF('Título', 'Texto', { images: ['https://otro.test/a.png'] });
    expect(confirm).toHaveBeenCalledWith('No se pudieron cargar todas las imágenes. ¿Imprimir sin ellas?');
    expect(document.querySelector('iframe')).toBeNull();
  } finally { confirm.mockRestore(); }
});
```

- [ ] **Step 2: Rojo.**

```bash
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/utils/__tests__/printDocument.test.ts src/utils/__tests__/exportHelpers.test.ts)
```

Esperado: código 1 por módulo nuevo y ausencia de `cancelPrint`. Al sustituir el helper antiguo deben desaparecer interpolación y retardo fijo.

- [ ] **Step 3: Crear `printDocument.ts`.**

```ts
export interface PrintOptions { author?: string; images?: string[]; imageBaseUrl?: string }
const imagePath = /^\/(?:note-images|uploads\/note-images|uploads\/group-note-images)\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;
export function localImagePath(value: string): string {
  if (/[\\%"'<>\s]/.test(value) || value.includes('..') || value.startsWith('//')) {
    throw new Error('Imagen no permitida');
  }
  const url = new URL(value, window.location.origin);
  if (url.origin !== window.location.origin || url.username || url.password || url.search || url.hash || !imagePath.test(url.pathname)) {
    throw new Error('Imagen no permitida');
  }
  return url.pathname;
}
function appendText(doc: Document, parent: HTMLElement, value: string): void {
  const pattern = /(\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|\n)/g;
  let previous = 0;
  for (const match of value.matchAll(pattern)) {
    parent.appendChild(doc.createTextNode(value.slice(previous, match.index)));
    const part = match[0];
    if (part === '\n') parent.appendChild(doc.createElement('br'));
    else {
      const double = part.startsWith('**') || part.startsWith('__');
      const tag = part.startsWith('**') ? 'strong' : part.startsWith('__') ? 'u' : 'em';
      const element = doc.createElement(tag);
      element.textContent = part.slice(double ? 2 : 1, double ? -2 : -1);
      parent.appendChild(element);
    }
    previous = (match.index ?? 0) + part.length;
  }
  parent.appendChild(doc.createTextNode(value.slice(previous)));
}
export function buildPrintDocument(doc: Document, title: string, content: string, options: PrintOptions) {
  doc.head.replaceChildren();
  doc.body.replaceChildren();
  const policy = doc.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = "default-src 'none'; script-src 'none'; connect-src 'none'; img-src 'self'; style-src 'unsafe-inline'; font-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  doc.head.appendChild(policy);
  const titleNode = doc.createElement('title');
  titleNode.textContent = title;
  doc.head.appendChild(titleNode);
  const style = doc.createElement('style');
  style.textContent = 'body{font-family:Arial,sans-serif;line-height:1.6;margin:20px;color:#333}img{max-width:100%;height:auto}h1{border-bottom:1px solid #ddd}';
  doc.head.appendChild(style);
  const heading = doc.createElement('h1');
  heading.textContent = title;
  doc.body.appendChild(heading);
  if (options.author) {
    const author = doc.createElement('p');
    author.textContent = 'Por: ' + options.author;
    doc.body.appendChild(author);
  }
  const body = doc.createElement('div');
  appendText(doc, body, content);
  doc.body.appendChild(body);
  const images: { image: HTMLImageElement; url: string }[] = [];
  let rejected = 0;
  for (const value of options.images ?? []) {
    try {
      const url = localImagePath(value);
      const image = doc.createElement('img');
      image.alt = 'Imagen adjunta';
      doc.body.appendChild(image);
      images.push({ image, url });
    } catch { rejected += 1; }
  }
  return { images, rejected };
}
export function waitForImage(image: HTMLImageElement, url: string, signal: AbortSignal): Promise<boolean> {
  return new Promise(resolve => {
    let timer: ReturnType<typeof setTimeout>;
    const finish = (ok: boolean) => {
      clearTimeout(timer);
      image.removeEventListener('load', loaded);
      image.removeEventListener('error', failed);
      signal.removeEventListener('abort', failed);
      if (!ok) image.removeAttribute('src');
      resolve(ok);
    };
    const loaded = () => finish(true);
    const failed = () => finish(false);
    timer = setTimeout(failed, 10000);
    image.addEventListener('load', loaded, { once: true });
    image.addEventListener('error', failed, { once: true });
    signal.addEventListener('abort', failed, { once: true });
    if (signal.aborted) { failed(); return; }
    image.src = url;
    if (image.complete) finish(image.naturalWidth > 0);
  });
}
```

`imageBaseUrl` queda temporalmente en el tipo para que los consumidores existentes compilen; nunca se usa para concatenar URLs. Los consumidores se limpian en la tarea siguiente. Sustituir `exportHelpers.ts` completo:

```ts
import toast from 'react-hot-toast';
import { buildPrintDocument, PrintOptions, waitForImage } from './printDocument';
import { authEvents, PRIVATE_SESSION_CLOSED_EVENT } from './authEvents';
import { tokenStore } from '../services/tokenStore';
let current: AbortController | undefined;
export function cancelPrint(): void { current?.abort(); }
authEvents.addEventListener(PRIVATE_SESSION_CLOSED_EVENT, cancelPrint);
export async function exportAsPDF(title: string, content: string, options: PrintOptions = {}): Promise<void> {
  cancelPrint();
  const abort = new AbortController();
  current = abort;
  const epoch = tokenStore.epoch();
  const frame = document.createElement('iframe');
  frame.id = 'pdf-print-frame';
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.setAttribute('title', 'Documento para imprimir');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:1px';
  document.body.appendChild(frame);
  const remove = () => frame.remove();
  abort.signal.addEventListener('abort', remove, { once: true });
  try {
    const doc = frame.contentDocument;
    if (!doc) throw new Error('Documento no disponible');
    const { images, rejected } = buildPrintDocument(doc, title, content, options);
    const loaded = await Promise.all(images.map(({ image, url }) => waitForImage(image, url, abort.signal)));
    if (abort.signal.aborted || tokenStore.epoch() !== epoch) return;
    if ((rejected || loaded.some(value => !value)) && !window.confirm('No se pudieron cargar todas las imágenes. ¿Imprimir sin ellas?')) return;
    if (abort.signal.aborted || tokenStore.epoch() !== epoch) return;
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
  } catch {
    if (!abort.signal.aborted) toast.error('No se pudo preparar la impresión');
  } finally {
    abort.abort();
    if (current === abort) current = undefined;
    frame.remove();
  }
}
```

No se anuncia «PDF completo» ni se guardan blobs de contenido privado. El diálogo del navegador es la impresión; al cancelarse se elimina el documento. Verificar con navegador real la duración de `print()` y su limpieza con A4, especialmente en WebKit; JSDOM solo comprueba DOM y coordinación.

Añadir en `authEvents.ts`:

```ts
export const PRIVATE_SESSION_CLOSED_EVENT = 'private-session-closed';
export function emitPrivateSessionClosed(): void {
  authEvents.dispatchEvent(new Event(PRIVATE_SESSION_CLOSED_EVENT));
}
```

Importar `emitPrivateSessionClosed` en `AuthContext.tsx` y `tokenStore.ts`. Insertar `emitPrivateSessionClosed();` como primera instrucción de `logout`, antes de crear `ending`, y como primera instrucción de `tokenStore.clear`. No mover la petición inmediata ni cambiar el plazo, las épocas o `trackLogout`. En el incremento 7, el coordinador entre pestañas emite el mismo evento.

- [ ] **Step 4: Verde.**

```bash
frontend/node_modules/.bin/prettier --write frontend/src/utils/printDocument.ts frontend/src/utils/exportHelpers.ts frontend/src/utils/authEvents.ts frontend/src/contexts/AuthContext.tsx frontend/src/services/tokenStore.ts frontend/src/utils/__tests__/printDocument.test.ts frontend/src/utils/__tests__/exportHelpers.test.ts
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/utils/__tests__/printDocument.test.ts src/utils/__tests__/exportHelpers.test.ts src/services/__tests__/tokenStore.test.ts src/contexts/__tests__/AuthContext.logoutRaces.test.tsx)
```

Esperado: código 0, once casos nuevos y todas las carreras del hotfix pasan. La prueba de payload literal no crea elementos controlados por el usuario.

```bash
(cd frontend
node -e 'const c=require("./tsconfig.json");const o=c.compilerOptions;o.moduleResolution="node";delete o.allowImportingTsExtensions;require("fs").writeFileSync("tsconfig.interim.json",JSON.stringify(c,null,2))'
npx tsc --noEmit --pretty false -p tsconfig.interim.json
B_TYPES_RC=$?
rm -f tsconfig.interim.json
exit "$B_TYPES_RC"
)
```

Esperado para el typecheck provisional: código 2 mientras subsista la deuda de la última base aceptada (523 diagnósticos en `ac7c95f`), cero diagnósticos nuevos en su lista normalizada y eliminación del archivo temporal. Si A ya sustituyó este paso por el typecheck definitivo, ejecutar `(cd frontend && npm run typecheck)`, con código 0. No usar el fallo de configuración del typecheck antiguo como evidencia de tipos.

- [ ] **Step 5: Commit.**

```bash
git add frontend/src/utils/printDocument.ts frontend/src/utils/exportHelpers.ts frontend/src/utils/authEvents.ts frontend/src/contexts/AuthContext.tsx frontend/src/services/tokenStore.ts frontend/src/utils/__tests__/printDocument.test.ts frontend/src/utils/__tests__/exportHelpers.test.ts
git commit -m "fix(exportación): construye impresión con DOM y sin scripts"
```

Esperado: un commit con esos siete archivos.

### Task 3.2: Conectar el menú de grupos y retirar el destino HTML latente

**Files:** modificar `frontend/src/pages/Groups.tsx`, `frontend/src/hooks/useNotes.ts`, `frontend/src/hooks/useSharedNotes.ts`, `frontend/src/hooks/useUserGroups.ts`; crear `frontend/src/pages/__tests__/Groups.export.test.tsx`.

**Interfaces:**

- Consumes: `exportAsPDF` seguro, `GroupNotesGrid` y el estado del hook actual.
- Produces: la acción PDF real de grupos llama al mismo helper que notas personales y compartidas. Se elimina la rama HTML descargable.

- [ ] **Step 1: Prueba de la conexión real de la página.** Crear `Groups.export.test.tsx`:

```tsx
import { expect, it, jest } from '@jest/globals';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import Groups from '../Groups';
const mockExportAsPDF = jest.fn();
jest.mock('../../utils/exportHelpers', () => ({ exportAsPDF: (...args: unknown[]) => mockExportAsPDF(...args) }));
jest.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));
jest.mock('../../hooks/useUserGroups', () => ({ useUserGroups: () => ({
  userGroups: [{ id: 'g', name: 'Grupo', members: [] }],
  selectedGroup: { id: 'g', name: 'Grupo', members: [] },
  groupNotes: [{ id: 'n', title: '<script>t</script>', content: 'contador = 0', images: [], created_by_username: 'Autor' }],
  loading: false, newUserGroup: { name: '', description: '' },
  newNote: { title: '', content: '', images: [] }, editingNote: {},
}) }));
jest.mock('../../components/UserGroups/GroupNotesGrid', () => ({ __esModule: true, default: (props: { handleExportNote: (format: string, id: string) => void }) =>
  require('react').createElement('button', { onClick: () => props.handleExportNote('pdf', 'n') }, 'PDF de grupo') }));
jest.mock('../../components/UserGroups/UserGroupSidebar', () => () => null);
jest.mock('../../components/UserGroups/CreateGroupNoteForm', () => () => null);
jest.mock('../../components/UserGroups/GroupOfMembersList', () => () => null);
jest.mock('../../components/UserGroups/GroupTabs', () => () => null);
it('el callback entregado por Groups al menú usa impresión segura', () => {
  render(<Groups />);
  fireEvent.click(screen.getByText('PDF de grupo'));
  expect(mockExportAsPDF).toHaveBeenCalledWith('<script>t</script>', 'contador = 0', { author: 'Autor', images: [] });
});
```

- [ ] **Step 2: Rojo.**

```bash
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/pages/__tests__/Groups.export.test.tsx)
```

Esperado: código 1, se ejecuta el único caso y `mockExportAsPDF` no recibe ninguna llamada porque el switch de `Groups` no tiene PDF. Tras el paso 3 pasa 1/1 con título, contenido, autor e imágenes exactos. La fábrica no usa bindings importados ni lee el doble antes de que se inicialice.

- [ ] **Step 3: Código.** Importar `exportAsPDF` en `Groups.tsx`; sustituir el `case 'html'` completo por:

```ts
case 'pdf':
  void exportAsPDF(note.title || 'Sin título', note.content || '', {
    author: note.created_by_username || 'Usuario',
    images: note.images,
  });
  return;
```

Conservar el `case 'txt'`, que usa Blob de texto. En los tres hooks, quitar la propiedad `imageBaseUrl` de las llamadas al helper y su comentario asociado. Las llamadas quedan:

```ts
// useNotes.ts y useSharedNotes.ts, en sus respectivos case 'pdf':
void exportAsPDFHelper(title, content, { images: note.images });
```

```ts
// useUserGroups.ts, en la rama format === 'pdf':
void exportAsPDFHelper(note.title || 'Sin título', note.content || '', {
  author: note.created_by_username || 'Usuario', images: note.images,
});
```

- [ ] **Step 4: Verde y búsqueda de destinos.**

```bash
frontend/node_modules/.bin/prettier --write frontend/src/pages/Groups.tsx frontend/src/hooks/useNotes.ts frontend/src/hooks/useSharedNotes.ts frontend/src/hooks/useUserGroups.ts frontend/src/pages/__tests__/Groups.export.test.tsx
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/pages/__tests__/Groups.export.test.tsx src/utils/__tests__/exportHelpers.test.ts)
rg -n 'document\.write|iframeDoc\.write|dangerouslySetInnerHTML|case .html.' frontend/src --glob '!**/__tests__/**'
```

Esperado: pruebas con código 0; `rg` con código 1 y salida vacía, porque ya no hay destinos HTML arbitrarios. Los métodos DOM de impresión están en `printDocument.ts` y no usan esas APIs.

```bash
(cd frontend
node -e 'const c=require("./tsconfig.json");const o=c.compilerOptions;o.moduleResolution="node";delete o.allowImportingTsExtensions;require("fs").writeFileSync("tsconfig.interim.json",JSON.stringify(c,null,2))'
npx tsc --noEmit --pretty false -p tsconfig.interim.json
B_TYPES_RC=$?
rm -f tsconfig.interim.json
exit "$B_TYPES_RC"
)
```

Esperado para el typecheck provisional: código 2 mientras subsista la deuda de la última base aceptada (523 diagnósticos en `ac7c95f`), cero diagnósticos nuevos en su lista normalizada y eliminación del archivo temporal. Si A ya sustituyó este paso por el typecheck definitivo, ejecutar `(cd frontend && npm run typecheck)`, con código 0. No usar el fallo de configuración del typecheck antiguo como evidencia de tipos.

- [ ] **Step 5: Commit.**

```bash
git add frontend/src/pages/Groups.tsx frontend/src/hooks/useNotes.ts frontend/src/hooks/useSharedNotes.ts frontend/src/hooks/useUserGroups.ts frontend/src/pages/__tests__/Groups.export.test.tsx
git commit -m "fix(grupos): conecta PDF seguro y retira exportación HTML"
```

Esperado: un commit de cinco archivos.

### Task 3.3: Correo con escape por contexto y locales explícitos

**Files:** crear `backend/src/utils/htmlText.ts`, `backend/src/__tests__/emailPrivacy.test.ts`; modificar `backend/src/services/emailService.ts`, `backend/src/templates/emails/reminder.ejs`, `backend/src/templates/emails/reminder.txt.ejs`.

**Interfaces:**

- Consumes: campos expresos de usuario y recordatorio, URL configurada de la aplicación y transporte de correo actual.
- Produces: HTML escapado, texto plano literal y plantillas sin copia de `process.env`. No cambia Gmail ni los reintentos de C.

- [ ] **Step 1: Prueba.** Crear `emailPrivacy.test.ts`:

```ts
import { emailService } from '../services/emailService';
import { pool } from '../database';
import nodemailer from 'nodemailer';
import ejs from 'ejs';
jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
jest.mock('nodemailer', () => ({ createTransport: jest.fn(() => ({ sendMail: jest.fn().mockResolvedValue({}) })) }));
const sender = (nodemailer.createTransport as jest.Mock).mock.results[0].value.sendMail;
it('escapa HTML de reset y mantiene el texto plano', async () => {
  const name = '<img src=x onerror=alert(1)> & "Ana"';
  await emailService.sendPasswordResetEmail('b@example.test', 'a'.repeat(80), name);
  const mail = sender.mock.calls[0][0];
  expect(mail.html).not.toContain('<img src=x');
  expect(mail.html).toContain('&lt;img');
  expect(mail.text).toContain(name);
  expect(mail.html).toContain('/reset-password#token=');
});
it('plantillas reciben únicamente reminder y appUrl', async () => {
  (pool.query as jest.Mock).mockResolvedValue({ rows: [{ email: 'b@example.test', username: '<Ana>&' }] });
  const spy = jest.spyOn(ejs, 'render');
  try {
    await emailService.sendReminderEmail('u', '<Título>&', '<Contenido>&', new Date('2030-01-01T10:00:00Z'));
    for (const call of spy.mock.calls) expect(Object.keys(call[1]!).sort()).toEqual(['appUrl', 'reminder']);
    const mail = sender.mock.calls[sender.mock.calls.length - 1][0];
    expect(mail.html).toContain('&lt;Título&gt;&amp;');
    expect(mail.text).toContain('<Título>&');
    expect(mail.text).not.toContain('&lt;');
    expect(mail.text).toContain('Te recordamos que tienes un recordatorio próximamente:');
    expect(mail.text).toContain('martes, 1 de enero de 2030');
    expect(mail.text).toContain('DESCRIPCIÓN:');
    expect(mail.text).toContain('<Contenido>&');
    expect(mail.text).toContain('Este es un mensaje automático, por favor no respondas a este correo.');
    expect(mail.text).toContain('Tu Aplicación de Recordatorios. Todos los derechos reservados.');
  } finally { spy.mockRestore(); }
});
```

- [ ] **Step 2: Rojo.**

```bash
(cd backend && npm test -- --runInBand src/__tests__/emailPrivacy.test.ts)
```

Esperado: código 1 por nombre interpolado sin escape, local `process` y entidades HTML en texto plano.

- [ ] **Step 3: Implementar.** Crear `htmlText.ts`:

```ts
export function escapeHtml(value: string): string {
  const entities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return value.replace(/[&<>"']/g, char => entities[char]);
}
```

Importar `escapeHtml` y `getAppUrl` en `emailService.ts`. Sustituir los dos objetos de locales de `ejs.render` por:

```ts
{ reminder: reminderData, appUrl: getAppUrl() }
```

En la plantilla HTML, sustituir el href actual por:

```ejs
<a href="<%= appUrl %>/reminders" class="button">Ver Recordatorios</a>
```

Conservar el contenido de `reminder.txt.ejs` (introducción, fecha larga, descripción condicional y pie), cambiando solo el escape y el local de URL. El locale explícito existente `es-ES` se conserva. El archivo completo queda:

```ejs
Recordatorio: <%- reminder.title %>

Hola <%- reminder.username %>,

Te recordamos que tienes un recordatorio próximamente:

RECORDATORIO: <%- reminder.title %>

FECHA: <%- new Date(reminder.dateTime).toLocaleDateString('es-ES', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) %>
<% if (reminder.hasTime) { %>
HORA: <%- new Date(reminder.dateTime).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) %>
<% } %>

<% if (reminder.description && reminder.description.trim()) { %>
DESCRIPCIÓN:
<%- reminder.description %>
<% } %>

Accede a tu cuenta para ver más detalles o actualizar este recordatorio:
<%- appUrl %>/reminders

Este es un mensaje automático, por favor no respondas a este correo.
© <%- new Date().getFullYear() %> Tu Aplicación de Recordatorios. Todos los derechos reservados.
```

`<%-` solo se usa en el archivo de texto; el HTML conserva `<%=`. En `sendPasswordResetEmail`, sustituir únicamente la declaración `htmlContent` por:

```ts
const htmlContent = `<div>
  <h2>Recuperación de contraseña</h2>
  <p>Hola ${escapeHtml(username)},</p>
  <p>Has solicitado restablecer tu contraseña.</p>
  <p><a href="${escapeHtml(resetLink)}">Restablecer contraseña</a></p>
  <p>${escapeHtml(resetLink)}</p>
  <p>Este enlace expirará en 1 hora.</p>
  <p>Si no solicitaste este cambio, puedes ignorar este correo.</p>
</div>`;
```

El cuerpo de texto mantiene `username` y `resetLink` literales. No interpolar nombres en cabeceras; conservar la protección contra CR/LF del correo de contacto. Ninguna prueba usa SMTP real.

- [ ] **Step 4: Verde.**

```bash
frontend/node_modules/.bin/prettier --write backend/src/utils/htmlText.ts backend/src/services/emailService.ts backend/src/__tests__/emailPrivacy.test.ts
(cd backend && npm test -- --runInBand src/__tests__/emailPrivacy.test.ts src/__tests__/emailScheduler.test.ts src/__tests__/password.controller.test.ts)
rg -n 'process\.env|<%-' backend/src/templates/emails/reminder.ejs
```

Esperado: pruebas con código 0; `rg` sale con 1, sin copia del entorno ni salidas sin escape en HTML. Prettier no tiene parser EJS en A1; no añadir exclusiones nuevas ni pasar esos archivos como TypeScript.

- [ ] **Step 5: Commit.**

```bash
git add backend/src/utils/htmlText.ts backend/src/services/emailService.ts backend/src/templates/emails/reminder.ejs backend/src/templates/emails/reminder.txt.ejs backend/src/__tests__/emailPrivacy.test.ts
git commit -m "fix(correo): escapa HTML y limita los datos de las plantillas"
```

Esperado: un commit con cinco archivos.

### Task 3.4: Retirar la lista negra después de cerrar sus destinos

**Files:** modificar `backend/src/validation/schemas/note.schema.ts`, `backend/src/__tests__/validation.test.ts`; crear `backend/src/__tests__/literalNotes.test.ts`.

**Interfaces:**

- Consumes: DOM seguro de las tareas 3.1 y 3.2, correo de 3.3 y pantallas React que muestran título y texto mediante `value` o nodos de texto, según la búsqueda de destinos del paso 4.
- Produces: texto literal aceptado y devuelto intacto por los esquemas, con límites de tamaño y validación de imágenes conservados. No interpreta HTML suministrado por usuarios.

- [ ] **Step 1: Prueba.** `literalNotes.test.ts`:

```ts
import { createNoteSchema, updateNoteSchema } from '../validation/schemas/note.schema';
it.each(['contador = 0', '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', 'onclick = ejemplo', '**texto**'])('conserva %s como texto', content => {
  expect(createNoteSchema.parse({ title: 'Ejemplo', content }).content).toBe(content);
  expect(updateNoteSchema.parse({ content }).content).toBe(content);
});
it('conserva límites de longitud y rutas de imágenes', () => {
  expect(createNoteSchema.safeParse({ title: 'x'.repeat(201) }).success).toBe(false);
  expect(createNoteSchema.safeParse({ title: 'x', content: 'x'.repeat(50001) }).success).toBe(false);
  expect(createNoteSchema.safeParse({ title: 'x', images: ['javascript:alert(1)'] }).success).toBe(false);
});
```

- [ ] **Step 2: Rojo.**

```bash
(cd backend && npm test -- --runInBand src/__tests__/literalNotes.test.ts)
```

Esperado: código 1; falla la aceptación literal de los payloads que detecta la lista negra.

- [ ] **Step 3: Código.** En `note.schema.ts`, eliminar `containsDangerousHTML` y sustituir las declaraciones de título y contenido por:

```ts
const titleSchema = z.string().min(1, 'El título es requerido').max(200, 'El título no puede exceder 200 caracteres');
const contentSchema = z.string().max(50000, 'El contenido no puede exceder 50000 caracteres').optional();
```

Conservar color, imágenes y strict. En `validation.test.ts`, cambiar únicamente los dos casos de rechazo de HTML en título y de `javascript:` en contenido por estos dos casos completos:

```ts
it('conserva HTML literal en el título sin interpretarlo', () => {
  const input = { title: '<script>alert("xss")</script>', content: 'Content' };
  expect(createNoteSchema.parse(input)).toEqual(input);
});
it('conserva ejemplos de enlaces como texto', () => {
  const input = { title: 'Title', content: 'Click <a href="javascript:alert(1)">here</a>' };
  expect(createNoteSchema.parse(input)).toEqual(input);
});
```

Solo en la aceptación del incremento 3, Claude pasa `--allow-missing-tests 'backend: npm run test:ci'` al comparador de la cadena común. Los nombres sustituidos son `should reject title with dangerous HTML` por `conserva HTML literal en el título sin interpretarlo`, y `should reject content with javascript: protocol` por `conserva ejemplos de enlaces como texto`. Ambos pertenecen a `Note Validation Schemas > createNoteSchema`. El cambio de nombre expresa el cambio de contrato aprobado: ya se acepta texto literal y la protección se comprueba en DOM. Se conservan ambos payloads, se añaden las pruebas de renderizado y no disminuye el número de casos. La excepción de nombres se retira tras aceptar este incremento y no se extiende a ninguna otra suite.

Cambiar las pruebas por el contrato aprobado conserva ambos casos y su protección se acredita en DOM, no suprimiendo pruebas. No tocar las validaciones de imágenes ni los controles del hotfix. El procesamiento de listas que ya hace `createNote` permanece; los literales del test no coinciden con sus prefijos de lista y se guardan intactos.

- [ ] **Step 4: Verde y auditoría de destinos.**

```bash
frontend/node_modules/.bin/prettier --write backend/src/validation/schemas/note.schema.ts backend/src/__tests__/validation.test.ts backend/src/__tests__/literalNotes.test.ts
(cd backend && npm test -- --runInBand src/__tests__/literalNotes.test.ts src/__tests__/validation.test.ts src/__tests__/notes.controller.test.ts)
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/utils/__tests__/printDocument.test.ts src/pages/__tests__/Groups.export.test.tsx)
rg -n 'innerHTML|outerHTML|insertAdjacentHTML|dangerouslySetInnerHTML|\.write\(' frontend/src --glob '!**/__tests__/**'
```

Esperado: pruebas con código 0, seis casos nuevos y dos casos adaptados sin reducir recuento; búsqueda sin destinos de inserción HTML. La API de sanitización no usada no se transforma en un nuevo destino. La prueba real de sandbox y CSP se incorpora al gate de A4 antes de publicar B.

- [ ] **Step 5: Commit y aceptación.**

```bash
git add backend/src/validation/schemas/note.schema.ts backend/src/__tests__/validation.test.ts backend/src/__tests__/literalNotes.test.ts
git commit -m "fix(notas): admite texto literal tras cerrar los destinos HTML"
```

Esperado: un commit con tres archivos. Gate común sobre archivo de Git, revisión de Claude y OK de Nix para integrar el incremento 3.

## Incremento 4. zod 4 y contratos de entrada completos

Después de aceptar e integrar el incremento 3:

```bash
git switch -c lavado-b/04-validacion lavado
```

Esperado: rama nueva desde `lavado`, con los incrementos anteriores integrados. Este incremento no activa normalización de identidad, destinatarios por id ni adjuntos nuevos antes de sus migraciones. Valida estrictamente el contrato existente y prepara tipos reutilizables; el incremento 5 sustituye nombres por ids, el 11 sustituye rutas históricas por ids de adjunto y el 14 retira invitaciones por email.

### Task 4.1: Migrar zod y conservar el resultado parseado

**Files:** modificar `backend/package.json`, `backend/package-lock.json`, `backend/src/middleware/validate.ts`, `backend/src/config/env.ts`, `backend/src/validation/schemas/group.schema.ts`, `backend/src/__tests__/middleware.validate.test.ts`, `backend/src/__tests__/validation.test.ts`; crear `backend/src/__tests__/parsedValidation.test.ts`.

**Interfaces:**

- Consumes: esquemas actuales, Express 4 y zod 3.
- Produces: zod `4.1.13` fijado en manifiesto y lockfile; body y params parseados; query tipada almacenada aparte, sin asignar a `req.query`; errores basados en `issues`. La elección de versión es un pin reproducible, no una afirmación de que sea la última disponible.

- [ ] **Step 1: Prueba.** Crear `parsedValidation.test.ts`:

```ts
import { Request, Response } from 'express';
import { z } from 'zod';
import { validate, validateParams, validateQuery, queryInput } from '../middleware/validate';
const res = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });
it('el controlador recibe trim y default, sin modificar contraseña', async () => {
  const schema = z.object({ name: z.string().trim(), role: z.string().default('member'), password: z.string() }).strict();
  const req = { body: { name: ' Grupo ', password: ' pass ' } } as Request;
  const next = jest.fn();
  await validate(schema)(req, res() as unknown as Response, next);
  expect(req.body).toEqual({ name: 'Grupo', role: 'member', password: ' pass ' });
  expect(next).toHaveBeenCalledWith();
});
it('query de solo lectura y params conservan las transformaciones', async () => {
  const query = z.object({ page: z.string().transform(Number) });
  const params = z.object({ id: z.string().trim() });
  const req = { params: { id: ' 1 ' } } as unknown as Request;
  Object.defineProperty(req, 'query', { get: () => ({ page: '2' }) });
  const next = jest.fn();
  await validateQuery(query)(req, res() as unknown as Response, next);
  await validateParams(params)(req, res() as unknown as Response, next);
  expect(queryInput(req, query)).toEqual({ page: 2 });
  expect(req.params).toEqual({ id: '1' });
  expect(next).toHaveBeenCalledTimes(2);
});
it('rechaza arrays de query y claves desconocidas sin copiar sus valores', async () => {
  const req = { query: { q: ['marca', 'marca'] } } as unknown as Request;
  const response = res();
  await validateQuery(z.object({ q: z.string() }).strict())(req, response as unknown as Response, jest.fn());
  expect(response.status).toHaveBeenCalledWith(400);
  expect(JSON.stringify(response.json.mock.calls)).not.toContain('marca');
});
```

- [ ] **Step 2: Rojo.**

```bash
(cd backend && npm test -- --runInBand src/__tests__/parsedValidation.test.ts)
```

Esperado: código 1 por falta de `queryInput`. El primer caso también documenta el defecto actual: se descarta el `trim` y el default.

- [ ] **Step 3: Migración y código.**

```bash
(cd backend && npm install --save-exact zod@4.1.13 --no-audit --no-fund)
(cd backend && npm ls zod --depth=0)
```

Esperado: código 0 y `zod@4.1.13`; el diff del lockfile corresponde a zod y no a una actualización masiva. Si no se puede resolver el pin, detener esta tarea y comunicarlo; no cambiar de versión sin revisar sus tipos y pruebas.

Sustituir `validate.ts` completo:

```ts
import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
const queries = new WeakMap<Request, unknown>();
type Source = 'body' | 'params' | 'query';
const labels = { body: 'Validación fallida', params: 'Parámetros inválidos', query: 'Query inválida' };
function middleware<S extends z.ZodType>(schema: S, source: Source) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = await schema.parseAsync(req[source]);
      if (source === 'body') req.body = parsed;
      else if (source === 'params') req.params = parsed as Request['params'];
      else queries.set(req, parsed);
      next();
    } catch (error) {
      if (error instanceof z.ZodError) {
        const errors = error.issues.map(issue => ({ field: issue.path.join('.'), message: issue.message }));
        res.status(400).json({ error: labels[source], details: errors.map(item => `${item.field}: ${item.message}`).join('\n'), errors });
      } else res.status(500).json({ error: 'Error al validar datos' });
    }
  };
}
export const validate = <S extends z.ZodType>(schema: S) => middleware(schema, 'body');
export const validateParams = <S extends z.ZodType>(schema: S) => middleware(schema, 'params');
export const validateQuery = <S extends z.ZodType>(schema: S) => middleware(schema, 'query');
export function queryInput<S extends z.ZodType>(req: Request, schema: S): z.output<S> {
  if (queries.has(req)) return queries.get(req) as z.output<S>;
  // Las llamadas directas de tests también validan; HTTP ya pasó por el middleware.
  return schema.parse(req.query);
}
export type BodyRequest<S extends z.ZodType> = Request<Request['params'], unknown, z.output<S>>;
```

Aplicar estas sustituciones exactas mediante el comando:

```bash
node <<'NODE'
const fs = require('fs');
for (const file of ['backend/src/config/env.ts', 'backend/src/__tests__/validation.test.ts']) {
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll('result.error.errors', 'result.error.issues'));
}
const test = 'backend/src/__tests__/middleware.validate.test.ts';
fs.writeFileSync(test, fs.readFileSync(test, 'utf8').replaceAll('z.AnyZodObject', 'z.ZodType'));
const file = 'backend/src/validation/schemas/group.schema.ts';
let code = fs.readFileSync(file, 'utf8');
code = code.replaceAll("errorMap: () => ({ message: 'Rol inválido. Debe ser: owner, admin o member' })", "error: 'Rol inválido. Debe ser: owner, admin o member'");
code = code.replaceAll("errorMap: () => ({ message: 'Rol debe ser admin o member (owner solo puede haber uno)' })", "error: 'Rol debe ser admin o member (owner solo puede haber uno)'");
code = code.replaceAll("errorMap: () => ({ message: 'Rol debe ser admin o member (no puedes cambiar owner)' })", "error: 'Rol debe ser admin o member (no puedes cambiar owner)'");
fs.writeFileSync(file, code);
NODE
```

Esperado: código 0. No sustituir `ValidationError.errors` ni el resultado de `validatePasswordStrength`: no son APIs de zod.

- [ ] **Step 4: Verde.**

```bash
frontend/node_modules/.bin/prettier --write backend/package.json backend/src/middleware/validate.ts backend/src/config/env.ts backend/src/validation/schemas/group.schema.ts backend/src/__tests__/middleware.validate.test.ts backend/src/__tests__/validation.test.ts backend/src/__tests__/parsedValidation.test.ts
(cd backend && npm test -- --runInBand src/__tests__/parsedValidation.test.ts src/__tests__/middleware.validate.test.ts src/__tests__/validation.test.ts src/__tests__/config.env.test.ts src/__tests__/auth.routes.test.ts src/__tests__/reminder.routes.test.ts)
(cd backend && npm run typecheck)
```

Esperado: tests con código 0, tres nuevos; el typecheck no introduce errores respecto a la línea base. El código de salida por sí solo no acredita esto: el gate común compara la lista normalizada de diagnósticos. No relajar `strict`.

- [ ] **Step 5: Commit.**

```bash
git add backend/package.json backend/package-lock.json backend/src/middleware/validate.ts backend/src/config/env.ts backend/src/validation/schemas/group.schema.ts backend/src/__tests__/middleware.validate.test.ts backend/src/__tests__/validation.test.ts backend/src/__tests__/parsedValidation.test.ts
git commit -m "refactor(validación): migra a zod 4 y conserva valores parseados"
```

Esperado: un commit con esos ocho archivos.

### Task 4.2: Esquemas cerrados de escrituras, parámetros y query

**Files:** crear `backend/src/validation/schemas/operations.schema.ts`, `backend/src/__tests__/operations.schema.test.ts`; modificar `backend/src/validation/schemas/group.schema.ts`, `backend/src/validation/schemas/reminder.schema.ts`, `backend/src/validation/schemas/user.schema.ts`, `backend/src/validation/schemas/note.schema.ts`.

**Interfaces:**

- Consumes: esquema actual, UUID de usuarios/notas/grupos colaborativos, id entero de agrupación personal, campos reales enviados por el frontend.
- Produces: esquemas estrictos y tipos inferidos para todas las escrituras hoy sin contrato; cuerpo de compartición limitado, parámetros repetidos rechazados, sin coerción de strings a booleanos ni contraseñas recortadas. Las rutas de imágenes heredadas son solo un contrato transitorio de entrada.

- [ ] **Step 1: Crear `operations.schema.test.ts`.**

```ts
import * as s from '../validation/schemas/operations.schema';
import { requestResetSchema, loginSchema } from '../validation/schemas/user.schema';
import { createGroupSchema } from '../validation/schemas/group.schema';
import { createReminderSchema, updateReminderStatusSchema } from '../validation/schemas/reminder.schema';
import { moveNoteToGroupSchema } from '../validation/schemas/note.schema';
import { getGroupNoteImageUrl } from '../utils/urlHelpers';
const id = '550e8400-e29b-41d4-a716-446655440000';
it.each([
  [s.sharedEditBody, { images: [] }],
  [s.sharedEditBody, { title: 'x', user_id: id }],
  [s.shareBody, { noteId: id, username: 'ana', canEdit: 'false' }],
  [s.settingsBody, { notifications_enabled: 'false' }],
  [s.personalCreateBody, { name: 'x', noteIds: [id, id] }],
  [s.personalIdParams, { id }],
  [s.imageParams, { noteId: id, imageIndex: '-1' }],
  [s.notesQuery, { page: ['1', '2'] }],
  [s.notesQuery, { page: 'abc' }],
  [s.notesQuery, { limit: 'abc' }],
  [s.notesQuery, { page: '1.5' }],
  [s.notesQuery, { limit: '1.5' }],
  [s.notesQuery, { page: '' }],
  [s.notesQuery, { limit: '' }],
  [s.notesQuery, { page: '5abc' }],
  [s.notesQuery, { limit: '5abc' }],
  [s.notesQuery, { page: ' 5' }],
  [s.notesQuery, { limit: ' 5' }],
  [s.notesQuery, { limit: ['1', '2'] }],
  [s.notesQuery, { unknown: '1' }],
  [s.notesQuery, { paginate: 'yes' }],
  [s.notesQuery, { paginate: ['true', 'false'] }],
  [s.searchUsersQuery, { query: ['ana', 'bea'] }],
] as const)('rechaza entrada fuera de contrato %#', (schema, input) => {
  expect(schema.safeParse(input).success).toBe(false);
});
it.each([
  [{ page: '0', limit: '0' }, { page: 1, limit: 50, paginate: true }],
  [{ page: '1000001', limit: '500' }, { page: 1000000, limit: 100, paginate: true }],
  [{ page: '-2', limit: '-5' }, { page: 1, limit: 1, paginate: true }],
])('conserva el recorte de paginación PB-20 %#', (input, expected) => {
  expect(s.notesQuery.parse(input)).toEqual(expected);
});
it('aplica defaults, trim y falsos explícitos', () => {
  expect(s.shareBody.parse({ noteId: id, username: 'ana' })).toMatchObject({ canEdit: false, includeImages: true });
  expect(s.personalCreateBody.parse({ name: ' Grupo ' })).toMatchObject({ name: 'Grupo', noteIds: [] });
  expect(s.settingsBody.parse({ notifications_enabled: false })).toEqual({ notifications_enabled: false });
  expect(s.notesQuery.parse({})).toEqual({ page: 1, limit: 50, paginate: true });
});
it('rechaza grupo vacío después del trim y conserva contraseña antigua', () => {
  expect(createGroupSchema.safeParse({ name: '   ' }).success).toBe(false);
  expect(loginSchema.parse({ email: 'a@example.test', password: ' abc ' }).password).toBe(' abc ');
});
it('valida una imagen absoluta sin alterar lo que se guarda', () => {
  const image = getGroupNoteImageUrl('persistida.png');
  expect(s.groupNoteCreateBody.parse({ title: 'Nota', images: [image] }).images).toEqual([image]);
  expect(s.groupNoteUpdateBody.parse({ images: [image] }).images).toEqual([image]);
  expect(s.groupNoteCreateBody.safeParse({ title: 'Nota', images: ['https://origen-antiguo.test/uploads/group-note-images/persistida.png'] }).success).toBe(false);
});
it('trim precede al mínimo y los tres contratos restantes rechazan claves extras', () => {
  expect(createReminderSchema.safeParse({ title: '   ', dateTime: '2099-01-01T10:00:00Z' }).success).toBe(false);
  expect(requestResetSchema.safeParse({ email: 'a@example.test', admin: true }).success).toBe(false);
  expect(updateReminderStatusSchema.safeParse({ statusId: 2, admin: true }).success).toBe(false);
  expect(moveNoteToGroupSchema.safeParse({ groupId: id, admin: true }).success).toBe(false);
});
```

- [ ] **Step 2: Rojo.**

```bash
(cd backend && npm test -- --runInBand src/__tests__/operations.schema.test.ts)
```

Esperado: código 1, falta el módulo y el esquema de grupo actual acepta espacios después del `min`.

- [ ] **Step 3: Crear `operations.schema.ts`.**

```ts
import { z } from 'zod';
import { getBaseServerUrl, getAppUrl2 } from '../../utils/urlHelpers';
const uuid = z.string().uuid();
const positiveId = z.string().regex(/^[1-9]\d*$/).refine(value => Number.isSafeInteger(Number(value)));
const personalId = z.union([z.number().int().positive().max(Number.MAX_SAFE_INTEGER), positiveId.transform(Number)]);
const title = z.string().min(1).max(200);
const content = z.string().max(50000);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const username = z.string().min(3).max(50).regex(/^[a-zA-Z0-9_-]+$/);
const noteIds = z.array(uuid).max(1000).refine(ids => new Set(ids).size === ids.length, 'Ids duplicados');
const image = z.string().max(500).refine(value => {
  try {
    if (/[\\%"'<>\s]/.test(value) || value.includes('..') || value.startsWith('//')) throw new Error();
    const base = new URL(getBaseServerUrl());
    const url = new URL(value, base);
    const origins = new Set([base.origin, new URL(getAppUrl2()).origin]);
    if (!origins.has(url.origin) || url.username || url.password || url.search || url.hash ||
        !/^\/(?:note-images|uploads\/note-images|uploads\/group-note-images)\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(url.pathname)) throw new Error();
    return true;
  } catch {
    return false;
  }
}, 'Imagen no permitida');
const images = z.array(image).max(10);
const nonempty = (data: object) => Object.keys(data).length > 0;
export const emptyBody = z.object({}).strict();
export const idParams = z.object({ id: uuid }).strict();
export const personalIdParams = z.object({ id: positiveId }).strict();
export const memberParams = z.object({ id: uuid, userId: uuid }).strict();
export const groupNoteParams = z.object({ id: uuid, noteId: uuid }).strict();
export const imageParams = z.object({ noteId: uuid, imageIndex: z.string().regex(/^[0-9]$/) }).strict();
export const personalNoteParams = z.object({ groupId: positiveId, noteId: uuid }).strict();
export const sharedEditBody = z.object({ title: title.optional(), content: content.optional() }).strict().refine(nonempty, 'No hay campos para actualizar');
export const shareBody = z.object({ noteId: uuid, username, canEdit: z.boolean().default(false), includeImages: z.boolean().default(true) }).strict();
export const sharePermissionsBody = z.object({ username, canEdit: z.boolean().optional(), includeImages: z.boolean().optional() }).strict()
  .refine(data => data.canEdit !== undefined || data.includeImages !== undefined, 'Faltan permisos');
export const groupNoteCreateBody = z.object({ title, content: content.optional(), images: images.default([]) }).strict();
export const groupNoteUpdateBody = z.object({ title: title.optional(), content: content.optional(), color: color.optional(), images: images.optional() }).strict().refine(nonempty, 'No hay campos para actualizar');
export const personalCreateBody = z.object({ name: z.string().trim().min(1).max(100), color: color.default('#ffc600'), noteIds: noteIds.default([]) }).strict();
export const personalUpdateBody = z.object({ name: z.string().trim().min(1).max(100), color }).strict();
export const personalAddBody = z.object({ groupId: personalId, noteId: uuid }).strict();
export const personalReorderBody = z.object({ groupIds: z.array(personalId).min(1).max(1000).refine(ids => new Set(ids).size === ids.length, 'Ids duplicados') }).strict();
export const settingsBody = z.object({ theme: z.enum(['light', 'dark']).optional(), notifications_enabled: z.boolean().optional(), language: z.enum(['es', 'en']).optional() }).strict().refine(nonempty, 'No hay ajustes');
export const deleteAccountBody = z.object({ password: z.string().min(1) }).strict();
export const sortBody = z.object({ sortType: z.enum(['date', 'title', 'pinned']), sortDirection: z.enum(['asc', 'desc']) }).strict();
export const contactBody = z.object({ name: z.string().trim().min(1).max(100), email: z.string().email().max(200), message: z.string().min(1).max(2000) }).strict();
const queryInteger = (fallback: number, maximum: number) => z.string().regex(/^-?\d+$/).default(String(fallback)).transform(value => Math.min(maximum, Math.max(1, Number.parseInt(value, 10) || fallback)));
export const notesQuery = z.object({ page: queryInteger(1, 1000000), limit: queryInteger(50, 100), paginate: z.enum(['true', 'false']).default('true').transform(value => value === 'true') }).strict();
export const searchUsersQuery = z.object({ query: z.string().trim().min(2).max(50) }).strict();
export const searchGroupUsersQuery = z.object({ q: z.string().trim().min(2).max(50) }).strict();
const dateString = z.string().refine(value => Number.isFinite(Date.parse(value)), 'Fecha inválida');
export const reminderRangeQuery = z.object({ startDate: dateString, endDate: dateString }).strict().refine(value => Date.parse(value.endDate) > Date.parse(value.startDate), 'Rango inválido');
export const reminderSearchQuery = z.object({ query: z.string().trim().min(1).max(200), startDate: dateString.optional(), endDate: dateString.optional() }).strict();
export type SharedEditInput = z.output<typeof sharedEditBody>;
export type GroupNoteInput = z.output<typeof groupNoteCreateBody>;
export type PersonalCreateInput = z.output<typeof personalCreateBody>;
```

`attachmentParams` se define y prueba en el incremento 11, cuando exista la ruta que lo consume; no se añade aquí un esquema sin uso. La validación de imágenes conserva exactamente el valor enviado, incluidas las URLs absolutas del origen configurado. No normaliza el almacenamiento: `isGroupNoteImageUrl` y sus borrados siguen recibiendo el prefijo absoluto hasta el incremento 11. Se elige esta compatibilidad para no ampliar el cambio a todos los consumidores y a la visualización histórica. Los nombres se sustituyen por `recipientUserId` solo al integrar identidad en el 5. Un esquema de destinatario correcto no concede permisos.

Sustituir `groupNameSchema` en `group.schema.ts` por:

```ts
const groupNameSchema = z.string().trim()
  .min(1, 'El nombre del grupo es requerido')
  .max(100, 'El nombre del grupo no puede exceder 100 caracteres');
```

Sustituir `titleSchema` y `updateReminderStatusSchema` en `reminder.schema.ts` por:

```ts
const titleSchema = z.string().trim()
  .min(1, 'El título es requerido')
  .max(200, 'El título no puede exceder 200 caracteres');
export const updateReminderStatusSchema = z.object({
  statusId: z.number().int()
    .min(1, 'Status ID debe ser 1, 2 o 3')
    .max(3, 'Status ID debe ser 1, 2 o 3'),
}).strict();
```

Sustituir `requestResetSchema` en `user.schema.ts` por:

```ts
export const requestResetSchema = z.object({ email: emailSchema }).strict();
```

Sustituir `moveNoteToGroupSchema` en `note.schema.ts` por:

```ts
export const moveNoteToGroupSchema = z.object({
  groupId: z.string().uuid('ID de grupo inválido'),
}).strict();
```

No se recorta texto de nota ni contraseñas. Sustituir `shareNoteSchema` obsoleto (email) por un reexport del contrato vigente:

```ts
export { shareBody as shareNoteSchema } from './operations.schema';
```

Para conservar su tipo, sustituir `ShareNoteInput` por:

```ts
export type ShareNoteInput = z.output<typeof import('./operations.schema').shareBody>;
```

No activar simultáneamente el esquema viejo por email y el nuevo por nombre. `inviteByEmailSchema` permanece hasta el incremento 14, donde se retira la ruta completa según la decisión aprobada.

- [ ] **Step 4: Verde.**

```bash
frontend/node_modules/.bin/prettier --write backend/src/validation/schemas/operations.schema.ts backend/src/__tests__/operations.schema.test.ts backend/src/validation/schemas/group.schema.ts backend/src/validation/schemas/reminder.schema.ts backend/src/validation/schemas/user.schema.ts backend/src/validation/schemas/note.schema.ts
(cd backend && npm test -- --runInBand src/__tests__/operations.schema.test.ts src/__tests__/validation.test.ts src/__tests__/literalNotes.test.ts)
```

Esperado: código 0, treinta casos nuevos; se conserva aceptación de login antiguo y rechazo de nuevas contraseñas débiles.

- [ ] **Step 5: Commit.**

```bash
git add backend/src/validation/schemas/operations.schema.ts backend/src/__tests__/operations.schema.test.ts backend/src/validation/schemas/group.schema.ts backend/src/validation/schemas/reminder.schema.ts backend/src/validation/schemas/user.schema.ts backend/src/validation/schemas/note.schema.ts
git commit -m "feat(validación): define contratos estrictos para las operaciones"
```

Esperado: un commit con seis archivos.

### Task 4.3: Conectar contratos a rutas y consumidores

**Files:** modificar también `backend/src/middleware/validate.ts` y `backend/src/middleware/upload.ts`; modificar `backend/src/routes/noteRoutes.ts`, `noteGroupRoutes.ts`, `userGroupsRoutes.ts`, `accountRoutes.ts`, `reminderRoutes.ts`, `contact.ts`; modificar `backend/src/controllers/note/NoteCrudController.ts`, `note/NoteSharingController.ts`, `note/NoteGroupController.ts`, `usergroup/GroupNoteController.ts`, `usergroup/GroupMemberController.ts`, `usergroup/UserGroupCrudController.ts`, `accountController.ts`, `reminderController.ts`, `auth.controller.ts`, `passwordController.ts`; modificar `backend/src/__tests__/reminder.routes.test.ts`, `backend/src/__tests__/app.uploads.test.ts`, `frontend/src/services/accountService.ts`, `frontend/src/services/api.ts`; crear `backend/src/__tests__/writeContracts.routes.test.ts`. Los nombres de rutas y controladores abreviados en esta lista son relativos a sus respectivos directorios.

**Interfaces:**

- Consumes: esquemas de 4.2, validadores de 4.1 y autenticación actual.
- Produces: rechazo antes del controlador de ids, campos protegidos, tipos y query repetida; controladores con tipos de body inferidos y consumidores de query parseada. Los defaults falsos sobreviven hasta SQL.

Cambios visibles del contrato: ids mal formados, cuerpos con claves desconocidas, booleanos string, búsquedas vacías y query repetida responden 400 antes del SQL; algunos antes acababan en 500 o se ignoraban. `page` y `limit` conservan el recorte de PB-20: solo aceptan strings que cumplan `/^-?\d+$/`, ausentes usan el default, y aplican `min(max, max(1, parseInt(v, 10) || fallback))`, con fallback 1 y máximo 1000000 para page y fallback 50 y máximo 100 para limit. Así, `page=0` o `page=-2` dan 1, `limit=0` da 50, `limit=-5` da 1, `limit=101` o `limit=500` dan 100 y `page=1000001` da 1000000. Los valores mal formados (vacíos, decimales, letras, `5abc` o espacios iniciales), claves repetidas o desconocidas y paginate distinto de `true` o `false` devuelven 400 antes de SQL. Los límites de nombre/contacto también producen 400 en lugar de recortar en correo. Una URL absoluta histórica de otro origen no puede reenviarse en `images` al crear o editar: devuelve 400; las notas ya guardadas no se migran ni se borran, y editar solo título/contenido sin enviar `images` sigue disponible. El frontend debe mostrar el error de validación que ya maneja. Las URLs del origen configurado se conservan byte por byte hasta el incremento 11.

- [ ] **Step 1: Crear `writeContracts.routes.test.ts`.** Se montan routers reales; se simulan autenticación y pool, sin anunciar esto como integración PostgreSQL.

```ts
import express from 'express';
import request from 'supertest';
import fs from 'fs';
import path from 'path';
import { getGroupNoteImageUrl } from '../utils/urlHelpers';
import { pool } from '../database';
import notes from '../routes/noteRoutes';
import groups from '../routes/noteGroupRoutes';
import account from '../routes/accountRoutes';
import userGroups from '../routes/userGroupsRoutes';
import { errorHandler } from '../middleware/errorHandler';
jest.mock('../database', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../middleware/auth', () => ({ authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
  req.user = { id: '550e8400-e29b-41d4-a716-446655440000', email: 'a@example.test' }; next();
} }));
jest.mock('../middleware/upload', () => ({
  ...jest.requireActual('../middleware/upload'),
  upload: { single: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next() },
  profileImageUpload: { single: () => (_req: express.Request, _res: express.Response, next: express.NextFunction) => next() },
  handleMulterError: (_req: express.Request, _res: express.Response, next: express.NextFunction) => next(),
}));
const id = '550e8400-e29b-41d4-a716-446655440000';
const app = express();
app.use(express.json());
app.use('/notes', notes);
app.use('/groups', groups);
app.use('/account', account);
app.use('/user-groups', userGroups);
app.use(errorHandler);
beforeEach(() => {
  (pool.query as jest.Mock).mockReset().mockResolvedValue({ rows: [{ role: 'member' }] });
  (pool.connect as jest.Mock).mockReset().mockResolvedValue({
    query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
    release: jest.fn(),
  });
});
it.each([
  ['put', `/notes/shared-notes/${id}`, { title: 'x', images: [] }],
  ['post', '/notes/share', { noteId: id, username: 'ana', canEdit: 'false' }],
  ['put', '/account/settings', { notifications_enabled: 'false' }],
  ['post', '/groups/add-note', { groupId: id, noteId: id }],
  ['put', '/groups/reorder', { groupIds: ['1', '1'] }],
  ['put', `/user-groups/${id}/notes/${id}`, { user_id: id }],
  ['put', `/user-groups/${id}/members/${id}/role`, { role: 'owner' }],
] as const)('rechaza %s %s antes de una escritura', async (method, path, body) => {
  const result = await request(app)[method](path).send(body);
  expect(result.status).toBe(400);
  expect((pool.query as jest.Mock).mock.calls.some(([sql]) => /INSERT|UPDATE|DELETE/.test(sql))).toBe(false);
  expect(pool.connect).not.toHaveBeenCalled();
});
it('rechaza parámetros y query repetida antes de SQL', async () => {
  expect((await request(app).put('/notes/id-invalido').send({ title: 'x' })).status).toBe(400);
  expect((await request(app).get('/notes?page=1&page=2')).status).toBe(400);
  expect(pool.query).not.toHaveBeenCalled();
});
it('false llega a la inserción de ajustes', async () => {
  (pool.query as jest.Mock).mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ notifications_enabled: false }] });
  const result = await request(app).put('/account/settings').send({ notifications_enabled: false });
  expect(result.status).toBe(200);
  expect((pool.query as jest.Mock).mock.calls[1][1]).toEqual([id, 'dark', false, 'es']);
});
it('la imagen guardada por el contrato sigue llegando a unlink al borrar la nota', async () => {
  const image = getGroupNoteImageUrl('persistida.png');
  const noteId = '550e8400-e29b-41d4-a716-446655440001';
  let storedImages: string[] = [];
  const unlink = jest.spyOn(fs.promises, 'unlink').mockResolvedValue(undefined);
  (pool.query as jest.Mock).mockImplementation(async (sql: string, values: unknown[] = []) => {
    if (sql.includes('FROM group_members')) return { rows: [{ role: 'member', is_member: true }], rowCount: 1 };
    if (sql.includes('INSERT INTO group_notes')) {
      storedImages = values[4] as string[];
      return { rows: [{ id: noteId, user_id: id, group_id: id, images: storedImages }] };
    }
    if (sql.includes('SELECT username')) return { rows: [{ username: 'Ana' }] };
    if (sql.includes('SELECT images')) return { rows: [{ images: storedImages }] };
    if (sql.includes('SELECT user_id')) return { rows: [{ user_id: id }] };
    return { rows: [], rowCount: 1 };
  });
  try {
    const created = await request(app).post(`/user-groups/${id}/notes`).send({ title: 'Imagen', images: [image] });
    expect(created.status).toBe(201);
    expect(storedImages).toEqual([image]);
    expect((await request(app).delete(`/user-groups/${id}/notes/${noteId}`)).status).toBe(200);
    expect(unlink).toHaveBeenCalledTimes(1);
    expect(unlink).toHaveBeenCalledWith(path.join(__dirname, '..', 'uploads', 'group-note-images', 'persistida.png'));
  } finally { unlink.mockRestore(); }
});
it.each([
  ['page=0', 50, 0],
  ['limit=0', 50, 0],
  ['limit=101', 100, 0],
  ['page=1000001', 50, 49999950],
  ['page=0&limit=0', 50, 0],
  ['page=1000001&limit=500', 100, 99999900],
  ['page=-2&limit=-5', 1, 0],
] as const)('recorta la paginación PB-20: %s', async (query, limit, offset) => {
  (pool.query as jest.Mock).mockReset()
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ count: '0' }] })
    .mockResolvedValueOnce({ rows: [] });
  expect((await request(app).get('/notes?' + query)).status).toBe(200);
  expect(pool.query).toHaveBeenCalledTimes(3);
  expect(pool.query).toHaveBeenNthCalledWith(3, expect.stringContaining('LIMIT $2 OFFSET $3'), [id, limit, offset]);
});
it.each([
  'page=abc', 'limit=abc', 'page=1.5', 'limit=1.5', 'page=', 'limit=',
  'page=5abc', 'limit=5abc', 'page=%205', 'limit=%205',
  'limit=1&limit=2', 'unknown=1', 'paginate=yes', 'paginate=true&paginate=false',
])('rechaza query mal formada antes de SQL: %s', async query => {
  expect((await request(app).get('/notes?' + query)).status).toBe(400);
  expect(pool.query).not.toHaveBeenCalled();
});
it('rechaza la URL histórica de otro origen antes de escribir', async () => {
  const response = await request(app).put(`/user-groups/${id}/notes/${id}`).send({ images: ['https://origen-antiguo.test/uploads/group-note-images/foto.png'] });
  expect(response.status).toBe(400);
  expect((pool.query as jest.Mock).mock.calls.some(([sql]) => /INSERT|UPDATE|DELETE/.test(sql))).toBe(false);
});
```

- [ ] **Step 2: Rojo.**

```bash
(cd backend && npm test -- --runInBand src/__tests__/writeContracts.routes.test.ts)
```

Esperado: código 1 por aserciones de contrato; rutas sin esquema llegan al pool y `false` se convierte en `true` al crear ajustes. La prueba de imagen detecta además el path incorrecto que actualmente recibe unlink para una URL absoluta. El cliente simulado responde a BEGIN, consultas y ROLLBACK, así que la ejecución roja termina sin `--forceExit` ni promesas colgadas.

- [ ] **Step 3: Insertar validación mediante el siguiente comando.** Mantiene el orden de rutas, rate limiters existentes y autenticación. Los nuevos validadores de parámetros se ejecutan antes de Multer; el body vacío de multipart se valida después de él. Ningún código recibe `req.query` reasignado.

```bash
node <<'NODE'
const fs = require('fs');
const ts = require('./backend/node_modules/typescript');
// Cada entrada contiene params, body y query; null significa conservar el contrato existente.
const contracts = {
  noteRoutes: {
    'get /': [null, null, 'notesQuery'],
    'put /:id': ['idParams'], 'delete /:id': ['idParams', 'emptyBody'],
    'patch /:id/pin': ['idParams', 'emptyBody'], 'patch /:id/mark': ['idParams', 'emptyBody'],
    'post /unmark-all': [null, 'emptyBody'], 'post /share': [null, 'shareBody'],
    'put /:id/share-permissions': ['idParams', 'sharePermissionsBody'],
    'put /shared-notes/:id': ['idParams', 'sharedEditBody'],
    'post /trash/:id/restore': ['idParams', 'emptyBody'],
    'delete /trash/empty': [null, 'emptyBody'],
    'get /users': [null, null, 'searchUsersQuery'],
    'post /sort-preferences': [null, 'sortBody'],
    'post /upload-image': [null, 'emptyBody'],
  },
  noteGroupRoutes: {
    'put /reorder': [null, 'personalReorderBody'], 'post /add-note': [null, 'personalAddBody'],
    'post /': [null, 'personalCreateBody'], 'put /:id': ['personalIdParams', 'personalUpdateBody'],
    'delete /:id': ['personalIdParams', 'emptyBody'],
    'delete /notes/:noteId/images/:imageIndex': ['imageParams', 'emptyBody'],
    'delete /:groupId/notes/:noteId': ['personalNoteParams', 'emptyBody'],
  },
  userGroupsRoutes: {
    'get /:id': ['idParams'], 'put /:id': ['idParams'], 'delete /:id': ['idParams', 'emptyBody'],
    'put /:id/rename': ['idParams'], 'put /:id/description': ['idParams'],
    'get /:id/members': ['idParams'], 'post /:id/members': ['idParams'],
    'delete /:id/members/:userId': ['memberParams', 'emptyBody'],
    'put /:id/members/:userId/role': ['memberParams'],
    'get /:id/notes': ['idParams'], 'post /:id/notes': ['idParams', 'groupNoteCreateBody'],
    'get /:id/notes/:noteId': ['groupNoteParams'],
    'put /:id/notes/:noteId': ['groupNoteParams', 'groupNoteUpdateBody'],
    'delete /:id/notes/:noteId': ['groupNoteParams', 'emptyBody'],
    'patch /:id/notes/:noteId/pin': ['groupNoteParams', 'emptyBody'],
    'post /:id/notes/upload-image': ['idParams', 'emptyBody'],
    'post /:id/invite': ['idParams'], 'post /:id/leave': ['idParams', 'emptyBody'],
    'post /:id/transfer-ownership': ['idParams'],
    'get /:id/search-users': ['idParams', null, 'searchGroupUsersQuery'],
  },
  accountRoutes: { 'delete /delete': [null, 'deleteAccountBody'], 'put /settings': [null, 'settingsBody'], 'post /upload-profile-image': [null, 'emptyBody'] },
  reminderRoutes: {
    'get /': [null, null, 'reminderRangeQuery'],
    'get /search': [null, null, 'reminderSearchQuery'],
    'put /:id': ['idParams'], 'patch /:id/status': ['idParams'], 'delete /:id': ['idParams', 'emptyBody'],
  },
  contact: { 'post /': [null, 'contactBody'] },
};
for (const [name, table] of Object.entries(contracts)) {
  const file = `backend/src/routes/${name}.ts`;
  const source = fs.readFileSync(file, 'utf8');
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const edits = [];
  const seen = new Set();
  function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
        node.expression.expression.getText(tree) === 'router' && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
      const key = `${node.expression.name.text} ${node.arguments[0].text}`;
      if (table[key]) {
        const [params, body, query] = table[key];
        const args = node.arguments.map(arg => arg.getText(tree));
        const before = [];
        if (params) before.push(`checkParams(op.${params})`);
        if (query) before.push(`checkQuery(op.${query})`);
        const rest = args.slice(1);
        if (body) {
          const upload = rest.findIndex(arg => arg.includes('.single('));
          if (upload >= 0) {
            let at = upload + 1;
            if (rest[at] === 'handleMulterError') at++;
            rest.splice(at, 0, `checkBody(op.${body})`);
          } else {
            const at = rest.findIndex(arg => !/Limiter$/.test(arg));
            rest.splice(at < 0 ? rest.length : at, 0, `checkBody(op.${body})`);
          }
        }
        edits.push([node.getStart(tree), node.end, `${node.expression.getText(tree)}(${[args[0], ...before, ...rest].join(', ')})`]);
        seen.add(key);
        return;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  for (const key of Object.keys(table)) if (!seen.has(key)) throw new Error(`Ruta ausente: ${name} ${key}`);
  let code = source;
  for (const [start, end, value] of edits.sort((a, b) => b[0] - a[0])) code = code.slice(0, start) + value + code.slice(end);
  code = "import * as op from '../validation/schemas/operations.schema';\nimport { validate as checkBody, validateParams as checkParams, validateQuery as checkQuery } from '../middleware/validate';\n" + code;
  // Eliminar imports individuales no usados para no introducir avisos nuevos.
  for (const symbol of ['checkBody', 'checkParams', 'checkQuery']) {
    if ((code.match(new RegExp(`\\b${symbol}\\b`, 'g')) || []).length === 1) {
      code = code.replace(new RegExp(`(?:validate(?:Params|Query)? as ${symbol},? ?|,? ?validate(?:Params|Query)? as ${symbol})`), '');
    }
  }
  fs.writeFileSync(file, code);
}
NODE
```

Esperado: código 0; si una ruta cambió al integrar A, el comando falla con su nombre y se revisa el contrato sobre esa nueva base. No se ignoran rutas no encontradas. En `userGroupsRoutes`, el middleware de pertenencia de 1.2 usa `id` antes de los validadores de cada ruta; añadir validación del id en ese montaje, sustituyéndolo por:

```ts
router.use('/:id/notes', checkParams(op.idParams), requireGroupMember);
```

Para el resto de rutas, Express ya ha extraído los parámetros al llamar a `checkParams`. `preventOwnerExit` queda después de la validación de parámetros y antes del controlador.

La regresión de imagen usa `isGroupNoteImageUrl`, `deleteImage` y `safeDeleteFile` reales; solo simula el último `unlink`. Revela un desacople anterior en `upload.ts:117`: una URL absoluta se trataba como path relativo. Corregir únicamente su conversión al directorio de grupo, sin cambiar la cadena almacenada ni los helpers de URL ni el frontend. Sustituir el import de `safeDeleteFile` y añadir el de URL:

```ts
import { safeDeleteFile, isSafeFilename } from '../utils/pathHelpers';
import { isGroupNoteImageUrl, extractGroupNoteImageFilename } from '../utils/urlHelpers';
```

En `deleteImage`, sustituir únicamente la declaración `const relativePath` por:

```ts
let relativePath = imageUrl.startsWith('/') ? imageUrl.slice(1) : imageUrl;
if (isGroupNoteImageUrl(imageUrl)) {
  const filename = extractGroupNoteImageFilename(imageUrl);
  if (!filename || !isSafeFilename(filename)) return;
  relativePath = `group-note-images/${filename}`;
}
```

Conservar `safeDeleteFile(relativePath, UPLOADS_DIR)` y los logs ya corregidos en 2.1. Si A2 ha centralizado `UPLOADS_DIR`, la aserción de `unlink` importa esa constante en lugar de duplicar la raíz anterior; el fichero esperado sigue siendo `path.join(UPLOADS_DIR, 'group-note-images', 'persistida.png')`. La prueba falla tanto si se vuelve a guardar solo `url.pathname` como si se pierde el borrado físico. La autorización privada de medios y el cambio general de representación siguen en el incremento 11.

Actualizar los consumidores de query. Importar `queryInput` y el esquema correspondiente en cada controlador. Sustituir en `NoteCrudController.getNotes` el bloque desde `const page` hasta `const paginate` por:

```ts
const { page, limit, paginate } = queryInput(req, notesQuery);
const offset = (page - 1) * limit;
```

En `NoteSharingController.searchUsers`, sustituir la obtención de query por:

```ts
const { query } = queryInput(req, searchUsersQuery);
```

En `GroupMemberController.searchUsers`:

```ts
const { q: query } = queryInput(req, searchGroupUsersQuery);
```

En `reminderController.getReminders`, sustituir las dos construcciones de fecha:

```ts
const range = queryInput(req, reminderRangeQuery);
const startDate = new Date(range.startDate);
const endDate = new Date(range.endDate);
```

En `reminderController.searchReminders`:

```ts
const { query, startDate, endDate } = queryInput(req, reminderSearchQuery);
```

Conservar los checks de autorización. Para que las llamadas directas de tests inválidos mantengan un 400, en `queryInput` importar `BadRequestError` y sustituir su último `return schema.parse(req.query)` por:

```ts
const parsed = schema.safeParse(req.query);
if (!parsed.success) throw new BadRequestError('Parámetros de consulta inválidos');
return parsed.data;
```

En `accountController.updateUserSettings`, sustituir los defaults de la inserción por:

```ts
[userId, theme ?? 'dark', notifications_enabled ?? true, language ?? 'es']
```

En `accountService.updateUserSettings` y `userService.updateUserSettings` de `api.ts`, sustituir la llamada PUT por:

```ts
const response = await api.put('/account/settings', {
  theme: settings.theme,
  notifications_enabled: settings.notifications_enabled,
  language: settings.language,
});
```

Los ajustes de presentación que solo guarda el frontend permanecen en su contexto/localStorage; no se envían como campos desconocidos que el backend ya ignoraba. No se añaden columnas de ajustes ni se repara su duplicación, que corresponde a C.

Tipar los parámetros `req` de las escrituras mediante este comando. Solo cambia anotaciones de TypeScript; el valor se parsea realmente en el middleware anterior. El mapa identifica método, módulo de esquema y exportación, y falla si falta un método.

```bash
node <<'NODE'
const fs = require('fs');
const ts = require('./backend/node_modules/typescript');
const map = {
  'note/NoteCrudController': { createNote: ['note', 'createNoteSchema'], updateNote: ['note', 'updateNoteSchema'], saveUserSortPreferences: ['operations', 'sortBody'] },
  'note/NoteSharingController': { shareNote: ['operations', 'shareBody'], updateSharedNote: ['operations', 'sharedEditBody'], updateSharedNotePermissions: ['operations', 'sharePermissionsBody'] },
  'note/NoteGroupController': { createGroup: ['operations', 'personalCreateBody'], updateGroup: ['operations', 'personalUpdateBody'], addNoteToGroup: ['operations', 'personalAddBody'], reorderGroups: ['operations', 'personalReorderBody'] },
  'usergroup/GroupNoteController': { createGroupNote: ['operations', 'groupNoteCreateBody'], updateGroupNote: ['operations', 'groupNoteUpdateBody'] },
  'usergroup/GroupMemberController': { addGroupMember: ['group', 'addGroupMemberSchema'], updateMemberRole: ['group', 'updateMemberRoleSchema'], inviteUserByEmail: ['group', 'inviteByEmailSchema'], transferOwnership: ['group', 'transferOwnershipSchema'] },
  'usergroup/UserGroupCrudController': { createUserGroup: ['group', 'createGroupSchema'], updateUserGroup: ['group', 'updateGroupSchema'], renameUserGroup: ['group', 'renameGroupSchema'], updateGroupDescription: ['group', 'updateGroupDescriptionSchema'] },
  accountController: { updateUser: ['user', 'updateUserSchema'], updateUserSettings: ['operations', 'settingsBody'], deleteAccount: ['operations', 'deleteAccountBody'] },
  reminderController: { createReminder: ['reminder', 'createReminderSchema'], updateReminder: ['reminder', 'updateReminderSchema'], updateReminderStatus: ['reminder', 'updateReminderStatusSchema'] },
  'auth.controller': { register: ['user', 'registerSchema'], login: ['user', 'loginSchema'] },
  passwordController: { requestReset: ['user', 'requestResetSchema'], validateToken: ['user', 'validateResetTokenSchema'], resetPassword: ['user', 'resetPasswordSchema'] },
};
for (const [name, methods] of Object.entries(map)) {
  const file = `backend/src/controllers/${name}.ts`;
  const source = fs.readFileSync(file, 'utf8');
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const edits = [], used = new Set(), found = new Set();
  function visit(node) {
    let symbol, fn;
    if (ts.isMethodDeclaration(node) || ts.isFunctionDeclaration(node)) { symbol = node.name?.getText(tree); fn = node; }
    else if ((ts.isPropertyAssignment(node) || ts.isVariableDeclaration(node)) && node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) { symbol = node.name.getText(tree); fn = node.initializer; }
    if (fn && methods[symbol]) {
      const [module, schema] = methods[symbol];
      const req = fn.parameters.find(parameter => parameter.name.getText(tree) === 'req');
      if (!req?.type) throw new Error(`Falta tipo req: ${name}.${symbol}`);
      edits.push([req.type.getStart(tree), req.type.end, `BodyRequest<typeof schema_${module}.${schema}>`]);
      used.add(module); found.add(symbol);
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  for (const symbol of Object.keys(methods)) if (!found.has(symbol)) throw new Error(`Método ausente: ${name}.${symbol}`);
  let code = source;
  for (const [start, end, value] of edits.sort((a, b) => b[0] - a[0])) code = code.slice(0, start) + value + code.slice(end);
  const prefix = name.includes('/') ? '../..' : '..';
  code = `import { BodyRequest } from '${prefix}/middleware/validate';\n` + [...used].map(module => `import * as schema_${module} from '${prefix}/validation/schemas/${module}.schema';\n`).join('') + code;
  fs.writeFileSync(file, code);
}
NODE
```

Esperado: código 0. En `reminderController`, el tipo de `dateTime` permite `Date` por compatibilidad de las unitarias actuales; sustituir las construcciones de fecha de las dos escrituras por estas expresiones, respectivamente:

```ts
dateTime: new Date(typeof req.body.dateTime === 'string' ? req.body.dateTime : req.body.dateTime.getTime()),
```

```ts
dateTime: req.body.dateTime ? new Date(typeof req.body.dateTime === 'string' ? req.body.dateTime : req.body.dateTime.getTime()) : undefined,
```

En `reminder.routes.test.ts`, cambiar el id sintético `r-1` por `550e8400-e29b-41d4-a716-446655440000` en todo ese archivo: ahora pasa por la validación UUID del router. Mantener sin cambios los cuerpos, booleanos, fechas pasadas y aserciones del hotfix.

En `app.uploads.test.ts`, usar el id de grupo UUID `11111111-1111-4111-8111-111111111111` en lugar de `g-1` en la petición de subida de imagen de nota de grupo: ahora pasa por la validación UUID del router.

- [ ] **Step 4: Verde, superficie completa.**

```bash
frontend/node_modules/.bin/prettier --write backend/src/routes backend/src/controllers backend/src/middleware/validate.ts backend/src/middleware/upload.ts backend/src/__tests__/writeContracts.routes.test.ts backend/src/__tests__/reminder.routes.test.ts backend/src/__tests__/app.uploads.test.ts frontend/src/services/accountService.ts frontend/src/services/api.ts
(cd backend && npm test -- --runInBand src/__tests__/writeContracts.routes.test.ts src/__tests__/groupAccess.test.ts src/__tests__/ownerExit.test.ts src/__tests__/groupNote.controller.test.ts src/__tests__/middleware.upload.test.ts src/__tests__/reminder.routes.test.ts src/__tests__/app.uploads.test.ts src/__tests__/middleware.validate.test.ts src/__tests__/validation.test.ts src/__tests__/groupMember.controller.test.ts src/__tests__/account.controller.test.ts src/__tests__/notes.controller.test.ts src/__tests__/noteSharing.controller.test.ts src/__tests__/reminder.controller.test.ts)
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/services/__tests__/api.test.ts src/pages/__tests__/settingsAccountSync.test.tsx src/pages/__tests__/settings.test.tsx src/contexts/__tests__/SettingsContext.test.tsx)
rg -n 'req\.query' backend/src/controllers
```

Esperado: código 0 en pruebas; treinta y dos pruebas nuevas de rutas y los 20 casos de `notes.controller` pasan sin cambios, incluido `should enforce maximum limit of 100`, que conserva el recorte de `limit=500` a 100. La última búsqueda queda vacía (código 1): los cinco consumidores usan `queryInput`. Ejecutar también el gate común para comparar typecheck y build; los nuevos tipos no justifican errores adicionales. No cambiar fixtures de autorización por hacer pasar un resultado prohibido.

```bash
(cd frontend
node -e 'const c=require("./tsconfig.json");const o=c.compilerOptions;o.moduleResolution="node";delete o.allowImportingTsExtensions;require("fs").writeFileSync("tsconfig.interim.json",JSON.stringify(c,null,2))'
npx tsc --noEmit --pretty false -p tsconfig.interim.json
B_TYPES_RC=$?
rm -f tsconfig.interim.json
exit "$B_TYPES_RC"
)
```

Esperado para el typecheck provisional: código 2 mientras subsista la deuda de la última base aceptada (523 diagnósticos en `ac7c95f`), cero diagnósticos nuevos en su lista normalizada y eliminación del archivo temporal. Si A ya sustituyó este paso por el typecheck definitivo, ejecutar `(cd frontend && npm run typecheck)`, con código 0. No usar el fallo de configuración del typecheck antiguo como evidencia de tipos.

- [ ] **Step 5: Commit y aceptación del incremento.**

```bash
git add backend/src/routes/noteRoutes.ts backend/src/routes/noteGroupRoutes.ts backend/src/routes/userGroupsRoutes.ts backend/src/routes/accountRoutes.ts backend/src/routes/reminderRoutes.ts backend/src/routes/contact.ts backend/src/controllers/note/NoteCrudController.ts backend/src/controllers/note/NoteSharingController.ts backend/src/controllers/note/NoteGroupController.ts backend/src/controllers/usergroup/GroupNoteController.ts backend/src/controllers/usergroup/GroupMemberController.ts backend/src/controllers/usergroup/UserGroupCrudController.ts backend/src/controllers/accountController.ts backend/src/controllers/reminderController.ts backend/src/controllers/auth.controller.ts backend/src/controllers/passwordController.ts backend/src/middleware/validate.ts backend/src/middleware/upload.ts backend/src/__tests__/reminder.routes.test.ts backend/src/__tests__/app.uploads.test.ts backend/src/__tests__/writeContracts.routes.test.ts frontend/src/services/accountService.ts frontend/src/services/api.ts
git commit -m "feat(validación): conecta contratos parseados a rutas y controladores"
```

Esperado: un commit solo con esos archivos. Gate sobre `git archive`, revisión de Claude y OK de Nix antes de integrar; no hacer push.

## Incremento 5. Preflight, identidad normalizada y destinatarios por id

**Goal:** Entregar el preflight agregado previo, B-M1, identidad normalizada gobernada por PostgreSQL y destinatarios seleccionados por id. Conservar ids y nombres visibles; ninguna cuenta se fusiona ni se renombra automáticamente.

**Base y rama:** `lavado-b/05-identidad`, desde `lavado` en `9fdb7330c606fe8c4f6aee2e64befa235233b4cc`. Este turno solo escribe el plan. Al implementar:

~~~bash
git switch -c lavado-b/05-identidad 9fdb7330c606fe8c4f6aee2e64befa235233b4cc
export npm_config_cache="$TMPDIR/npm-cache"
export npm_config_update_notifier=false
~~~

Esperado: rama creada en ese commit, código 0. Usar el Node del sistema y las dependencias instaladas por Claude; no ejecutar `npm ci`, `npm install` ni `git config`. Localizar símbolos, no números de línea. Los bloques siguientes son archivos completos cuando dicen crear y sustituciones delimitadas cuando dicen modificar.

**Interfaces de A:** A2 ya entrega `migrate.ts`, `migrator/`, `schema_migrations`, `DB_*`, `testDb` y `test:pg`. El coordinador ha confirmado 004 para `004_identidad_normalizada.sql`: 000 a 003 están ocupados y A2.5 no añadió migraciones. No editar 000 a 003 ni `baseline-manifest.json`. B-M1 sigue el contrato de `backend/migrations/README.md`, incluida la comprobación del manifiesto.

A2.5 ya está integrado en esta base, descendiente de 2ebd984, con sus diez archivos: `backend/src/config/env.ts`, `backend/src/services/emailService.ts`, `backend/src/index.ts`, `backend/.env.example`, `docker-compose.yml`, `.env.docker.example`, `backend/src/services/emailTransport.ts`, `backend/src/__tests__/emailPrivacy.test.ts`, `backend/src/__tests__/emailService.templates.test.ts` y `backend/src/__tests__/emailTransport.test.ts`. B5 no edita ninguno. A2.5 no cambió migraciones, frontend ni package.json; se conservan las interfaces de `buildClientConfig` y `sendPasswordResetEmail(email, resetToken, username)`. La rama de B5 parte de esa base y entra en lavado por fast-forward si no hay entradas posteriores. Una entrada posterior exige incorporar lavado mediante merge y ejecutar el gate común sobre el commit resultante.

**Aceptación:** gate de Claude sobre `git archive`, comparación contra la última aceptación, revisión de Claude y OK de Nix antes de entrar en lavado. Sin push. Base: backend `test:ci` 47 suites/459 casos; `test:pg` 3/36; frontend `test:ci` 22/120. Las diferencias de cada tarea son adicionales a la base aceptada, también si lavado recibe otra integración antes de B5. No borrar, saltar ni renombrar casos anteriores para cuadrar cifras. Los títulos históricos que mencionan username se mantienen para el comparador; sus cuerpos pasan a probar el destinatario obligatorio por id. El error EPERM de Supertest en este sandbox no es una regresión. Aquí no hay Docker ni PostgreSQL; los comandos PG y sus resultados son expectativas que Claude verifica con datos exclusivamente sintéticos.

El frontend usa `resetMocks: true` de react-scripts 5.0.1, sin sobrescritura en package.json. Toda implementación de un mock se fija en `beforeEach` o dentro del test: `mockClear()` solo borra llamadas y no repone lo que `resetMocks` elimina. Seguir el patrón de `frontend/src/pages/__tests__/settingsAccountSync.test.tsx` y `frontend/src/hooks/__tests__/useUserGroups.uploads.test.ts`; no depender únicamente de `jest.fn(impl)` al cargar el módulo.

Los typechecks siguen la aceptación común: backend `npm run typecheck` con código 0, frontend provisional mientras exista su configuración incompatible con código 2 por deuda preexistente y cero diagnósticos nuevos en la lista normalizada, no solo en el total. Un paso ya verde debe continuar verde. No se usa un typecheck fallido como prueba de corrección.

A4 aún no existe. Se prueban ahora selección explícita, edición que invalida selección, cancelación, desmontaje y respuestas tardías con Testing Library y dobles. Quedan pendientes en el futuro `e2e/`: esos recorridos en navegador real, teclado/foco del modal, navegación y cambio de grupo durante una búsqueda, petición cancelada en la red, destino por id observado en ambas mutaciones y 429 real. No se inventan archivos ni comandos de `e2e/`. Hoy la búsqueda hereda `generalApiLimiter`: 100 peticiones/15 minutos/IP en producción y omisión fuera de producción. La UI espera 350 ms y no repite automáticamente una búsqueda ni un 429. A4 entregará configuración; B15 completará el cubo de búsqueda de la spec. No se anuncia ahora un límite nuevo del servidor.

### Task 5.1: Preflight agregado, acotado y de solo lectura

**Files:** crear `backend/src/scripts/preflightB.ts`, `backend/src/scripts/preflightMetrics.ts`, `backend/src/__tests__/preflightB.test.ts` y `backend/src/__tests__/pg/preflightB.test.ts`. Verificar `backend/src/__tests__/logSinks.test.ts` sin modificarlo.

**Interfaces:**

- Consumes: esquema anterior 000 a 003, ledger opcional, manifiesto de A, cliente propio con `DB_*`, zod 4 y orígenes configurados de la aplicación.
- Produces: JSON de claves cerradas, contadores enteros y categorías cerradas. Nunca filas, ids, ejemplos, emails, hashes, SQL, rutas ni errores crudos. Ningún acceso al pool, API, scheduler, Internet o volumen.

El incremento 10 incorpora resolución, inventario, decodificación, cuotas en bytes y capacidad, como ordena la spec 7. Sus métricas ya tienen claves fijas y valor categórico `pendiente_incremento_10`, nunca un cero que parezca medido. Las métricas SQL aún no obtenidas llevan `no_medido`. El resultado global de B5 siempre es `incompleto`, incluso sin anomalías: no habilita corte ni migración productiva. Los errores SQL incrementan únicamente `errores_bd`; un fallo al leer los recursos locales del programa incrementa `errores_disco`. No implementar todavía el modo posterior ni fingir que se ha inspeccionado un archivo.

Nix debe aprobar por separado el script concreto antes de consultar producción. Este plan no ordena esa consulta ni ejecuta preflight contra datos reales. El único comando productivo propuesto para esa aprobación, fuera de las tareas ejecutables, es el de la spec 5: `(umask 077 && set -C && docker compose run --rm --no-deps --user node --workdir /app --entrypoint node backend dist/scripts/preflightB.js > preflight-b.json)`, desde la VM y por Nix o su operador. El informe queda allí con permisos 600, sin sobrescritura ni envío a evidencia. Nix decide renombres y correcciones de email localmente; después se repite preflight. Una aprobación del plan o del corte no sustituye esa autorización.

- [ ] **Step 1: Pruebas rojas.** Crear `backend/src/__tests__/preflightB.test.ts`:

~~~ts
import { Client } from 'pg';
import { emptyReport, encodeReport, inspectPreflight, runPreflight } from '../scripts/preflightB';
import { metricSql, deferredMetrics } from '../scripts/preflightMetrics';

const decoy = 'SEÑUELO_persona@example.test_/privado/token_contenido';
const manifest = {
  extensions: {}, tables: {}, tableKinds: {}, constraints: {},
  indexes: {}, views: {}, functions: {}, triggers: {},
};
function fake(fail?: string) {
  let onError = () => {};
  const query = jest.fn(async (sql: string) => {
    if (sql === fail) throw new Error(decoy);
    if (sql === 'SHOW transaction_read_only') return { rows: [{ transaction_read_only: 'on' }] };
    if (sql.includes("to_regclass('public.schema_migrations')")) return { rows: [{ t: null }] };
    if (sql.startsWith('SELECT count(') || sql.startsWith('SELECT coalesce(sum')) return { rows: [{ n: '0' }] };
    if (sql.startsWith('FETCH')) return { rows: [] };
    return { rows: [] };
  });
  const client = {
    connect: jest.fn(async () => {}), end: jest.fn(async () => {}),
    query, on: jest.fn((_event: string, fn: () => void) => { onError = fn; }),
  };
  return { client: client as unknown as Client, query, lose: () => onError() };
}
afterEach(() => jest.restoreAllMocks());

it('el codificador solo emite las claves y categorías cerradas', () => {
  const report = emptyReport();
  expect(Object.keys(report.metricas)).toEqual([...Object.keys(metricSql), ...deferredMetrics]);
  expect(Object.values(report.metricas).every(v => v === 'no_medido' || v === 'pendiente_incremento_10')).toBe(true);
  expect(JSON.parse(encodeReport(report)).resultado).toBe('incompleto');
  expect(() => encodeReport({ ...report, intruso: decoy } as typeof report)).toThrow('informe_invalido');
  report.metricas.usuarios = decoy as never;
  expect(() => encodeReport(report)).toThrow('informe_invalido');
});

it('abre READ ONLY antes de leer y termina con ROLLBACK y cierre', async () => {
  const { client, query } = fake();
  const timer = jest.spyOn(global, 'setTimeout');
  const report = await inspectPreflight(client, manifest, [], []);
  expect(timer).toHaveBeenCalledWith(expect.any(Function), 30000);
  for (const setting of ["SET LOCAL statement_timeout = '3s'", "SET LOCAL lock_timeout = '1s'", "SET LOCAL idle_in_transaction_session_timeout = '5s'", "SET LOCAL work_mem = '4MB'"])
    expect(query).toHaveBeenCalledWith(setting, []);
  expect(query.mock.calls[0][0]).toBe('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
  expect(query.mock.calls.findIndex(([s]) => s === 'SHOW transaction_read_only'))
    .toBeLessThan(query.mock.calls.findIndex(([s]) => s.includes('pg_extension')));
  expect(query.mock.calls[query.mock.calls.length - 1]?.[0]).toBe('ROLLBACK');
  expect(client.end).toHaveBeenCalledTimes(1);
  expect(report.resultado).toBe('incompleto');
  expect(report.metricas.usuarios).toBe(0);
  expect(report.metricas.errores_bd).toBe(0);
});

it.each(['BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', 'SHOW transaction_read_only',
  metricSql.usuarios])('un fallo en %s no filtra señuelos por stdout ni stderr', async failure => {
  const { client } = fake(failure);
  const stdout = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const stderr = jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(await runPreflight(async () => inspectPreflight(client, manifest, [], []))).toBe(2);
  expect(stdout).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(stdout.mock.calls[0][0])).metricas.errores_bd).toBe(1);
  expect(stderr).toHaveBeenCalledWith('preflight_incompleto');
  expect(JSON.stringify([...stdout.mock.calls, ...stderr.mock.calls])).not.toContain(decoy);
});

it('rechaza una conexión que no confirme READ ONLY', async () => {
  const { client, query } = fake();
  query.mockImplementation(async () => ({ rows: [] }));
  const report = await inspectPreflight(client, manifest, [], []);
  expect(report.metricas.errores_bd).toBe(1);
  expect(report.metricas.usuarios).toBe('no_medido');
});

it('un fallo de configuración o de fichero tampoco sale crudo', async () => {
  const out = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  await runPreflight(async () => { throw new Error(decoy); });
  expect(JSON.parse(String(out.mock.calls[0][0])).metricas.errores_disco).toBe(1);
  expect(JSON.stringify([out.mock.calls, err.mock.calls])).not.toContain(decoy);
});

it('un contador inválido o una referencia fuera de límite hacen fallar cerrado', async () => {
  const { client, query } = fake();
  const original = query.getMockImplementation()!;
  query.mockImplementation(async sql => sql === metricSql.usuarios
    ? { rows: [{ n: decoy }] } as never : original(sql));
  const report = await inspectPreflight(client, manifest, [], []);
  expect(report.metricas.errores_bd).toBe(1);
  expect(encodeReport(report)).not.toContain(decoy);
  const bounded = fake();
  const regular = bounded.query.getMockImplementation()!;
  bounded.query.mockImplementation(async sql => sql.startsWith('FETCH')
    ? { rows: [{ ref: decoy.repeat(30) }] } as never : regular(sql));
  const oversized = await inspectPreflight(bounded.client, manifest, [], []);
  expect(oversized.metricas.errores_bd).toBe(1);
  expect(encodeReport(oversized)).not.toContain(decoy);
});
~~~

Crear `backend/src/__tests__/pg/preflightB.test.ts`:

~~~ts
import fs from 'fs';
import { Client } from 'pg';
import { createEmptyDb, applyHistorically, withClient, EmptyDb, MANIFEST_PATH, MIGRATIONS_DIR } from '../helpers/testDb';
import { loadMigrations } from '../../migrator/runner';
import { inspectPreflight, encodeReport, runPreflight } from '../../scripts/preflightB';

let db: EmptyDb;
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
beforeEach(async () => { db = await createEmptyDb(); await applyHistorically(db.connection); });
afterEach(async () => { await db.drop(); jest.restoreAllMocks(); });
const inspect = () => inspectPreflight(
  new Client({ ...db.connection, statement_timeout: 3000, query_timeout: 4000 }),
  manifest, loadMigrations(MIGRATIONS_DIR), ['https://app.example.test']
);

it('cuenta colisiones, vacíos, política y señuelos sin modificar filas', async () => {
  await withClient(db.connection, c => c.query(
    "INSERT INTO users(username,email,password) VALUES ('Ana','A@example.test','SEÑUELO'), ('ana','a@example.test','SEÑUELO'), (' ana ',' a@example.test ','SEÑUELO'), (' ',' ','SEÑUELO'), ('éva','invalido','SEÑUELO')"
  ));
  const before = await withClient(db.connection, c => c.query('SELECT * FROM users ORDER BY id'));
  const r = await inspect();
  expect(r.metricas).toMatchObject({
    usuarios: 5, nombres_minusculas_clases: 1, nombres_minusculas_cuentas: 2,
    nombres_recortados_clases: 1, nombres_recortados_cuentas: 3,
    nombres_vacios: 1, nombres_espacios: 2, nombres_invalidos: 2,
    correos_clases: 1, correos_cuentas: 3, correos_vacios: 1,
    correos_espacios: 2, correos_invalidos: 2, migraciones: 0,
  });
  const after = await withClient(db.connection, c => c.query('SELECT * FROM users ORDER BY id'));
  expect(after.rows).toEqual(before.rows);
  const out = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(await runPreflight(async () => r)).toBe(2);
  for (const secret of ['SEÑUELO', 'example.test', 'éva']) {
    expect(JSON.stringify([out.mock.calls, err.mock.calls])).not.toContain(secret);
  }
});

it('cuenta anomalías de relaciones sin seleccionar contenido ni tokens', async () => {
  await withClient(db.connection, async c => {
    const { rows } = await c.query("INSERT INTO users(username,email,password) VALUES ('uno','uno@example.test','x'),('dos','dos@example.test','x') RETURNING id");
    const a = rows[0].id, b = rows[1].id;
    const note = await c.query("INSERT INTO notes(title,content,user_id,is_deleted) VALUES ('SEÑUELO','SEÑUELO',$1,true) RETURNING id", [a]);
    await c.query('INSERT INTO shared_notes(note_id,owner_id,shared_with_id,can_edit,include_images) VALUES ($1,$2,$2,null,null)', [note.rows[0].id,b]);
    await c.query("INSERT INTO password_reset_tokens(user_id,token,expires_at,used) VALUES (null,'SEÑUELO',now(),null)");
  });
  const r = await inspect();
  expect(r.metricas).toMatchObject({
    concesiones_papelera: 1, concesiones_propietario_distinto: 1,
    concesiones_propias: 1, concesiones_can_edit_nulo: 1,
    concesiones_include_images_nulo: 1, papelera_sin_fecha: 1,
    reset_ambiguos: 1, reset_usuario_invalido: 1,
  });
  expect(encodeReport(r)).not.toContain('SEÑUELO');
});

it('clasifica referencias sin abrir archivos y mantiene categorías cero', async () => {
  await withClient(db.connection, c => c.query(
    "INSERT INTO notes(title,images) VALUES ('SEÑUELO', $1::text[])",
    [[null, '', '/note-images/a.png', 'https://app.example.test/uploads/note-images/a.png',
      'https://externo.example.test/a.png', 'file:///SEÑUELO', '/uploads/../SEÑUELO', 'SEÑUELO']]
  ));
  const r = await inspect();
  expect(r.metricas).toMatchObject({
    notas_referencias: 8, notas_arrays_elementos_nulos: 1, notas_referencias_vacias: 1,
    notas_relativa_admitida: 1, notas_absoluta_admitida: 1,
    notas_absoluta_no_admitida: 1, notas_esquema_no_http: 1,
    notas_path_inseguro: 1, notas_formato_no_reconocido: 1,
    grupos_referencias: 0, perfiles_referencias: 0,
    archivos_regulares_personales: 'pendiente_incremento_10',
  });
  expect(encodeReport(r)).not.toContain('SEÑUELO');
});

it('un esquema incompleto entrega informe incompleto y error agregado', async () => {
  await withClient(db.connection, c => c.query('ALTER TABLE users DROP COLUMN profile_image CASCADE'));
  const r = await inspect();
  expect(r.resultado).toBe('incompleto');
  expect(r.metricas.objetos_ausentes).toBeGreaterThan(0);
  expect(r.metricas.errores_bd).toBe(1);
});
~~~

- [ ] **Step 2: Ejecutar y observar el rojo.**

~~~bash
(cd backend && npm test -- --runInBand src/__tests__/preflightB.test.ts)
(cd backend && npm run test:pg -- src/__tests__/pg/preflightB.test.ts)
~~~

Esperado: código 1 por módulos `scripts/preflightB` y `preflightMetrics` ausentes. El segundo comando lo ejecuta Claude en su entorno PG; una base inaccesible no acredita este rojo.

- [ ] **Step 3: Implementación mínima.** Crear `backend/src/scripts/preflightMetrics.ts`. Todas las interpolaciones siguientes proceden exclusivamente de las constantes de este archivo; ninguna columna, tabla o clave viene de datos.

~~~ts
import { z } from 'zod';
const count = (from: string, where = 'true') =>
  'SELECT count(*)::text AS n FROM ' + from + ' WHERE ' + where;
const classes = (expression: string, accounts: boolean) =>
  'SELECT ' + (accounts ? 'coalesce(sum(n),0)' : 'count(*)') +
  "::text AS n FROM (SELECT count(*) AS n FROM users GROUP BY " + expression + ' HAVING count(*) > 1) d';
export const emailPattern = z.regexes.email.source;
export const metricSql: Record<string, string> = {
  migraciones: '', checksums_inesperados: '', objetos_ausentes: '',
  errores_bd: '', errores_disco: '', errores_decodificador: '',
  usuarios: count('users'),
  notas_activas: count('notes','is_deleted IS FALSE'),
  notas_papelera: count('notes','is_deleted IS TRUE'),
  notas_estado_nulo: count('notes','is_deleted IS NULL'),
  concesiones: count('shared_notes'), grupos: count('user_groups'),
  membresias: count('group_members'), notas_grupo: count('group_notes'),
  grupos_personales: count('note_groups'), asociaciones_personales: count('note_group_items'),
  perfiles_con_imagen: count('users',"profile_image IS NOT NULL AND profile_image <> ''"),
  nombres_minusculas_clases: classes('lower(username)',false),
  nombres_minusculas_cuentas: classes('lower(username)',true),
  nombres_recortados_clases: classes('lower(btrim(username))',false),
  nombres_recortados_cuentas: classes('lower(btrim(username))',true),
  nombres_vacios: count('users',"btrim(username) = ''"),
  nombres_espacios: count('users','username <> btrim(username)'),
  nombres_invalidos: count('users',"btrim(username) !~ '^[A-Za-z0-9_-]{3,50}$'"),
  correos_clases: classes('lower(btrim(email))',false),
  correos_cuentas: classes('lower(btrim(email))',true),
  correos_vacios: count('users',"btrim(email) = ''"),
  correos_espacios: count('users','email <> btrim(email)'),
  correos_invalidos: count('users','btrim(email) !~* $1'),
  concesiones_papelera: count('shared_notes s JOIN notes n ON n.id=s.note_id','n.is_deleted IS TRUE'),
  concesiones_propietario_distinto: count('shared_notes s JOIN notes n ON n.id=s.note_id','s.owner_id IS DISTINCT FROM n.user_id'),
  concesiones_nota_invalida: count('shared_notes s','NOT EXISTS (SELECT 1 FROM notes n WHERE n.id=s.note_id)'),
  concesiones_propietario_invalido: count('shared_notes s','NOT EXISTS (SELECT 1 FROM users u WHERE u.id=s.owner_id)'),
  concesiones_destinatario_invalido: count('shared_notes s','NOT EXISTS (SELECT 1 FROM users u WHERE u.id=s.shared_with_id)'),
  concesiones_propias: count('shared_notes','owner_id=shared_with_id'),
  concesiones_can_edit_nulo: count('shared_notes','can_edit IS NULL'),
  concesiones_include_images_nulo: count('shared_notes','include_images IS NULL'),
  concesiones_pares_duplicados: count('(SELECT note_id,shared_with_id FROM shared_notes GROUP BY note_id,shared_with_id HAVING count(*)>1) d'),
  notas_propietario_invalido: count('notes n','NOT EXISTS (SELECT 1 FROM users u WHERE u.id=n.user_id)'),
  personales_propietario_invalido: count('note_groups g','NOT EXISTS (SELECT 1 FROM users u WHERE u.id=g.user_id)'),
  asociaciones_nota_invalida: count('note_group_items i','NOT EXISTS (SELECT 1 FROM notes n WHERE n.id=i.note_id)'),
  asociaciones_grupo_invalido: count('note_group_items i','NOT EXISTS (SELECT 1 FROM note_groups g WHERE g.id=i.group_id)'),
  asociaciones_propietario_distinto: count('note_group_items i JOIN notes n ON n.id=i.note_id JOIN note_groups g ON g.id=i.group_id','n.user_id IS DISTINCT FROM g.user_id'),
  activas_con_fecha: count('notes','is_deleted IS FALSE AND deleted_at IS NOT NULL'),
  papelera_sin_fecha: count('notes','is_deleted IS TRUE AND deleted_at IS NULL'),
  grupos_propietario_invalido: count('user_groups g','NOT EXISTS (SELECT 1 FROM users u WHERE u.id=g.owner_id)'),
  grupos_sin_membresia_propietario: count('user_groups g','NOT EXISTS (SELECT 1 FROM group_members m WHERE m.group_id=g.id AND m.user_id=g.owner_id)'),
  grupos_rol_propietario_incorrecto: count('user_groups g',"EXISTS (SELECT 1 FROM group_members m WHERE m.group_id=g.id AND m.user_id=g.owner_id AND m.role <> 'owner')"),
  grupos_cero_owner: count('user_groups g',"(SELECT count(*) FROM group_members m WHERE m.group_id=g.id AND m.role='owner')=0"),
  grupos_varios_owner: count('user_groups g',"(SELECT count(*) FROM group_members m WHERE m.group_id=g.id AND m.role='owner')>1"),
  grupos_owner_ajeno: count('user_groups g',"EXISTS (SELECT 1 FROM group_members m WHERE m.group_id=g.id AND m.role='owner' AND m.user_id IS DISTINCT FROM g.owner_id)"),
  membresias_usuario_invalido: count('group_members m','NOT EXISTS (SELECT 1 FROM users u WHERE u.id=m.user_id)'),
  membresias_grupo_invalido: count('group_members m','NOT EXISTS (SELECT 1 FROM user_groups g WHERE g.id=m.group_id)'),
  membresias_pares_duplicados: count('(SELECT group_id,user_id FROM group_members GROUP BY group_id,user_id HAVING count(*)>1) d'),
  autoria_grupo_invalido: count('group_notes n','NOT EXISTS (SELECT 1 FROM user_groups g WHERE g.id=n.group_id)'),
  autoria_usuario_invalido: count('group_notes n','NOT EXISTS (SELECT 1 FROM users u WHERE u.id=n.user_id)'),
  autoria_fuera_grupo: count('group_notes n','EXISTS (SELECT 1 FROM users u WHERE u.id=n.user_id) AND NOT EXISTS (SELECT 1 FROM group_members m WHERE m.group_id=n.group_id AND m.user_id=n.user_id)'),
  cuentas_propietarias: count('users u','EXISTS (SELECT 1 FROM user_groups g WHERE g.owner_id=u.id)'),
  reset_vigentes: count('password_reset_tokens','used IS FALSE AND expires_at>now()'),
  reset_vencidos: count('password_reset_tokens','used IS FALSE AND expires_at<=now()'),
  reset_usados: count('password_reset_tokens','used IS TRUE'),
  reset_ambiguos: count('password_reset_tokens','used IS NULL OR expires_at IS NULL'),
  notas_mas_diez_referencias: count('notes','cardinality(images)>10'),
  grupos_mas_diez_referencias: count('group_notes','cardinality(images)>10'),
};
for (const [prefix, table] of [['refresh','refresh_tokens'],['blacklist','revoked_tokens'],['reset','password_reset_tokens']]) {
  metricSql[prefix + '_usuario_invalido'] = count(table + ' t','NOT EXISTS (SELECT 1 FROM users u WHERE u.id=t.user_id)');
  if (prefix !== 'reset') {
    metricSql[prefix + '_vigentes'] = count(table,'expires_at>now()');
    metricSql[prefix + '_vencidos'] = count(table,'expires_at<=now()');
  }
}
export const referenceCategories = [
  'relativa_admitida','absoluta_admitida','absoluta_no_admitida',
  'esquema_no_http','path_inseguro','formato_no_reconocido',
] as const;
for (const [source, table, column] of [
  ['notas','notes','images'], ['grupos','group_notes','images'], ['perfiles','users','profile_image'],
]) {
  const array = source === 'perfiles'
    ? "CASE WHEN profile_image IS NULL THEN ARRAY[]::text[] ELSE ARRAY[profile_image] END" : column;
  metricSql[source + '_referencias'] = 'SELECT count(*)::text AS n FROM ' + table + ', unnest(' + array + ') r';
  metricSql[source + '_arrays_nulos'] = source === 'perfiles' ? 'SELECT count(*)::text AS n FROM users WHERE false' : count(table,column + ' IS NULL');
  metricSql[source + '_arrays_elementos_nulos'] = count(table,'array_position(' + array + ',NULL) IS NOT NULL');
  metricSql[source + '_referencias_vacias'] = 'SELECT count(*)::text AS n FROM ' + table + ', unnest(' + array + ") r WHERE btrim(r)=''";
  for (const category of referenceCategories) metricSql[source + '_' + category] = '';
}
export const deferredMetrics = [
  'local_presentes','local_ausentes','local_ilegibles','local_symlink_escape',
  'objetos_referenciados_unicos','repeticiones_mismo_elemento','objetos_varias_notas_mismo_ambito',
  'objetos_varias_cuentas','objetos_varios_grupos','objetos_ambitos_mixtos',
  ...['personales','grupo','perfiles','otros'].flatMap(c => ['archivos_regulares_' + c,'bytes_' + c]),
  ...['referenciados','sin_referencia','temporales'].flatMap(c => ['archivos_' + c,'bytes_' + c]),
  'enlaces_simbolicos','entradas_no_regulares','archivos_ilegibles',
  ...['jpeg','png','webp','gif','animacion','no_admitido','corrupto','limite_recursos'].flatMap(c => ['objetos_' + c,'bytes_' + c]),
  'objetos_mayores_10mib','objetos_mayores_24mp','objetos_dimension_mayor_8192',
  'objetos_metadatos','objetos_canonicos_mayores_10mib','bytes_canonicos_previstos',
  ...['cuentas','grupos'].flatMap(c => [c + '_consumo_cero',c + '_dentro_cuota',c + '_sobre_cuota']),
  'bytes_personales_asignables','bytes_grupo_asignables','bytes_ambiguos',
  'capacidad_bytes_totales','capacidad_bytes_libres','bytes_margen_operativo',
  'bytes_originales_necesarios','bytes_canonicos_necesarios','bytes_temporales_necesarios',
  'bytes_copia_mismo_dispositivo','archivos_cambiados','referencias_no_resueltas','lecturas_fallidas',
];
export function classifyReference(value: string, origins: string[]): typeof referenceCategories[number] {
  if (/[\\\\%\s]/.test(value) || value.includes('..') || value.startsWith('//'))
    return 'path_inseguro';
  let url: URL;
  const relative = value.startsWith('/');
  try { url = new URL(value, relative ? 'https://relative.invalid' : undefined); }
  catch { return 'formato_no_reconocido'; }
  if (!['http:','https:'].includes(url.protocol)) return 'esquema_no_http';
  if (url.username || url.password || url.search || url.hash) return 'path_inseguro';
  if (!relative && !origins.includes(url.origin)) return 'absoluta_no_admitida';
  if (!/^\/(?:note-images|uploads\/(?:note-images|group-note-images|profile-images))\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(url.pathname))
    return 'formato_no_reconocido';
  return relative ? 'relativa_admitida' : 'absoluta_admitida';
}
~~~

Crear `backend/src/scripts/preflightB.ts`:

~~~ts
import fs from 'fs';
import path from 'path';
import { Client, ClientBase } from 'pg';
import { buildClientConfig } from '../config/dbConfig';
import { loadMigrations, MigrationFile } from '../migrator/runner';
import { readManifest, SchemaManifest } from '../migrator/manifest';
import { metricSql, deferredMetrics, referenceCategories, classifyReference, emailPattern } from './preflightMetrics';

type Value = number | 'no_medido' | 'pendiente_incremento_10';
export function emptyReport() {
  const metricas: Record<string, Value> = {};
  for (const key of Object.keys(metricSql)) metricas[key] = 'no_medido';
  for (const key of deferredMetrics) metricas[key] = 'pendiente_incremento_10';
  return { version: 1, modo: 'previo', resultado: 'incompleto', metricas };
}
type Report = ReturnType<typeof emptyReport>;
export function encodeReport(report: Report): string {
  const template = emptyReport();
  if (Object.keys(report).sort().join() !== 'metricas,modo,resultado,version' ||
      report.version !== 1 || report.modo !== 'previo' || report.resultado !== 'incompleto' ||
      Object.keys(report.metricas).join() !== Object.keys(template.metricas).join())
    throw new Error('informe_invalido');
  for (const [key, value] of Object.entries(report.metricas)) {
    if (deferredMetrics.includes(key)) {
      if (value !== 'pendiente_incremento_10') throw new Error('informe_invalido');
    } else if (value !== 'no_medido' &&
      !(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0))
      throw new Error('informe_invalido');
  }
  return JSON.stringify(report);
}
function integer(value: unknown): number {
  if (typeof value !== 'string' || !/^[0-9]+$/.test(value)) throw new Error('contador_invalido');
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error('contador_invalido');
  return n;
}
export async function inspectPreflight(
  client: Client, expected: SchemaManifest, files: MigrationFile[], origins: string[]
): Promise<Report> {
  const report = emptyReport();
  let failed = false;
  const deadline = Date.now() + 30000;
  client.on('error', () => { failed = true; });
  const timer = setTimeout(() => {
    failed = true;
    void client.end().catch(() => undefined);
  }, 30000);
  const q = async (sql: string, values: unknown[] = []) => {
    if (failed || Date.now() >= deadline) throw new Error('limite');
    return client.query(sql, values);
  };
  try {
    await client.connect();
    await q('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await q("SET LOCAL statement_timeout = '3s'");
    await q("SET LOCAL lock_timeout = '1s'");
    await q("SET LOCAL idle_in_transaction_session_timeout = '5s'");
    await q("SET LOCAL work_mem = '4MB'");
    await q("SET LOCAL search_path = public, pg_catalog");
    if ((await q('SHOW transaction_read_only')).rows[0]?.transaction_read_only !== 'on')
      throw new Error('lectura_no_confirmada');
    report.metricas.errores_bd = 0;
    report.metricas.errores_disco = 0;
    report.metricas.errores_decodificador = 0;
    const actual = await readManifest({ query: q } as unknown as ClientBase);
    let absent = 0;
    for (const section of ['extensions','constraints','indexes','views','functions','triggers'] as const) {
      for (const key of Object.keys(expected[section])) if (!(key in actual[section])) absent++;
    }
    for (const [table, columns] of Object.entries(expected.tables)) {
      if (!(table in actual.tables)) absent++;
      for (const column of Object.keys(columns)) if (!(column in (actual.tables[table] || {}))) absent++;
    }
    report.metricas.objetos_ausentes = absent;
    report.metricas.migraciones = 0;
    report.metricas.checksums_inesperados = 0;
    if ((await q("SELECT to_regclass('public.schema_migrations') AS t")).rows[0]?.t) {
      const ledger = await q('SELECT version, checksum FROM schema_migrations LIMIT 1001');
      if (ledger.rows.length > 1000) throw new Error('limite');
      report.metricas.migraciones = ledger.rows.length;
      report.metricas.checksums_inesperados = ledger.rows.filter(row =>
        files.find(file => file.version === row.version)?.checksum !== row.checksum).length;
    }
    for (const [key, sql] of Object.entries(metricSql)) {
      if (sql) report.metricas[key] = integer((await q(sql, key === 'correos_invalidos' ? [emailPattern] : [])).rows[0]?.n);
    }
    let references = 0;
    for (const [source, table, array] of [
      ['notas','notes','images'],
      ['grupos','group_notes','images'],
      ['perfiles','users',"CASE WHEN profile_image IS NULL THEN ARRAY[]::text[] ELSE ARRAY[profile_image] END"],
    ]) {
      for (const category of referenceCategories) report.metricas[source + '_' + category] = 0;
      await q('DECLARE refs NO SCROLL CURSOR FOR SELECT left(r,501) AS ref FROM ' + table +
        ', unnest(' + array + ") r WHERE r IS NOT NULL AND btrim(r)<>''");
      for (;;) {
        const { rows } = await q('FETCH FORWARD 500 FROM refs');
        if (!rows.length) break;
        references += rows.length;
        if (references > 100000) throw new Error('limite');
        for (const row of rows) {
          if (typeof row.ref !== 'string' || row.ref.length > 500) throw new Error('limite');
          const key = source + '_' + classifyReference(row.ref, origins);
          report.metricas[key] = (report.metricas[key] as number) + 1;
        }
      }
      await q('CLOSE refs');
    }
    if (failed) throw new Error('conexion');
  } catch {
    report.metricas.errores_bd = 1;
  } finally {
    await client.query('ROLLBACK').catch(() => { report.metricas.errores_bd = 1; });
    await client.end().catch(() => { report.metricas.errores_bd = 1; });
    clearTimeout(timer);
  }
  return report;
}
export async function runPreflight(work: () => Promise<Report>): Promise<number> {
  let report: Report;
  try { report = await work(); }
  catch {
    report = emptyReport();
    report.metricas.errores_disco = 1;
  }
  const aggregateLine = encodeReport(report);
  process.stdout.write(aggregateLine + '\n');
  console.error('preflight_incompleto');
  return 2;
}
if (require.main === module) {
  void runPreflight(async () => {
    const dir = path.resolve(__dirname, '../../migrations');
    const config = buildClientConfig();
    const origins = [process.env.API_URL, process.env.APP_URL, process.env.APP_URL_2]
      .filter((value): value is string => Boolean(value))
      .map(value => {
        const url = new URL(value);
        if (!['http:','https:'].includes(url.protocol)) throw new Error('configuracion');
        return url.origin;
      });
    if (!origins.length) throw new Error('configuracion');
    return inspectPreflight(
      new Client({ ...config, connectionTimeoutMillis: 2000, statement_timeout: 3000, query_timeout: 4000 }),
      JSON.parse(fs.readFileSync(path.join(dir, 'baseline-manifest.json'),'utf8')),
      loadMigrations(dir), origins
    );
  }).then(code => { process.exitCode = code; }, () => {
    console.error('preflight_incompleto');
    process.exitCode = 2;
  });
}
~~~

La transacción protege las lecturas aunque el usuario SQL pueda escribir. Hay 30 s totales, 3 s por sentencia, 1 s de espera de cerrojo, 5 s ocioso, conexión 2 s, lotes de 500 referencias y máximo 100.000 referencias de longitud 500. Un límite produce informe incompleto y código 2, sin resultados truncados presentados como completos. En B5 todos los resultados impiden el corte por faltar la parte física; por eso todavía no existe un resultado apto.

La salida JSON se escribe en stdout únicamente después de `encodeReport`, que verifica claves cerradas, categorías cerradas y enteros seguros. Las pruebas intentan inyectar una clave y un valor señuelo y capturan stdout y stderr. Las llamadas nuevas de consola usan únicamente `console.error('preflight_incompleto')`, con categoría literal cerrada. `logSinks.test.ts` debe pasar tal como está, incluidos scripts y ambos árboles: no necesita añadir nombres a `safe` ni exclusiones. Nunca se registra `error.message`, conforme a `b2m_log_clash_closed_category_2026_12_08`.

- [ ] **Step 4: Verde, formato y tipos.**

~~~bash
frontend/node_modules/.bin/prettier --write backend/src/scripts/preflightB.ts backend/src/scripts/preflightMetrics.ts backend/src/__tests__/preflightB.test.ts backend/src/__tests__/pg/preflightB.test.ts
(cd backend && npm test -- --runInBand src/__tests__/preflightB.test.ts src/__tests__/logSinks.test.ts)
(cd backend && npm run test:pg -- src/__tests__/pg/preflightB.test.ts)
(cd backend && npm run typecheck)
~~~

Esperado: formato código 0; dos suites unitarias, 10 casos verdes, ocho nuevos; PG una suite, cuatro casos verdes. Typecheck sin diagnósticos nuevos según la aceptación del bloque. No se ejecuta la entrada CLI con la configuración del checkout. Variación: backend +1 suite/+8 casos, PG +1/+4, frontend +0/+0. Acumulado desde 9fdb733: 48/467, 4/40 y 22/120.

- [ ] **Step 5: Commit.**

~~~bash
git add backend/src/scripts/preflightB.ts backend/src/scripts/preflightMetrics.ts backend/src/__tests__/preflightB.test.ts backend/src/__tests__/pg/preflightB.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(privacidad): añade preflight agregado de solo lectura"
~~~

Esperado: un commit con esos cuatro archivos, sin informe ni datos.

### Task 5.2: B-M1, backfill coherente y unicidad frente a carreras SQL

**Files:** crear `backend/migrations/004_identidad_normalizada.sql` y `backend/src/__tests__/pg/identityMigration.test.ts`; modificar `backend/src/__tests__/pg/migrate.test.ts`.

**Interfaces:**

- Consumes: número 004 confirmado por el coordinador, runner de A y `testDb`, esquema anterior y datos sintéticos.
- Produces: columnas generadas almacenadas `username_key` y `email_key`, NOT NULL, índices únicos y validación de datos históricos. PostgreSQL calcula `lower(btrim(valor))` al rellenar, insertar y editar. `btrim` recorta el espacio U+0020; ni el cliente ni una función JavaScript definen igualdad. Las contraseñas no se recortan.

- [ ] **Step 1: Pruebas rojas.** Crear `identityMigration.test.ts`:

~~~ts
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { createEmptyDb, applyHistorically, withClient, EmptyDb, MANIFEST_PATH, MIGRATIONS_DIR } from '../helpers/testDb';
import { runMigrations } from '../../migrator/runner';
import { readManifest, diffManifests } from '../../migrator/manifest';
let db: EmptyDb;
let pool: Pool;
const options = (d: EmptyDb) => ({ connection: d.connection, migrationsDir: MIGRATIONS_DIR, manifestPath: MANIFEST_PATH });
beforeEach(async () => { db = await createEmptyDb(); pool = new Pool({ ...db.connection, max: 4 }); });
afterEach(async () => { await pool.end(); await db.drop(); });
const insert = (name: string, email: string) => pool.query(
  'INSERT INTO users(username,email,password) VALUES($1,$2,$3) RETURNING id,username_key,email_key',
  [name,email,'sintetica']
);
it('rellena sin cambiar visibles, ids ni destinatarios históricos', async () => {
  await applyHistorically(db.connection);
  const a = (await pool.query("INSERT INTO users(username,email,password) VALUES(' Ana ',' ANA@example.test ','x') RETURNING id")).rows[0].id;
  const b = (await pool.query("INSERT INTO users(username,email,password) VALUES('Bea','bea@example.test','x') RETURNING id")).rows[0].id;
  const note = (await pool.query("INSERT INTO notes(title,user_id) VALUES('Sintética',$1) RETURNING id",[a])).rows[0].id;
  await pool.query('INSERT INTO shared_notes(note_id,owner_id,shared_with_id) VALUES($1,$2,$3)',[note,a,b]);
  await runMigrations(options(db));
  expect((await pool.query('SELECT id,username,email,username_key,email_key FROM users WHERE id=$1',[a])).rows[0])
    .toEqual({id:a,username:' Ana ',email:' ANA@example.test ',username_key:'ana',email_key:'ana@example.test'});
  expect((await pool.query('SELECT owner_id,shared_with_id FROM shared_notes')).rows).toEqual([{owner_id:a,shared_with_id:b}]);
});
it('base vacía y antigua convergen en esquema y claves', async () => {
  const fresh = await createEmptyDb();
  try {
    await applyHistorically(db.connection);
    await pool.query("INSERT INTO users(username,email,password) VALUES('Ana','ANA@example.test','x')");
    await runMigrations(options(db));
    await runMigrations(options(fresh));
    await withClient(fresh.connection,c => c.query("INSERT INTO users(username,email,password) VALUES('Ana','ANA@example.test','x')"));
    const oldManifest = await withClient(db.connection,readManifest);
    const newManifest = await withClient(fresh.connection,readManifest);
    expect(diffManifests(oldManifest,newManifest)).toEqual([]);
    const sql = 'SELECT username,email,username_key,email_key FROM users';
    expect((await withClient(fresh.connection,c=>c.query(sql))).rows).toEqual((await pool.query(sql)).rows);
  } finally { await fresh.drop(); }
});
it('ledger repetible y SQL idempotente sin tocar baseline', async () => {
  await runMigrations(options(db));
  expect((await runMigrations(options(db))).applied).toEqual([]);
  const sql = fs.readFileSync(path.join(MIGRATIONS_DIR,'004_identidad_normalizada.sql'),'utf8');
  await withClient(db.connection,async client=>{
    await client.query('BEGIN');
    try { await client.query(sql); await client.query('COMMIT'); }
    catch(error) { await client.query('ROLLBACK'); throw error; }
  });
  expect((await pool.query("SELECT count(*)::int AS n FROM schema_migrations WHERE version='004'")).rows[0].n).toBe(1);
});
it.each([
  ['nombre duplicado', [['Ana','a@example.test'],[' ana ','b@example.test']]],
  ['email duplicado', [['Ana','A@example.test'],['Bea',' a@example.test ']]],
  ['nombre vacío', [[' ','a@example.test']]],
  ['email vacío', [['Ana',' ']]],
  ['nombre incompatible', [['éva','a@example.test']]],
  ['email inválido', [['Ana','invalido']]],
])('bloquea %s sin rellenar parcialmente ni anotar 004', async (_label, rows) => {
  await applyHistorically(db.connection);
  for (const [name,email] of rows) await pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3)',[name,email,'x']);
  await expect(runMigrations(options(db))).rejects.toMatchObject({code:'23514'});
  expect((await pool.query("SELECT count(*)::int AS n FROM schema_migrations WHERE version='004'")).rows[0].n).toBe(0);
  expect((await pool.query("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name='users' AND column_name='username_key'")).rows[0].n).toBe(0);
  expect((await pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n).toBe(rows.length);
});
it('la base impide claves falsas y recalcula al editar', async () => {
  await runMigrations(options(db));
  const id = (await insert('Ana','ANA@example.test')).rows[0].id;
  await expect(pool.query("UPDATE users SET username_key='otra' WHERE id=$1",[id])).rejects.toMatchObject({code:'428C9'});
  await pool.query("UPDATE users SET username=' Bea ',email=' BEA@example.test ' WHERE id=$1",[id]);
  expect((await pool.query('SELECT username_key,email_key FROM users WHERE id=$1',[id])).rows[0])
    .toEqual({username_key:'bea',email_key:'bea@example.test'});
  await expect(pool.query("UPDATE users SET username=' ' WHERE id=$1",[id])).rejects.toMatchObject({code:'23514'});
});
it.each(['username','email'])('dos altas concurrentes chocan por %s', async field => {
  await runMigrations(options(db));
  const args = field==='username'
    ? [['Ana','a@example.test'],[' ANA ','b@example.test']]
    : [['Ana','a@example.test'],['Bea',' A@example.test ']];
  const results = await Promise.allSettled(args.map(([name,email])=>insert(name,email)));
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  expect(results.filter(r=>r.status==='rejected')).toHaveLength(1);
  expect((results.find(r=>r.status==='rejected') as PromiseRejectedResult).reason.code).toBe('23505');
  expect((await pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n).toBe(1);
});
it.each(['username','email'])('dos ediciones concurrentes chocan por %s', async field => {
  await runMigrations(options(db));
  const a=(await insert('Ana','a@example.test')).rows[0].id;
  const b=(await insert('Bea','b@example.test')).rows[0].id;
  const values=field==='username' ? ['Nueva',' NUEVA '] : ['nueva@example.test',' NUEVA@example.test '];
  const results=await Promise.allSettled([a,b].map((id,i)=>
    pool.query('UPDATE users SET '+field+'=$1 WHERE id=$2',[values[i],id])));
  expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  expect((results.find(r=>r.status==='rejected') as PromiseRejectedResult).reason.code).toBe('23505');
});
~~~

- [ ] **Step 2: Ejecutar y observar el rojo.**

~~~bash
(cd backend && npm run test:pg -- src/__tests__/pg/identityMigration.test.ts)
~~~

Esperado en el gate PG: código 1 por columnas/migración ausentes y colisiones aceptadas; 14 casos nuevos. No sustituir estas carreras por mocks.

- [ ] **Step 3: Implementación mínima.** Crear `004_identidad_normalizada.sql`:

~~~sql
LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE;

DO $identity$
BEGIN
  IF EXISTS (
    SELECT 1 FROM users
    WHERE btrim(username) !~ '^[A-Za-z0-9_-]{3,50}$'
       OR btrim(email) !~* $email$^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$$email$
  ) OR EXISTS (
    SELECT 1 FROM users GROUP BY lower(btrim(username)) HAVING count(*) > 1
  ) OR EXISTS (
    SELECT 1 FROM users GROUP BY lower(btrim(email)) HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'identidad_bloqueada' USING ERRCODE = '23514';
  END IF;
END
$identity$;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS username_key text GENERATED ALWAYS AS (lower(btrim(username))) STORED,
  ADD COLUMN IF NOT EXISTS email_key text GENERATED ALWAYS AS (lower(btrim(email))) STORED;
ALTER TABLE users ALTER COLUMN username_key SET NOT NULL;
ALTER TABLE users ALTER COLUMN email_key SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS users_username_key_unique ON users(username_key);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key_unique ON users(email_key);

DO $identity$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='users'::regclass AND conname='users_identity_valid') THEN
    ALTER TABLE users ADD CONSTRAINT users_identity_valid CHECK (
      username_key <> '' AND email_key <> ''
      AND btrim(username) ~ '^[A-Za-z0-9_-]{3,50}$'
      AND btrim(email) ~* $email$^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$$email$
    );
  END IF;
END
$identity$;
~~~

No hay control de transacción de primer nivel. Los BEGIN internos de DO están permitidos por el README. El runner toma su cerrojo, abre la transacción y anota 004 solo al confirmar. Las columnas generadas hacen el backfill sin UPDATE de visibles ni disparo artificial de updated_at. El bloqueo impide nuevas escrituras entre comprobación y restricciones; después mandan los índices únicos. La expresión regular de email es la de zod 4.1.13 ya fijado, con igualdad por minúsculas y recorte, sin reglas de proveedor.

Aislar los fixtures de `pg/migrate.test.ts`, que prueban el runner con 004 sintética. Cambiar la importación `migrationsWith` a `migrationsWith as copyMigrations`. Añadir antes de `const options`:

~~~ts
const fixtureDirs: string[] = [];
function migrationsWith(extra: Record<string,string>): string {
  const dir = copyMigrations({});
  fixtureDirs.push(dir);
  for (const file of fs.readdirSync(dir)) {
    if (file.endsWith('.sql') && file.slice(0,3) > '003') fs.unlinkSync(path.join(dir,file));
  }
  for (const [file,sql] of Object.entries(extra)) fs.writeFileSync(path.join(dir,file),sql);
  return dir;
}
const runnerBaselineDir = migrationsWith({});
afterAll(() => {
  for (const dir of fixtureDirs) fs.rmSync(dir,{recursive:true,force:true});
});
~~~

En `options`, sustituir únicamente `migrationsDir: MIGRATIONS_DIR` por `migrationsDir: runnerBaselineDir`. Los casos del runner conservan sus nombres, expectativas y pruebas de cerrojo, checksum, transacción y adopción. `createTestDb` sigue ejecutando todas las migraciones reales. La nueva suite prueba específicamente B-M1; no se excluye 004 del gate de aplicación.

- [ ] **Step 4: Verde, manifiesto, formato y tipos.**

~~~bash
frontend/node_modules/.bin/prettier --write backend/src/__tests__/pg/identityMigration.test.ts backend/src/__tests__/pg/migrate.test.ts
(cd backend && npm run test:pg)
(cd backend && npm run migrate:manifest:check)
(cd backend && npm run typecheck)
git diff -- backend/migrations/000_baseline.sql backend/migrations/001_add_token_tables.sql backend/migrations/002_note_groups_fk_index.sql backend/migrations/003_db_constraints.sql backend/migrations/baseline-manifest.json
~~~

Esperado: formato y typecheck código 0; PG 5 suites/54 casos verdes; manifiesto código 0, «baseline-manifest.json coincide con 000 a 003 aplicadas en limpio»; diff vacío. Prettier no tiene parser SQL instalado: no se le pasa SQL ni se instala uno. Variación: backend +0/+0, PG +1/+14, frontend +0/+0. Acumulado: 48/467, 5/54, 22/120.

- [ ] **Step 5: Commit.**

~~~bash
git add backend/migrations/004_identidad_normalizada.sql backend/src/__tests__/pg/identityMigration.test.ts backend/src/__tests__/pg/migrate.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(identidad): impone claves normalizadas únicas en PostgreSQL"
~~~

Esperado: un commit con esos tres archivos.

### Task 5.3: Accesos por email normalizado y conflicto seguro

**Files:** modificar `backend/src/validation/schemas/user.schema.ts`, `backend/src/controllers/auth.controller.ts`, `backend/src/controllers/accountController.ts`, `backend/src/controllers/passwordController.ts`, `backend/src/controllers/usergroup/GroupMemberController.ts`, `backend/src/__tests__/auth.controller.test.ts` y `backend/src/__tests__/password.controller.test.ts`; crear `backend/src/__tests__/identityAuth.test.ts` y `backend/src/__tests__/pg/identityApi.test.ts`.

**Interfaces:**

- Consumes: B-M1, esquemas parseados B4, contraseñas actuales sin transformar, `ConflictError` ya existente y servicio de correo de A2.
- Produces: registro y edición con 409 cerrado para 23505; login y reset por `email_key`; correo al destino almacenado normalizado, sin elegir la primera de varias cuentas.

- [ ] **Step 1: Pruebas rojas.** Crear `identityAuth.test.ts`:

~~~ts
import { Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { pool } from '../database';
import { register, login } from '../controllers/auth.controller';
import { accountController } from '../controllers/accountController';
import { passwordController } from '../controllers/passwordController';
import { emailService } from '../services/emailService';
import { registerSchema, loginSchema, updateUserSchema, requestResetSchema } from '../validation/schemas/user.schema';
jest.mock('../database',()=>({pool:{query:jest.fn()}}));
jest.mock('bcrypt',()=>({hash:jest.fn(async()=> 'hash_sintetico'),compare:jest.fn(async()=>true)}));
jest.mock('../services/emailService',()=>({emailService:{sendPasswordResetEmail:jest.fn(async()=>true)}}));
const q=pool.query as jest.Mock;
const res=()=>({status:jest.fn().mockReturnThis(),json:jest.fn(),cookie:jest.fn()}) as unknown as Response;
const req=(body: object)=>({body,user:{id:'550e8400-e29b-41d4-a716-446655440000'}}) as Request;
beforeEach(()=>{q.mockReset();});
it('recorta identidad ASCII y conserva visibles y contraseña literal',()=>{
  expect(registerSchema.parse({username:' Ana ',email:' ANA@example.test ',password:' Clave123 '}))
    .toEqual({username:'Ana',email:'ANA@example.test',password:' Clave123 '});
  expect(loginSchema.parse({email:' ANA@example.test ',password:' vieja '}))
    .toEqual({email:'ANA@example.test',password:' vieja '});
  expect(updateUserSchema.parse({email:' ANA@example.test ',currentPassword:' vieja '}))
    .toEqual({email:'ANA@example.test',currentPassword:' vieja '});
});
it('rechaza correo inválido sin aplicar reglas de proveedor',()=>{
  expect(requestResetSchema.safeParse({email:'a..b@example.test'}).success).toBe(false);
  expect(requestResetSchema.parse({email:' A+B@example.test '})).toEqual({email:'A+B@example.test'});
});
it('registro 23505 produce 409 sin detalle de otra cuenta',async()=>{
  q.mockRejectedValueOnce(Object.assign(new Error('SEÑUELO_otro_email'),{code:'23505',detail:'SEÑUELO'}));
  const next=jest.fn();
  await register(req({username:'Ana',email:'a@example.test',password:'Clave123'}),res(),next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({statusCode:409,message:'El usuario o correo ya existe',code:'USER_EXISTS'}));
  expect(next.mock.calls[0][0].message).not.toContain('SEÑUELO');
});
it('edición 23505 produce el mismo conflicto cerrado',async()=>{
  q.mockResolvedValueOnce({rows:[{username:'Ana',email:'a@example.test',password:'hash'}]})
    .mockRejectedValueOnce(Object.assign(new Error('SEÑUELO'),{code:'23505'}));
  const next=jest.fn();
  await accountController.updateUser(req({username:'Bea',currentPassword:' vieja '}),res(),next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({statusCode:409,message:'El usuario o correo ya existe'}));
});
it('login consulta la clave SQL y no transforma la contraseña',async()=>{
  q.mockResolvedValueOnce({rows:[{id:'u',username:'Ana',email:'ana@example.test',password:'hash'}]})
    .mockResolvedValueOnce({rows:[]}).mockResolvedValueOnce({rows:[]});
  await login(req({email:' ANA@example.test ',password:' vieja '}),res(),jest.fn());
  expect(q).toHaveBeenCalledWith(expect.stringContaining('email_key = lower(btrim($1))'),[' ANA@example.test ']);
  expect(bcrypt.compare).toHaveBeenCalledWith(' vieja ','hash');
});
it('reset usa la clave y el destino almacenado',async()=>{
  q.mockResolvedValueOnce({rows:[{id:'u',username:'Ana',email:'ana@example.test'}]})
    .mockResolvedValueOnce({rows:[]});
  await passwordController.requestReset(req({email:' ANA@example.test '}),res());
  expect(q.mock.calls[0]).toEqual([expect.stringContaining('email_key = lower(btrim($1))'),[' ANA@example.test ']]);
  expect(emailService.sendPasswordResetEmail).toHaveBeenCalledWith('ana@example.test',expect.any(String),'Ana');
});
it('edición parcial conserva identidad y compara contraseña literal',async()=>{
  q.mockResolvedValueOnce({rows:[{username:'Ana',email:'a@example.test',password:'hash'}]})
    .mockResolvedValueOnce({rows:[{id:'u',username:'Ana',email:'a@example.test',profile_image:null}]});
  await accountController.updateUser(req({currentPassword:' vieja ',newPassword:' Nueva123 '}),res(),jest.fn());
  expect(bcrypt.compare).toHaveBeenCalledWith(' vieja ','hash');
  expect(bcrypt.hash).toHaveBeenCalledWith(' Nueva123 ',10);
  expect(q.mock.calls[1][1].slice(0,2)).toEqual(['Ana','a@example.test']);
});
~~~

Crear `pg/identityApi.test.ts`. Esta suite se ampliará en 5.4 y 5.5; sus conexiones y datos son propios. No simula PostgreSQL:

~~~ts
import request from 'supertest';
import { Express } from 'express';
import { Pool } from 'pg';
import { TestDb, createTestDb } from '../helpers/testDb';
let db: TestDb, app: Express, appPool: Pool;
const previousDb=process.env.DB_NAME;
const H={'X-Requested-With':'XMLHttpRequest'};
beforeAll(async()=>{
  db=await createTestDb();
  process.env.DB_NAME=db.name;
  jest.resetModules();
  ({pool:appPool}=await import('../../database'));
  app=(await import('../../app')).createApp();
});
beforeEach(async()=>{await db.pool.query('TRUNCATE users CASCADE');});
afterAll(async()=>{
  if(appPool) await appPool.end();
  if(previousDb===undefined) delete process.env.DB_NAME; else process.env.DB_NAME=previousDb;
  if(db) await db.drop();
});
const signup=(username:string,email:string)=>request(app).post('/api/auth/register').set(H).send({username,email,password:'Clave123'});
async function actor(username:string,email:string) {
  const created=await signup(username,email);
  expect(created.status).toBe(201);
  const login=await request(app).post('/api/auth/login').set(H).send({email,password:'Clave123'});
  expect(login.status).toBe(200);
  return {id:created.body.user.id as string,auth:{Authorization:'Bearer '+login.body.token}};
}
it.each(['username','email'])('altas HTTP concurrentes: un 201 y un 409 por %s',async field=>{
  const results=await Promise.all(field==='username'
    ? [signup('Ana','a@example.test'),signup(' ANA ','b@example.test')]
    : [signup('Ana','a@example.test'),signup('Bea',' A@example.test ')]);
  expect(results.map(r=>r.status).sort()).toEqual([201,409]);
  const conflict=results.find(r=>r.status===409)!;
  expect(JSON.stringify(conflict.body)).not.toContain('example.test');
  expect((await db.pool.query('SELECT count(*)::int AS n FROM users')).rows[0].n).toBe(1);
});
it('login y edición usan claves y conservan la identidad devuelta',async()=>{
  const a=await actor('Ana','ANA@example.test');
  const login=await request(app).post('/api/auth/login').set(H).send({email:' ana@EXAMPLE.test ',password:'Clave123'});
  expect(login.status).toBe(200);
  expect(login.body.user.id).toBe(a.id);
  const saved=await request(app).put('/api/account/update').set(H).set(a.auth)
    .send({username:'Nueva',email:' NUEVA@example.test ',currentPassword:'Clave123'});
  expect(saved.status).toBe(200);
  expect(saved.body.user).toMatchObject({id:a.id,username:'Nueva',email:'NUEVA@example.test'});
  expect((await db.pool.query('SELECT username_key,email_key FROM users WHERE id=$1',[a.id])).rows[0])
    .toEqual({username_key:'nueva',email_key:'nueva@example.test'});
});
it('ediciones HTTP concurrentes reciben un conflicto seguro',async()=>{
  const a=await actor('Ana','a@example.test'), b=await actor('Bea','b@example.test');
  const results=await Promise.all([a,b].map((u,i)=>request(app).put('/api/account/update').set(H).set(u.auth)
    .send({username:i?' NUEVA ':'Nueva',currentPassword:'Clave123'})));
  expect(results.map(r=>r.status).sort()).toEqual([200,409]);
  expect(JSON.stringify(results.find(r=>r.status===409)!.body)).not.toContain('example.test');
});
~~~

- [ ] **Step 2: Ejecutar y observar el rojo.**

~~~bash
(cd backend && npm test -- --runInBand src/__tests__/identityAuth.test.ts)
(cd backend && npm run test:pg -- src/__tests__/pg/identityApi.test.ts)
~~~

Esperado: código 1 por falta de recorte, búsquedas con email visible y conflicto 400/500; PG no debe fallar por ausencia del servidor.

- [ ] **Step 3: Implementación mínima.** En `user.schema.ts`, sustituir `emailSchema` por:

~~~ts
const emailSchema = z.string()
  .transform(value => value.replace(/^ +| +$/g,''))
  .pipe(z.string().email('Formato de email inválido').min(1,'El email es requerido'));
~~~

En `usernameSchema`, insertar `.transform(value => value.replace(/^ +| +$/g,''))` después de `z.string()` y envolver la cadena de `.min(3)...max(50)...regex(...)` existente en `.pipe(z.string()...)`. El símbolo completo queda:

~~~ts
const usernameSchema = z.string()
  .transform(value => value.replace(/^ +| +$/g,''))
  .pipe(z.string()
    .min(3,'El nombre de usuario debe tener al menos 3 caracteres')
    .max(50,'El nombre de usuario no puede exceder 50 caracteres')
    .regex(/^[a-zA-Z0-9_-]+$/,'El nombre de usuario solo puede contener letras, números, guiones y guiones bajos'));
~~~

No modificar los esquemas de contraseña. En `auth.controller.ts`, añadir `ConflictError` a la importación de `../errors`, cambiar el retorno del catch de registro por:

~~~ts
return next(new ConflictError('El usuario o correo ya existe', 'USER_EXISTS'));
~~~

Sustituir la consulta de login por:

~~~ts
const result = await pool.query(
  'SELECT id, username, email, password, profile_image, created_at FROM users WHERE email_key = lower(btrim($1))',
  [email]
);
~~~

En `accountController.updateUser`, sustituir `let values = [username, email]` por:

~~~ts
let values = [username ?? user.username, email ?? user.email];
~~~

Añadir `ConflictError` a su importación de `../errors/AppError` y sustituir únicamente el catch de `updateUser` por:

~~~ts
} catch (error) {
  if ((error as {code?:string})?.code === '23505')
    return next(new ConflictError('El usuario o correo ya existe','USER_EXISTS'));
  next(error);
}
~~~

En `passwordController.requestReset`, sustituir la consulta de usuario y el envío:

~~~ts
const userResult = await pool.query(
  'SELECT id, username, email_key AS email FROM users WHERE email_key = lower(btrim($1))',
  [email]
);
~~~

~~~ts
await emailService.sendPasswordResetEmail(user.email, resetToken, user.username);
~~~

En la consulta histórica de `GroupMemberController.inviteUserByEmail`, sustituir `WHERE email = $1` por `WHERE email_key = lower(btrim($1))`. La tarea 5.5 retirará ese acceso al cambiar la ruta a id. Ningún acceso de identidad por email queda sin normalizar durante esta transición.

Adaptar las dos expectativas existentes con estas sustituciones exactas; no cambiar nombres ni eliminar casos:

~~~bash
node <<'NODE'
const fs=require('fs');
const a='backend/src/__tests__/auth.controller.test.ts';
let s=fs.readFileSync(a,'utf8');
s=s.replace("message: 'El usuario o correo ya existe',\n          statusCode: 400", "message: 'El usuario o correo ya existe',\n          statusCode: 409");
fs.writeFileSync(a,s);
const p='backend/src/__tests__/password.controller.test.ts';
s=fs.readFileSync(p,'utf8').replace("{ id: 'user-id-1', username: 'testuser' }","{ id: 'user-id-1', username: 'testuser', email: 'user@example.com' }");
fs.writeFileSync(p,s);
NODE
~~~

Esperado: código 0; el caso de usuario duplicado conserva mensaje y ahora exige 409. El reset sigue enviando al usuario encontrado. `settingsAccountSync`, épocas de sesión y cierre inmediato se ejecutan sin modificaciones.

- [ ] **Step 4: Verde, formato y tipos.**

~~~bash
frontend/node_modules/.bin/prettier --write backend/src/validation/schemas/user.schema.ts backend/src/controllers/auth.controller.ts backend/src/controllers/accountController.ts backend/src/controllers/passwordController.ts backend/src/controllers/usergroup/GroupMemberController.ts backend/src/__tests__/auth.controller.test.ts backend/src/__tests__/password.controller.test.ts backend/src/__tests__/identityAuth.test.ts backend/src/__tests__/pg/identityApi.test.ts
(cd backend && npm test -- --runInBand src/__tests__/identityAuth.test.ts src/__tests__/auth.controller.test.ts src/__tests__/account.controller.test.ts src/__tests__/password.controller.test.ts src/__tests__/validation.test.ts src/__tests__/logSinks.test.ts)
(cd backend && npm run test:pg)
(cd backend && npm run typecheck)
~~~

Esperado: código 0, siete casos unitarios nuevos, cuatro HTTP/PG nuevos y ninguna regresión de los casos existentes. Variación: backend +1/+7, PG +1/+4, frontend +0/+0. Acumulado: 49/474, 6/58, 22/120.

- [ ] **Step 5: Commit.**

~~~bash
git add backend/src/validation/schemas/user.schema.ts backend/src/controllers/auth.controller.ts backend/src/controllers/accountController.ts backend/src/controllers/passwordController.ts backend/src/controllers/usergroup/GroupMemberController.ts backend/src/__tests__/auth.controller.test.ts backend/src/__tests__/password.controller.test.ts backend/src/__tests__/identityAuth.test.ts backend/src/__tests__/pg/identityApi.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(identidad): normaliza accesos y devuelve conflictos seguros"
~~~

Esperado: un commit con esos nueve archivos.

### Task 5.4: Búsqueda exacta autenticada sin directorio de datos personales

**Files:** modificar `backend/src/validation/schemas/operations.schema.ts`, `backend/src/controllers/note/NoteSharingController.ts`, `backend/src/controllers/usergroup/GroupMemberController.ts`, `backend/src/__tests__/noteSharing.controller.test.ts` y `backend/src/__tests__/pg/identityApi.test.ts`; crear `backend/src/__tests__/recipientSearch.test.ts`.

**Interfaces:**

- Consumes: `username_key`, rutas autenticadas actuales `GET /api/notes/users?query=` y `GET /api/user-groups/:id/search-users?q=`, validación B4.
- Produces: cero o un destinatario `{id,username}`, sin email ni perfil; comparación SQL por igualdad. Mantener el requisito de pertenencia al grupo y excluir miembros ya presentes.

- [ ] **Step 1: Pruebas rojas.** Crear `recipientSearch.test.ts`:

~~~ts
import express from 'express';
import request from 'supertest';
import { pool } from '../database';
import notes from '../routes/noteRoutes';
import groups from '../routes/userGroupsRoutes';
import { errorHandler } from '../middleware/errorHandler';
jest.mock('../database',()=>({pool:{query:jest.fn(),connect:jest.fn()}}));
jest.mock('../middleware/auth',()=>({
  authenticateToken:(req:express.Request,res:express.Response,next:express.NextFunction)=>{
    if(!req.headers.authorization) return res.sendStatus(401);
    req.user={id:'550e8400-e29b-41d4-a716-446655440000',email:'actor@example.test'};
    next();
  },
}));
const id='550e8400-e29b-41d4-a716-446655440001';
const app=express();
app.use('/notes',notes); app.use('/groups',groups); app.use(errorHandler);
const q=pool.query as jest.Mock;
beforeEach(()=>q.mockReset());
it.each([
  '/notes/users?query=%25','/notes/users?query=ana&query=bea','/notes/users?query=ab',
  '/groups/'+id+'/search-users?q=%25','/groups/'+id+'/search-users?q=ana&q=bea','/groups/'+id+'/search-users?q=ab',
])('rechaza query inválida antes de SQL: %s',async url=>{
  expect((await request(app).get(url).set('Authorization','doble')).status).toBe(400);
  expect(q).not.toHaveBeenCalled();
});
it.each(['/notes/users?query=ana','/groups/'+id+'/search-users?q=ana'])('requiere autenticación: %s',async url=>{
  expect((await request(app).get(url)).status).toBe(401);
  expect(q).not.toHaveBeenCalled();
});
it('nota usa igualdad literal y proyecta solo id y nombre',async()=>{
  q.mockResolvedValueOnce({rows:[{id,username:'A_B',email:'SEÑUELO',profile_image:'SEÑUELO'}]});
  const r=await request(app).get('/notes/users').query({query:' A_B '}).set('Authorization','doble');
  expect(r.body).toEqual({users:[{id,username:'A_B'}]});
  expect(q.mock.calls[0][0]).toContain('username_key = lower(btrim($1))');
  expect(q.mock.calls[0][0]).not.toMatch(/ILIKE|LIKE/);
  expect(q.mock.calls[0][1]).toEqual(['A_B']);
});
it('grupo filtra membresía en SQL y no proyecta perfil',async()=>{
  q.mockResolvedValueOnce({rows:[{is_member:true}]})
    .mockResolvedValueOnce({rows:[{id,username:'Ana',profile_image:'SEÑUELO',email:'SEÑUELO'}]});
  const r=await request(app).get('/groups/'+id+'/search-users?q=ana').set('Authorization','doble');
  expect(r.body).toEqual({users:[{id,username:'Ana'}]});
  expect(q.mock.calls[1][0]).toContain('NOT EXISTS');
  expect(q.mock.calls[1][0]).toContain('username_key = lower(btrim($1))');
  expect(q.mock.calls[1][1]).toEqual(['ana',id]);
});
it('un ajeno no busca destinatarios del grupo',async()=>{
  q.mockResolvedValueOnce({rows:[{is_member:false}]});
  expect((await request(app).get('/groups/'+id+'/search-users?q=ana').set('Authorization','doble')).status).toBe(403);
  expect(q).toHaveBeenCalledTimes(1);
});
~~~

Añadir estos tres casos al final de `pg/identityApi.test.ts`, usando su app y base reales:

~~~ts
it('ambas búsquedas deniegan al anónimo',async()=>{
  expect((await request(app).get('/api/notes/users?query=ana')).status).toBe(401);
  expect((await request(app).get('/api/user-groups/550e8400-e29b-41d4-a716-446655440001/search-users?q=ana')).status).toBe(401);
});
it('igualdad normalizada exacta, guion bajo literal y respuesta mínima',async()=>{
  const a=await actor('Actor','actor@example.test');
  const target=await actor('A_B','ab@example.test');
  await signup('AxB','axb@example.test');
  const exact=await request(app).get('/api/notes/users').set(a.auth).query({query:' a_b '});
  expect(exact.body).toEqual({users:[{id:target.id,username:'A_B'}]});
  expect((await request(app).get('/api/notes/users?query=Act').set(a.auth)).body).toEqual({users:[]});
  for(const query of ['query=%25','query=a_b&query=AxB']) {
    expect((await request(app).get('/api/notes/users?'+query).set(a.auth)).status).toBe(400);
  }
});
it('búsqueda de grupo requiere pertenencia y excluye miembros',async()=>{
  const a=await actor('Actor','actor@example.test'), b=await actor('Bea','b@example.test');
  const group=(await db.pool.query("INSERT INTO user_groups(name,owner_id) VALUES('Sintético',$1) RETURNING id",[a.id])).rows[0].id;
  await db.pool.query("INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,'owner')",[group,a.id]);
  const url='/api/user-groups/'+group+'/search-users';
  expect((await request(app).get(url).set(b.auth).query({q:'Actor'})).status).toBe(403);
  expect((await request(app).get(url).set(a.auth).query({q:'Actor'})).body).toEqual({users:[]});
  expect((await request(app).get(url).set(a.auth).query({q:' bEA '})).body)
    .toEqual({users:[{id:b.id,username:'Bea'}]});
});
~~~

- [ ] **Step 2: Ejecutar y observar el rojo.**

~~~bash
(cd backend && npm test -- --runInBand src/__tests__/recipientSearch.test.ts)
(cd backend && npm run test:pg -- src/__tests__/pg/identityApi.test.ts)
~~~

Esperado: código 1 por prefijos, comodines, query de dos caracteres y perfil en la respuesta de grupo. La suite PG tiene ahora siete casos.

- [ ] **Step 3: Implementación mínima.** Sustituir `searchUsersQuery` y `searchGroupUsersQuery` en `operations.schema.ts`:

~~~ts
const exactUsername = z.string().max(100)
  .transform(value=>value.replace(/^ +| +$/g,''))
  .pipe(z.string().min(3).max(50).regex(/^[A-Za-z0-9_-]+$/));
export const searchUsersQuery = z.object({query:exactUsername}).strict();
export const searchGroupUsersQuery = z.object({q:exactUsername}).strict();
~~~

Sustituir `NoteSharingController.searchUsers` completo:

~~~ts
async searchUsers(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!searchUsersQuery.safeParse(req.query).success)
      throw new BadRequestError('Nombre de usuario inválido');
    const {query}=queryInput(req,searchUsersQuery);
    const result=await pool.query(
      'SELECT id, username FROM users WHERE username_key = lower(btrim($1)) LIMIT 1',[query]
    );
    res.json({users:result.rows.slice(0,1).map(row=>({id:row.id,username:row.username}))});
  } catch(error) { next(error); }
}
~~~

Sustituir `GroupMemberController.searchUsers` completo:

~~~ts
async searchUsers(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    if (!searchGroupUsersQuery.safeParse(req.query).success)
      throw new BadRequestError('Nombre de usuario inválido');
    const {q:query}=queryInput(req,searchGroupUsersQuery);
    const groupId=req.params.id;
    const membership=await pool.query(
      'SELECT EXISTS(SELECT 1 FROM group_members WHERE group_id=$1 AND user_id=$2) AS is_member',
      [groupId,req.user!.id]
    );
    if (!membership.rows[0]?.is_member) throw new ForbiddenError('No tienes acceso a este grupo');
    const result=await pool.query(
      'SELECT u.id, u.username FROM users u WHERE u.username_key = lower(btrim($1)) '+
      'AND NOT EXISTS (SELECT 1 FROM group_members m WHERE m.group_id=$2 AND m.user_id=u.id) LIMIT 1',
      [query,groupId]
    );
    res.json({users:result.rows.slice(0,1).map(row=>({id:row.id,username:row.username}))});
  } catch(error) { next(error); }
}
~~~

En el caso `devuelve usuarios sin campo email (protección PII)` de `noteSharing.controller.test.ts`, sustituir `query: 'ali'` por `query: 'alice'` y el fixture `users` por:

~~~ts
const users = [{ id: 'u1', username: 'alice' }];
~~~

Cambiar su `rowCount: 2` a `rowCount: 1`. Mantener todas sus aserciones. Los casos de query ausente/corta siguen esperando 400, también en llamadas directas al controlador. Ninguna ruta nueva ni límite configurable ficticio.

- [ ] **Step 4: Verde, formato y tipos.**

~~~bash
frontend/node_modules/.bin/prettier --write backend/src/validation/schemas/operations.schema.ts backend/src/controllers/note/NoteSharingController.ts backend/src/controllers/usergroup/GroupMemberController.ts backend/src/__tests__/noteSharing.controller.test.ts backend/src/__tests__/recipientSearch.test.ts backend/src/__tests__/pg/identityApi.test.ts
(cd backend && npm test -- --runInBand src/__tests__/recipientSearch.test.ts src/__tests__/noteSharing.controller.test.ts src/__tests__/operations.schema.test.ts)
(cd backend && npm run test:pg -- src/__tests__/pg/identityApi.test.ts)
(cd backend && npm run typecheck)
~~~

Esperado: código 0, once casos unitarios nuevos y siete PG en la suite dirigida, tres nuevos. Variación: backend +1/+11, PG +0/+3, frontend +0/+0. Acumulado: 50/485, 6/61, 22/120.

- [ ] **Step 5: Commit.**

~~~bash
git add backend/src/validation/schemas/operations.schema.ts backend/src/controllers/note/NoteSharingController.ts backend/src/controllers/usergroup/GroupMemberController.ts backend/src/__tests__/noteSharing.controller.test.ts backend/src/__tests__/recipientSearch.test.ts backend/src/__tests__/pg/identityApi.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(privacidad): busca destinatarios por nombre exacto"
~~~

Esperado: un commit con esos seis archivos.

### Task 5.5: Concesiones y altas de miembros reciben exclusivamente ids

**Files:** modificar `backend/src/validation/schemas/operations.schema.ts`, `backend/src/validation/schemas/group.schema.ts`, `backend/src/controllers/note/NoteSharingController.ts`, `backend/src/controllers/usergroup/GroupMemberController.ts`, `backend/src/__tests__/noteSharing.controller.test.ts`, `backend/src/__tests__/groupMember.controller.test.ts`, `backend/src/__tests__/operations.schema.test.ts`, `backend/src/__tests__/writeContracts.routes.test.ts`, `backend/src/__tests__/validation.test.ts` y `backend/src/__tests__/pg/identityApi.test.ts`; crear `backend/src/__tests__/recipientMutations.test.ts`.

**Interfaces:**

- Consumes: selección resuelta a id, validación estricta, permisos actuales y transacción de miembros con rollback esperado antes de liberar.
- Produces: `recipientUserId` en compartir, editar permisos, añadir miembro y el alias antiguo `/:id/invite`. Ningún nombre o email permite seleccionar destinatario al escribir.

El endpoint histórico invite sigue siendo un alta inmediata de miembro hasta B14, igual que members; `/:id/invite` pasa de HTTP 200 a 201 al delegar en `addGroupMember`, y no tiene llamador en el frontend. No se inventan ahora invitaciones pendientes ni se presenta ese alta como aceptación: B14 añadirá sus cinco estados y retirará el alias/nombre interno histórico. Se adelanta a B5 el rechazo de su payload email para satisfacer el cierre de rutas antiguas de la spec 3.1. El método y el esquema conservan provisionalmente su nombre interno `inviteUserByEmail`/`inviteByEmailSchema`, pero su único destinatario válido es un id; no queda búsqueda por email en ese camino.

- [ ] **Step 1: Pruebas rojas.** Crear `recipientMutations.test.ts`:

~~~ts
import express from 'express';
import request from 'supertest';
import { pool } from '../database';
import notes from '../routes/noteRoutes';
import groups from '../routes/userGroupsRoutes';
import { errorHandler } from '../middleware/errorHandler';
jest.mock('../database',()=>({pool:{query:jest.fn(),connect:jest.fn()}}));
jest.mock('../middleware/auth',()=>({
  authenticateToken:(req:express.Request,_res:express.Response,next:express.NextFunction)=>{
    req.user={id:'550e8400-e29b-41d4-a716-446655440000',email:'actor@example.test'}; next();
  },
}));
const id='550e8400-e29b-41d4-a716-446655440001';
const app=express(); app.use(express.json()); app.use('/notes',notes); app.use('/groups',groups); app.use(errorHandler);
const endpoints = [
  ['post','/notes/share',{noteId:id}],
  ['put','/notes/'+id+'/share-permissions',{canEdit:true}],
  ['post','/groups/'+id+'/members',{}],
  ['post','/groups/'+id+'/invite',{}],
] as const;
beforeEach(()=>{(pool.query as jest.Mock).mockReset();(pool.connect as jest.Mock).mockReset();});
it.each(endpoints.flatMap(([method,url,base])=>[
  [method,url,{...base,username:'Ana'}],
  [method,url,{...base,email:'ana@example.test'}],
  [method,url,{...base,recipientUserId:id,username:'Ana'}],
  [method,url,{...base,recipientUserId:'id_invalido'}],
] as const))('rechaza contrato antiguo o ambiguo %#',async(method,url,body)=>{
  const result=await request(app)[method](url).send(body);
  expect(result.status).toBe(400);
  expect(pool.query).not.toHaveBeenCalled();
  expect(pool.connect).not.toHaveBeenCalled();
});
~~~

Añadir estos dos casos a `pg/identityApi.test.ts`:

~~~ts
it('compartir y cambiar permisos conservan destino tras renombrar',async()=>{
  const a=await actor('Actor','actor@example.test'), b=await actor('Bea','b@example.test');
  const note=(await db.pool.query("INSERT INTO notes(title,user_id) VALUES('Sintética',$1) RETURNING id",[a.id])).rows[0].id;
  expect((await request(app).post('/api/notes/share').set(H).set(a.auth)
    .send({noteId:note,recipientUserId:b.id,canEdit:false,includeImages:false})).status).toBe(200);
  await db.pool.query("UPDATE users SET username='Renombrada' WHERE id=$1",[b.id]);
  await signup('Bea','nueva@example.test');
  expect((await request(app).put('/api/notes/'+note+'/share-permissions').set(H).set(a.auth)
    .send({recipientUserId:b.id,canEdit:true})).status).toBe(200);
  expect((await db.pool.query('SELECT shared_with_id,can_edit,include_images FROM shared_notes WHERE note_id=$1',[note])).rows)
    .toEqual([{shared_with_id:b.id,can_edit:true,include_images:false}]);
});
it('members e invite escriben ids con las mismas autorizaciones',async()=>{
  const a=await actor('Actor','actor@example.test'), b=await actor('Bea','b@example.test'), c=await actor('Celia','c@example.test');
  const group=(await db.pool.query("INSERT INTO user_groups(name,owner_id) VALUES('Sintético',$1) RETURNING id",[a.id])).rows[0].id;
  await db.pool.query("INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,'owner')",[group,a.id]);
  const root='/api/user-groups/'+group;
  expect((await request(app).post(root+'/invite').set(H).set(b.auth).send({recipientUserId:c.id})).status).toBe(403);
  expect((await request(app).post(root+'/members').set(H).set(a.auth).send({recipientUserId:b.id})).status).toBe(201);
  expect((await request(app).post(root+'/invite').set(H).set(a.auth).send({recipientUserId:c.id})).status).toBe(201);
  expect((await db.pool.query('SELECT user_id,role FROM group_members WHERE group_id=$1 AND user_id<>$2 ORDER BY user_id',[group,a.id])).rows)
    .toEqual([b.id,c.id].sort().map(user_id=>({user_id,role:'member'})));
});
~~~

- [ ] **Step 2: Ejecutar y observar el rojo.**

~~~bash
(cd backend && npm test -- --runInBand src/__tests__/recipientMutations.test.ts)
(cd backend && npm run test:pg -- src/__tests__/pg/identityApi.test.ts)
~~~

Esperado: código 1 porque las rutas antiguas todavía admiten username/email y rechazan ids. Dieciséis casos unitarios y nueve PG en la suite ampliada.

- [ ] **Step 3: Implementación mínima.** En `operations.schema.ts`, sustituir `shareBody` y `sharePermissionsBody`:

~~~ts
export const shareBody = z.object({
  noteId:uuid, recipientUserId:uuid,
  canEdit:z.boolean().default(false), includeImages:z.boolean().default(true),
}).strict();
export const sharePermissionsBody = z.object({
  recipientUserId:uuid, canEdit:z.boolean().optional(), includeImages:z.boolean().optional(),
}).strict().refine(data=>data.canEdit!==undefined || data.includeImages!==undefined,'Faltan permisos');
~~~

Eliminar el `const username` local de ese archivo, ya sin consumidores. En `group.schema.ts`, sustituir los dos esquemas:

~~~ts
export const addGroupMemberSchema = z.object({
  recipientUserId:z.string().uuid(),
  role:z.enum(['admin','member'],{
    error:'Rol debe ser admin o member (owner solo puede haber uno)',
  }).default('member'),
}).strict();
export const inviteByEmailSchema = z.object({recipientUserId:z.string().uuid()}).strict();
~~~

En `NoteSharingController.shareNote`, sustituir la desestructuración, la comprobación de campos y la consulta de destinatario por estos bloques; conservar el resto del método y su orden:

~~~ts
const {noteId,recipientUserId,includeImages=true,canEdit=false}=req.body;
~~~

~~~ts
if (!noteId || !recipientUserId || 'username' in req.body || 'email' in req.body)
  return next(new BadRequestError('Se requieren noteId y recipientUserId'));
~~~

~~~ts
const targetUser=await pool.query('SELECT id FROM users WHERE id = $1',[recipientUserId]);
~~~

En `updateSharedNotePermissions`, sustituir desestructuración y consulta:

~~~ts
const {recipientUserId,canEdit,includeImages}=req.body;
if (!recipientUserId || 'username' in req.body || 'email' in req.body)
  return next(new BadRequestError('Se requiere recipientUserId'));
~~~

~~~ts
const targetUser=await pool.query('SELECT id FROM users WHERE id = $1',[recipientUserId]);
~~~

Ambos métodos siguen tomando `sharedWithId` de la fila encontrada, comprobando existencia y permisos. Los ids recibidos son valores de consulta, nunca fragmentos SQL. La gestión completa de permisos, papelera y sus carreras queda en B6.

En `GroupMemberController.addGroupMember`, conservar BEGIN, todas las salidas con ROLLBACK, roles, consultas de membresía y finally/release; sustituir exactamente desestructuración, validación y búsqueda:

~~~ts
const {recipientUserId,role='member'}=req.body;
if (!recipientUserId || 'username' in req.body || 'email' in req.body) {
  await client.query('ROLLBACK');
  return next(new BadRequestError('El destinatario es obligatorio'));
}
~~~

~~~ts
const findUserResult=await client.query('SELECT id FROM users WHERE id = $1',[recipientUserId]);
~~~

Sustituir todo `inviteUserByEmail` por la delegación al camino transaccional:

~~~ts
async inviteUserByEmail(
  req: BodyRequest<typeof schema_group.inviteByEmailSchema>,
  res: Response, next: NextFunction
): Promise<void> {
  const memberReq=req as BodyRequest<typeof schema_group.addGroupMemberSchema>;
  memberReq.body={...req.body,role:'member'};
  await this.addGroupMember(memberReq,res,next);
}
~~~

El spread conserva cualquier campo prohibido en llamadas directas para que también lo rechace el control defensivo. HTTP ya lo rechazó en el esquema estricto.

Adaptar fixtures existentes mediante este comando, conservando todos los títulos y las comprobaciones del hotfix:

~~~bash
node <<'NODE'
const fs=require('fs');
function edit(file,work){fs.writeFileSync(file,work(fs.readFileSync(file,'utf8')));}
edit('backend/src/__tests__/noteSharing.controller.test.ts',s=>{
  for(const name of ['targetuser','unknownuser','nobody']) s=s.replaceAll("username: '"+name+"'","recipientUserId: OTHER_USER_ID");
  return s.replaceAll("username: 'myself'","recipientUserId: OWNER_ID");
});
edit('backend/src/__tests__/groupMember.controller.test.ts',s=>
  s.replace(/body: \{ username: '[^']+'/g,'body: { recipientUserId: MEMBER_ID'));
for(const f of ['operations.schema.test.ts','writeContracts.routes.test.ts']){
  edit('backend/src/__tests__/'+f,s=>s.replaceAll("username: 'ana'","recipientUserId: id"));
}
edit('backend/src/__tests__/validation.test.ts',s=>{
  for(const name of ['newmember','newadmin','someuser'])
    s=s.replaceAll("username: '"+name+"'","recipientUserId: '550e8400-e29b-41d4-a716-446655440001'");
  return s.replace("it('should reject invalid username characters', () => {",
    "it('should reject invalid username characters', () => {\n      // Título histórico: ahora se rechaza porque falta recipientUserId, no por los caracteres de username.");
});
NODE
~~~

Esperado: código 0. El caso histórico «should reject invalid username characters» conserva el título y el payload antiguo; el comentario aclara que ahora se rechaza por faltar recipientUserId, no por los caracteres de username; los casos de rol usan ahora un UUID válido para que el rechazo siga probando el rol. Las regresiones de booleanos conservan `canEdit: 'false'` con destinatario válido. Los casos «falta username» no contienen destinatario y siguen comprobando rollback antes de release; no se cambia su nombre.

- [ ] **Step 4: Verde, formato y tipos.**

~~~bash
frontend/node_modules/.bin/prettier --write backend/src/validation/schemas/operations.schema.ts backend/src/validation/schemas/group.schema.ts backend/src/controllers/note/NoteSharingController.ts backend/src/controllers/usergroup/GroupMemberController.ts backend/src/__tests__/noteSharing.controller.test.ts backend/src/__tests__/groupMember.controller.test.ts backend/src/__tests__/operations.schema.test.ts backend/src/__tests__/writeContracts.routes.test.ts backend/src/__tests__/validation.test.ts backend/src/__tests__/recipientMutations.test.ts backend/src/__tests__/pg/identityApi.test.ts
(cd backend && npm test -- --runInBand src/__tests__/recipientMutations.test.ts src/__tests__/noteSharing.controller.test.ts src/__tests__/groupMember.controller.test.ts src/__tests__/operations.schema.test.ts src/__tests__/writeContracts.routes.test.ts src/__tests__/validation.test.ts src/__tests__/groupAccess.test.ts src/__tests__/ownerExit.test.ts)
(cd backend && npm run test:pg -- src/__tests__/pg/identityApi.test.ts)
(cd backend && npm run typecheck)
rg -n 'WHERE (username|email) =|ILIKE' backend/src/controllers/note/NoteSharingController.ts backend/src/controllers/usergroup/GroupMemberController.ts backend/src/controllers/auth.controller.ts backend/src/controllers/passwordController.ts
~~~

Esperado: pruebas y typecheck código 0; nueve PG en la suite dirigida, dos nuevos. La búsqueda final no encuentra accesos antiguos, código 1. Variación: backend +1/+16, PG +0/+2, frontend +0/+0. Acumulado: 51/501, 6/63, 22/120.

- [ ] **Step 5: Commit.**

~~~bash
git add backend/src/validation/schemas/operations.schema.ts backend/src/validation/schemas/group.schema.ts backend/src/controllers/note/NoteSharingController.ts backend/src/controllers/usergroup/GroupMemberController.ts backend/src/__tests__/noteSharing.controller.test.ts backend/src/__tests__/groupMember.controller.test.ts backend/src/__tests__/operations.schema.test.ts backend/src/__tests__/writeContracts.routes.test.ts backend/src/__tests__/validation.test.ts backend/src/__tests__/recipientMutations.test.ts backend/src/__tests__/pg/identityApi.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(privacidad): exige destinatarios por id y devuelve 201 en invite"
~~~

Esperado: un commit con esos once archivos.

### Task 5.6: Selección reutilizable con cancelación y transporte por id

**Files:** crear `frontend/src/hooks/useRecipientSelection.ts`, `frontend/src/hooks/__tests__/useRecipientSelection.test.ts` y `frontend/src/services/__tests__/recipientTransport.test.ts`; modificar `frontend/src/services/api.ts`.

**Interfaces:**

- Consumes: las dos búsquedas de 5.4 y las mutaciones de 5.5.
- Produces: estado de selección explícita con id, debounce de 350 ms, AbortSignal, descarte por generación y caché de una sola consulta exacta por contexto. No se normaliza a minúsculas en cliente ni se usa su caché para decidir igualdad de cuentas.

- [ ] **Step 1: Pruebas rojas.** Crear `useRecipientSelection.test.ts`:

~~~ts
import { act, renderHook } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, jest } from '@jest/globals';
import { useRecipientSelection } from '../useRecipientSelection';
type Answer={users:{id:string;username:string}[]};
const ana={id:'a',username:'Ana'};
const mockSearch=jest.fn(async(_q:string,_signal?:AbortSignal):Promise<Answer>=>({users:[ana]}));
const mockGroup=jest.fn(async(_g:string,q:string,signal?:AbortSignal)=>mockSearch(q,signal));
jest.mock('../../services/api',()=>({
  noteService:{
    searchUsers:(q:string,s?:AbortSignal)=>mockSearch(q,s),
    searchGroupUsers:(g:string,q:string,s?:AbortSignal)=>mockGroup(g,q,s),
  },
}));
beforeEach(()=>{
  jest.useFakeTimers();
  mockSearch.mockReset().mockResolvedValue({users:[ana]});
  mockGroup.mockReset().mockImplementation(async(_g:string,q:string,signal?:AbortSignal)=>mockSearch(q,signal));
});
afterEach(()=>{jest.useRealTimers();});
const tick=async(ms=350)=>{await act(async()=>{jest.advanceTimersByTime(ms);});};
it('espera entrada válida y 350 ms antes de buscar',async()=>{
  const {result}=renderHook(()=>useRecipientSelection());
  act(()=>result.current.change('Ana'));
  await tick(349); expect(mockSearch).not.toHaveBeenCalled();
  await tick(1); expect(mockSearch).toHaveBeenCalledTimes(1);
  expect(result.current.selected).toBeNull();
  expect(result.current.candidate).toEqual(ana);
});
it('no consulta entradas cortas, comodines o correo',async()=>{
  const {result}=renderHook(()=>useRecipientSelection());
  for(const text of ['a','ab','%','a@example.test']){
    act(()=>result.current.change(text));await tick();
  }
  expect(mockSearch).not.toHaveBeenCalled();
});
it('seleccionar confirma id y editar lo invalida inmediatamente',async()=>{
  const {result}=renderHook(()=>useRecipientSelection());
  act(()=>result.current.change('Ana'));await tick();
  act(()=>result.current.select());
  expect(result.current.selected).toEqual(ana);
  act(()=>result.current.change('Bea'));
  expect(result.current.selected).toBeNull();
});
it('aborta la anterior y descarta su éxito tardío',async()=>{
  let finish:(value:Answer)=>void=()=>{};
  mockSearch.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const {result}=renderHook(()=>useRecipientSelection());
  act(()=>result.current.change('Ana'));await tick();
  const signal=mockSearch.mock.calls[0][1]!;
  act(()=>result.current.change('Bea'));
  expect(signal.aborted).toBe(true);
  mockSearch.mockResolvedValueOnce({users:[{id:'b',username:'Bea'}]});
  await tick();
  await act(async()=>finish({users:[ana]}));
  expect(result.current.candidate?.id).toBe('b');
});
it('desmontar aborta y no consume una respuesta tardía',async()=>{
  let finish:(value:Answer)=>void=()=>{};
  mockSearch.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const {result,unmount}=renderHook(()=>useRecipientSelection());
  act(()=>result.current.change('Ana'));await tick();
  const signal=mockSearch.mock.calls[0][1]!;
  unmount();
  expect(signal.aborted).toBe(true);
  await act(async()=>finish({users:[ana]}));
  expect(result.current.selected).toBeNull();
});
it('cambiar de grupo borra selección y cambia el ámbito de búsqueda',async()=>{
  const {result,rerender}=renderHook(({group})=>useRecipientSelection(group),{initialProps:{group:'g1'}});
  act(()=>result.current.change('Ana'));await tick();act(()=>result.current.select());
  rerender({group:'g2'});
  expect(result.current.selected).toBeNull();
  act(()=>result.current.change('Ana'));await tick();
  expect(mockGroup.mock.calls.map(c=>c[0])).toEqual(['g1','g2']);
});
it('repetir el texto exacto reutiliza solo la última respuesta del ámbito',async()=>{
  const {result}=renderHook(()=>useRecipientSelection());
  act(()=>result.current.change('Ana'));await tick();
  act(()=>result.current.change(''));await tick();
  act(()=>result.current.change('Ana'));await tick();
  expect(mockSearch).toHaveBeenCalledTimes(1);
  expect(result.current.selected).toBeNull();
});
it('un fallo o 429 no reintenta ni confirma destinatario',async()=>{
  mockSearch.mockRejectedValueOnce({response:{status:429},message:'SEÑUELO'});
  const {result}=renderHook(()=>useRecipientSelection());
  act(()=>result.current.change('Ana'));await tick();await tick(10000);
  expect(mockSearch).toHaveBeenCalledTimes(1);
  expect(result.current.selected).toBeNull();
  expect(result.current.error).toBe('No se pudo buscar. Inténtalo más tarde.');
});
~~~

Crear `recipientTransport.test.ts`, con adaptador Axios real sin red:

~~~ts
import { AxiosAdapter } from 'axios';
import { beforeEach, expect, it } from '@jest/globals';
import api,{noteService} from '../api';
const sent:{url:string;body:unknown;signal:unknown}[]=[];
const adapter:AxiosAdapter=async config=>{
  sent.push({url:api.getUri(config),body:config.data?JSON.parse(config.data):undefined,signal:config.signal});
  return {data:{users:[]},status:200,statusText:'OK',headers:{},config};
};
beforeEach(()=>{sent.length=0;api.defaults.baseURL='http://api.test/api';api.defaults.adapter=adapter;});
it('ambas búsquedas transmiten señal y rutas de user-groups',async()=>{
  const controller=new AbortController();
  await noteService.searchUsers('A_B',controller.signal);
  await noteService.searchGroupUsers('g','Ana',controller.signal);
  expect(sent.map(r=>r.url)).toEqual([
    'http://api.test/api/notes/users?query=A_B',
    'http://api.test/api/user-groups/g/search-users?q=Ana',
  ]);
  expect(sent.every(r=>r.signal===controller.signal)).toBe(true);
});
it('compartir y editar permisos envían únicamente recipientUserId',async()=>{
  await noteService.shareNote('n','u',{canEdit:false,includeImages:false});
  await noteService.updateSharedNotePermissions('n','u',{canEdit:true});
  expect(sent.map(r=>r.body)).toEqual([
    {noteId:'n',recipientUserId:'u',canEdit:false,includeImages:false},
    {recipientUserId:'u',canEdit:true},
  ]);
});
it('la cancelación se propaga al consumidor sin ocultarla como lista vacía',async()=>{
  const controller=new AbortController();controller.abort();
  await expect(noteService.searchUsers('Ana',controller.signal)).rejects.toMatchObject({code:'ERR_CANCELED'});
  expect(sent).toHaveLength(0);
});
~~~

- [ ] **Step 2: Ejecutar y observar el rojo.**

~~~bash
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/hooks/__tests__/useRecipientSelection.test.ts src/services/__tests__/recipientTransport.test.ts)
~~~

Esperado: código 1, dos suites fallidas y tres casos fallidos; el hook no llega a registrar sus casos porque falta el módulo. Los fallos del transporte son el body con username, la ruta groups incorrecta y la cancelación resuelta como lista vacía. Ningún fallo de hoisting ni una implementación borrada por resetMocks es un rojo válido.

- [ ] **Step 3: Implementación mínima.** En `api.ts`, añadir esta interfaz exportada:

~~~ts
export interface Recipient { id:string; username:string; }
~~~

En `noteService.shareNote` y `updateSharedNotePermissions`, cambiar el parámetro `username: string` por `recipientUserId: string` y la propiedad abreviada del body `username,` por `recipientUserId,`. Mantener opciones booleanas, defaults y el resto del transporte. Sustituir completamente `searchUsers` y `searchGroupUsers`:

~~~ts
searchUsers: async(query:string,signal?:AbortSignal):Promise<{users:Recipient[]}>=>{
  const response=await api.get('notes/users',{params:{query},signal});
  return response.data;
},
searchGroupUsers: async(groupId:string,query:string,signal?:AbortSignal):Promise<{users:Recipient[]}>=>{
  const response=await api.get('user-groups/'+groupId+'/search-users',{params:{q:query},signal});
  return response.data;
},
~~~

Crear `useRecipientSelection.ts`:

~~~ts
import { useCallback,useEffect,useRef,useState } from 'react';
import { noteService,Recipient } from '../services/api';
type Scoped={scope:string;user:Recipient};
export function useRecipientSelection(groupId?:string,context='') {
  const scope=(groupId || '')+':'+context;
  const [text,setText]=useState('');
  const [candidateState,setCandidate]=useState<Scoped|null>(null);
  const [selectedState,setSelected]=useState<Scoped|null>(null);
  const [error,setError]=useState('');
  const generation=useRef(0);
  const request=useRef<AbortController|null>(null);
  const cache=useRef<{scope:string;query:string;user:Recipient|null}|null>(null);
  const selected=selectedState?.scope===scope?selectedState.user:null;
  const candidate=candidateState?.scope===scope?candidateState.user:null;
  const change=useCallback((value:string)=>{
    generation.current++;
    request.current?.abort();
    setText(value);setCandidate(null);setSelected(null);setError('');
  },[]);
  useEffect(()=>{change('');cache.current=null;},[scope,change]);
  useEffect(()=>{
    const epoch=++generation.current;
    request.current?.abort();
    const controller=new AbortController();
    request.current=controller;
    const query=text.replace(/^ +| +$/g,'');
    if(selected || !/^[A-Za-z0-9_-]{3,50}$/.test(query)) return ()=>controller.abort();
    const current=()=>epoch===generation.current && !controller.signal.aborted;
    const accept=(user:Recipient|null)=>{
      if(!current())return;
      cache.current={scope,query,user};
      setCandidate(user?{scope,user}:null);
    };
    const timer=setTimeout(()=>{
      if(cache.current?.scope===scope && cache.current.query===query){
        accept(cache.current.user);return;
      }
      const pending=groupId
        ? noteService.searchGroupUsers(groupId,query,controller.signal)
        : noteService.searchUsers(query,controller.signal);
      void pending.then(answer=>accept(answer.users[0] || null)).catch(()=>{
        if(current()){setCandidate(null);setError('No se pudo buscar. Inténtalo más tarde.');}
      });
    },350);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[text,scope,groupId,selected]);
  const select=()=>{
    if(!candidate)return;
    generation.current++;request.current?.abort();
    setSelected({scope,user:candidate});setText(candidate.username);setCandidate(null);
  };
  return {text,change,candidate,select,selected,error,reset:()=>change('')};
}
~~~

Editar el campo invalida selección antes de esperar el siguiente efecto; abortar y la generación protegen incluso si el transporte ignora AbortSignal. La caché guarda solo una respuesta, no una selección, y se vacía al cambiar de contexto. El objeto devuelto por el servidor es la identidad; escribir exactamente el mismo nombre nunca equivale a seleccionarlo.

- [ ] **Step 4: Verde, formato y tipos.**

~~~bash
frontend/node_modules/.bin/prettier --write frontend/src/services/api.ts frontend/src/hooks/useRecipientSelection.ts frontend/src/hooks/__tests__/useRecipientSelection.test.ts frontend/src/services/__tests__/recipientTransport.test.ts
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/hooks/__tests__/useRecipientSelection.test.ts src/services/__tests__/recipientTransport.test.ts src/services/__tests__/api.test.ts)
(cd frontend
node -e 'const fs=require("fs"),c=require("./tsconfig.json");c.compilerOptions.moduleResolution="node";delete c.compilerOptions.allowImportingTsExtensions;fs.writeFileSync("tsconfig.interim.json",JSON.stringify(c,null,2))'
node_modules/.bin/tsc --noEmit --pretty false -p tsconfig.interim.json
B_TYPES_RC=$?
rm -f tsconfig.interim.json
exit "$B_TYPES_RC"
)
(cd backend && npm test -- --runInBand src/__tests__/logSinks.test.ts)
~~~

Esperado: formato y tests código 0; tres suites y 15 casos verdes: hook 8/8, transporte 3/3 y api.test 4/4. Hay once casos frontend nuevos. Typecheck provisional código 2 por deuda anterior, cero diagnósticos nuevos normalizados; si A ya arregló la configuración, ejecutar en su lugar `(cd frontend && npm run typecheck)` con código 0. No hay nuevas llamadas de log. Variación: backend +0/+0, PG +0/+0, frontend +2/+11. Acumulado: 51/501, 6/63, 24/131.

- [ ] **Step 5: Commit.**

~~~bash
git add frontend/src/services/api.ts frontend/src/hooks/useRecipientSelection.ts frontend/src/hooks/__tests__/useRecipientSelection.test.ts frontend/src/services/__tests__/recipientTransport.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(privacidad): prepara selección cancelable de destinatarios"
~~~

Esperado: un commit con esos cuatro archivos.

### Task 5.7: Confirmación visible en compartir y añadir miembro

**Files:** modificar `frontend/src/components/Notes/ShareNote.tsx`, `frontend/src/components/UserGroups/AddMemberModal.tsx`, `frontend/src/hooks/useUserGroups.ts`, `frontend/src/types/index.ts`, `frontend/src/pages/Groups.tsx` y `frontend/src/services/__tests__/recipientTransport.test.ts`; crear `frontend/src/components/__tests__/recipientUi.test.tsx` y `frontend/src/pages/__tests__/Groups.recipient.test.tsx`.

**Interfaces:**

- Consumes: estado de selección y servicios de 5.6, callback de Groups y resultado booleano de `useUserGroups.addGroupMember`.
- Produces: confirmación visible del nombre seleccionado, mutación por id y botones deshabilitados sin selección. Conserva foco, Escape y cierre del modal; un fallo al añadir no borra la selección ni aparenta éxito.

- [ ] **Step 1: Pruebas rojas.** Crear `recipientUi.test.tsx`:

~~~tsx
import React from 'react';
import {act,render,screen,fireEvent,cleanup} from '@testing-library/react';
import {beforeEach,afterEach,expect,it,jest} from '@jest/globals';
import ShareNote from '../Notes/ShareNote';
import AddMemberModal from '../UserGroups/AddMemberModal';
const user={id:'550e8400-e29b-41d4-a716-446655440001',username:'Ana'};
const mockSearch=jest.fn(async(_query:string,_signal?:AbortSignal)=>({users:[user]}));
const mockGroup=jest.fn(async(_group:string,q:string,s?:AbortSignal)=>mockSearch(q,s));
const mockShare=jest.fn(async(_id:string,_recipient:string,_options:unknown)=>({success:true}));
jest.mock('../../services/api',()=>({
  noteService:{
    searchUsers:(q:string,s?:AbortSignal)=>mockSearch(q,s),
    searchGroupUsers:(g:string,q:string,s?:AbortSignal)=>mockGroup(g,q,s),
    shareNote:(n:string,u:string,o:unknown)=>mockShare(n,u,o),
  },
}));
beforeEach(()=>{
  jest.useFakeTimers();
  mockSearch.mockReset().mockResolvedValue({users:[user]});
  mockGroup.mockReset().mockImplementation(async(_g:string,q:string,s?:AbortSignal)=>mockSearch(q,s));
  mockShare.mockReset().mockResolvedValue({success:true});
});
afterEach(()=>{cleanup();jest.useRealTimers();});
async function typeAndWait() {
  fireEvent.change(screen.getByLabelText('Nombre de usuario'),{target:{value:'Ana'}});
  await act(async()=>{jest.advanceTimersByTime(350);});
}
it('compartir exige seleccionar y envía el id con opciones',async()=>{
  render(<ShareNote noteId="n"/>);
  await typeAndWait();
  fireEvent.click(screen.getByRole('button',{name:'Compartir'}));
  expect(mockShare).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Seleccionar Ana'}));
  expect(screen.getByText('Destinatario: Ana')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Compartir imágenes'));
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Compartir'}));});
  expect(mockShare).toHaveBeenCalledWith('n',user.id,{includeImages:false,canEdit:false});
});
it('editar el nombre quita la confirmación y bloquea compartir',async()=>{
  render(<ShareNote noteId="n"/>);await typeAndWait();
  fireEvent.click(screen.getByRole('button',{name:'Seleccionar Ana'}));
  fireEvent.change(screen.getByLabelText('Nombre de usuario'),{target:{value:'Bea'}});
  expect(screen.queryByText('Destinatario: Ana')).toBeNull();
  expect((screen.getByRole('button',{name:'Compartir'}) as HTMLButtonElement).disabled).toBe(true);
});
it('cancelar el modal aborta la búsqueda y no añade a nadie',async()=>{
  mockSearch.mockImplementationOnce(()=>new Promise(()=>{}));
  const add=jest.fn((_id:string)=>{}),close=jest.fn();
  const view=render(<AddMemberModal groupId="g" onClose={close} onAddMember={add}/>);
  await typeAndWait();
  fireEvent.click(screen.getByRole('button',{name:'Cancelar'}));
  expect(close).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(mockSearch.mock.calls[0][1]?.aborted).toBe(true);
  expect(add).not.toHaveBeenCalled();
});
it('añadir confirma id, usa grupo y conserva selección si falla',async()=>{
  const add=jest.fn(async(_id:string)=>false);
  render(<AddMemberModal groupId="g" onClose={()=>{}} onAddMember={add}/>);
  await typeAndWait();
  expect(mockGroup.mock.calls[0][0]).toBe('g');
  fireEvent.click(screen.getByRole('button',{name:'Seleccionar Ana'}));
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Añadir'}));});
  expect(add).toHaveBeenCalledWith(user.id);
  expect(screen.getByText('Destinatario: Ana')).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toBe('No se pudo añadir el miembro.');
});
it('Escape cierra y el desmontaje devuelve el foco',()=>{
  const opener=document.createElement('button');document.body.appendChild(opener);opener.focus();
  const close=jest.fn();
  const view=render(<AddMemberModal onClose={close} onAddMember={()=>{}}/>);
  expect(document.activeElement).toBe(screen.getByLabelText('Nombre de usuario'));
  fireEvent.keyDown(document,{key:'Escape'});
  expect(close).toHaveBeenCalledTimes(1);
  view.unmount();expect(document.activeElement).toBe(opener);opener.remove();
});
~~~

Crear `Groups.recipient.test.tsx`:

~~~tsx
import React from 'react';
import {render,screen,fireEvent,waitFor} from '@testing-library/react';
import {beforeEach,expect,it,jest} from '@jest/globals';
import Groups from '../Groups';
const mockAdd=jest.fn(async(_data:unknown)=>true);
const mockClose=jest.fn();
jest.mock('../../hooks/useAuth',()=>({useAuth:()=>({user:{id:'actor'}})}));
jest.mock('../../hooks/useUserGroups',()=>({
  useUserGroups:()=>({
    userGroups:[],selectedGroup:{id:'g',name:'Sintético',members:[]},
    groupNotes:[],loading:false,newUserGroup:{name:'',description:''},
    newNote:{title:'',content:'',images:[]},editingNote:{},
    showAddMemberModal:true,
    addGroupMember:(data:unknown)=>mockAdd(data),
    setShowAddMemberModal:(value:boolean)=>mockClose(value),
  }),
}));
jest.mock('../../components/UserGroups/AddMemberModal',()=>({
  __esModule:true,
  default:(props:{groupId?:string;onAddMember:(id:string)=>void})=>
    require('react').createElement('button',{onClick:()=>props.onAddMember('recipient')},'Confirmar '+props.groupId),
}));
jest.mock('../../components/UserGroups/GroupNotesGrid',()=>()=>null);
jest.mock('../../components/UserGroups/UserGroupSidebar',()=>()=>null);
jest.mock('../../components/UserGroups/CreateGroupNoteForm',()=>()=>null);
jest.mock('../../components/UserGroups/GroupOfMembersList',()=>()=>null);
jest.mock('../../components/UserGroups/GroupTabs',()=>()=>null);
beforeEach(()=>{mockAdd.mockReset().mockResolvedValue(true);mockClose.mockClear();});
it('Groups pasa ámbito y recipientUserId y espera éxito antes de cerrar',async()=>{
  render(<Groups/>);
  fireEvent.click(screen.getByRole('button',{name:'Confirmar g'}));
  await waitFor(()=>expect(mockAdd).toHaveBeenCalledWith({groupId:'g',recipientUserId:'recipient'}));
  expect(mockClose).toHaveBeenCalledWith(false);
});
~~~

En `recipientTransport.test.ts`, añadir imports de `act, renderHook, waitFor` desde Testing Library y `useUserGroups` desde `../../hooks/useUserGroups`. En el adaptador, sustituir el valor `data: {users:[]}` por:

~~~ts
data: config.url==='/user-groups' ? {groups:[]} :
  config.method==='post' && config.url?.endsWith('/members')
    ? {member:{id:'m',user_id:'u',username:'Ana',role:'member'}}
    : {users:[]},
~~~

Añadir este caso:

~~~ts
it('el hook de grupos envía id y rol hasta Axios',async()=>{
  const {result}=renderHook(()=>useUserGroups());
  await waitFor(()=>expect(result.current.loading).toBe(false));
  await act(async()=>{
    expect(await result.current.addGroupMember({groupId:'g',recipientUserId:'u'})).toBe(true);
  });
  expect(sent.find(r=>r.url.endsWith('/members'))?.body).toEqual({recipientUserId:'u',role:'member'});
});
~~~

- [ ] **Step 2: Ejecutar y observar el rojo.**

~~~bash
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/components/__tests__/recipientUi.test.tsx src/pages/__tests__/Groups.recipient.test.tsx src/services/__tests__/recipientTransport.test.ts)
~~~

Esperado: código 1, tres suites fallidas, seis casos fallidos y cuatro pasados; pasan Escape y los tres casos anteriores del transporte. Los fallos corresponden a etiqueta o selección ausente, búsqueda sin ámbito de grupo, body de members con nombre y GroupId no entregado por Groups. Siete casos nuevos en esta tarea. No aceptar un error de configuración, hoisting o implementación borrada por resetMocks como prueba del comportamiento.

- [ ] **Step 3: Implementación mínima.** Sustituir `ShareNote.tsx`:

~~~tsx
import React,{useState} from 'react';
import toast from 'react-hot-toast';
import {noteService} from '../../services/api';
import {useRecipientSelection} from '../../hooks/useRecipientSelection';
interface ShareNoteProps {noteId:string;}
const ShareNote:React.FC<ShareNoteProps>=({noteId})=>{
  const recipient=useRecipientSelection(undefined,noteId);
  const [isSharing,setIsSharing]=useState(false);
  const [includeImages,setIncludeImages]=useState(true);
  const [canEdit,setCanEdit]=useState(false);
  const share=async()=>{
    if(!recipient.selected || isSharing)return;
    const id=recipient.selected.id;
    setIsSharing(true);
    try {
      await noteService.shareNote(noteId,id,{includeImages,canEdit});
      toast.success('Nota compartida exitosamente');recipient.reset();
    } catch {toast.error('Error al compartir la nota');}
    finally {setIsSharing(false);}
  };
  return <div className="share-note-container">
    <label>Nombre de usuario
      <input value={recipient.text} onChange={e=>recipient.change(e.target.value)}
        autoComplete="off" disabled={isSharing}/>
    </label>
    {recipient.candidate && <button type="button" onClick={recipient.select}>
      Seleccionar {recipient.candidate.username}
    </button>}
    {recipient.selected && <p role="status">Destinatario: {recipient.selected.username}</p>}
    {recipient.error && <p role="alert">{recipient.error}</p>}
    <div className="share-options">
      <label><input type="checkbox" checked={includeImages} onChange={e=>setIncludeImages(e.target.checked)}/>Compartir imágenes</label>
      <label><input type="checkbox" checked={canEdit} onChange={e=>setCanEdit(e.target.checked)}/>Permitir edición</label>
      <button className="share-button" onClick={share} disabled={isSharing || !recipient.selected}>
        {isSharing?'Compartiendo...':'Compartir'}
      </button>
    </div>
  </div>;
};
export default ShareNote;
~~~

Sustituir `AddMemberModal.tsx`:

~~~tsx
import React,{useState,useRef,useEffect} from 'react';
import {useRecipientSelection} from '../../hooks/useRecipientSelection';
interface AddMemberModalProps {
  onClose:()=>void;
  onAddMember:(recipientUserId:string)=>void|boolean|Promise<void|boolean>;
  groupId?:string;
}
const getFocusableElements=(container:HTMLElement)=>Array.from(
  container.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
);
const AddMemberModal:React.FC<AddMemberModalProps>=({onClose,onAddMember,groupId})=>{
  const recipient=useRecipientSelection(groupId);
  const [isSubmitting,setIsSubmitting]=useState(false);
  const [error,setError]=useState('');
  const modalRef=useRef<HTMLDivElement>(null);
  const firstInputRef=useRef<HTMLInputElement>(null);
  const previousFocusRef=useRef<Element|null>(null);
  const closeRef=useRef(onClose);closeRef.current=onClose;
  useEffect(()=>{
    previousFocusRef.current=document.activeElement;firstInputRef.current?.focus();
    const keydown=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){closeRef.current();return;}
      if(e.key!=='Tab' || !modalRef.current)return;
      const focusable=getFocusableElements(modalRef.current);
      if(!focusable.length)return;
      const first=focusable[0],last=focusable[focusable.length-1];
      if(e.shiftKey && document.activeElement===first){e.preventDefault();last.focus();}
      else if(!e.shiftKey && document.activeElement===last){e.preventDefault();first.focus();}
    };
    document.addEventListener('keydown',keydown);
    return ()=>{
      document.removeEventListener('keydown',keydown);
      (previousFocusRef.current as HTMLElement|null)?.focus();
    };
  },[]);
  const submit=async(e:React.FormEvent)=>{
    e.preventDefault();
    if(!recipient.selected || isSubmitting)return;
    const id=recipient.selected.id;
    setIsSubmitting(true);setError('');
    try {
      const success=await onAddMember(id);
      if(success===false)setError('No se pudo añadir el miembro.');
      else recipient.reset();
    } catch {setError('No se pudo añadir el miembro.');}
    finally {setIsSubmitting(false);}
  };
  return <div className="modal-overlay">
    <div className="modal" role="dialog" aria-modal="true" aria-labelledby="add-member-modal-title" ref={modalRef}>
      <div className="modal-header">
        <h2 id="add-member-modal-title">Añadir Miembro</h2>
        <button className="close-modal-btn" aria-label="Cerrar" onClick={onClose}>&times;</button>
      </div>
      <form onSubmit={submit}>
        <div className="form-group">
          <label htmlFor="member-username">Nombre de usuario</label>
          <div className="autocomplete-container">
            <input ref={firstInputRef} id="member-username" value={recipient.text}
              onChange={e=>{recipient.change(e.target.value);setError('');}}
              autoComplete="off" disabled={isSubmitting}/>
            {recipient.candidate && <div className="user-suggestions">
              <button type="button" className="suggestion-item" onClick={recipient.select}>
                <div className="suggestion-content">
                  <div className="suggestion-info">
                    <div className="suggestion-username">Seleccionar {recipient.candidate.username}</div>
                  </div>
                </div>
              </button>
            </div>}
          </div>
        </div>
        {recipient.selected && <p role="status">Destinatario: {recipient.selected.username}</p>}
        {(error || recipient.error) && <p role="alert">{error || recipient.error}</p>}
        <div className="modal-actions">
          <button type="button" className="cancel-btn" onClick={onClose} disabled={isSubmitting}>Cancelar</button>
          <button type="submit" className="add-btn" disabled={isSubmitting || !recipient.selected}>
            {isSubmitting?'Añadiendo...':'Añadir'}
          </button>
        </div>
      </form>
    </div>
  </div>;
};
export default AddMemberModal;
~~~

En `types/index.ts`, sustituir `AddGroupMemberData`:

~~~ts
export interface AddGroupMemberData {
  groupId:string;
  recipientUserId:string;
  role?:'admin'|'member';
}
~~~

En `useUserGroups.addGroupMember`, sustituir exclusivamente el body del POST a `/user-groups/` más groupId más `/members`:

~~~ts
{recipientUserId:data.recipientUserId,role:data.role || 'member'}
~~~

Conservar actualización de listas, errores y booleano de retorno. En `Groups.tsx`, sustituir `handleAddMember`:

~~~ts
const handleAddMember=async(recipientUserId:string)=>{
  if(!selectedGroup)return false;
  const success=await addGroupMember({groupId:selectedGroup.id,recipientUserId});
  if(success)setShowAddMemberModal(false);
  return success;
};
~~~

En el JSX de `AddMemberModal`, añadir `groupId={selectedGroup?.id}` junto a `onClose` y `onAddMember`. El resto de Groups y su `useAuth` permanecen como están; no se recupera identidad de localStorage.

- [ ] **Step 4: Verde, formato, tipos y aceptación completa.**

~~~bash
frontend/node_modules/.bin/prettier --write frontend/src/components/Notes/ShareNote.tsx frontend/src/components/UserGroups/AddMemberModal.tsx frontend/src/hooks/useUserGroups.ts frontend/src/types/index.ts frontend/src/pages/Groups.tsx frontend/src/services/__tests__/recipientTransport.test.ts frontend/src/components/__tests__/recipientUi.test.tsx frontend/src/pages/__tests__/Groups.recipient.test.tsx
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/components/__tests__/recipientUi.test.tsx src/pages/__tests__/Groups.recipient.test.tsx src/services/__tests__/recipientTransport.test.ts src/pages/__tests__/Groups.export.test.tsx src/hooks/__tests__/useUserGroups.uploads.test.ts)
(cd frontend
node -e 'const fs=require("fs"),c=require("./tsconfig.json");c.compilerOptions.moduleResolution="node";delete c.compilerOptions.allowImportingTsExtensions;fs.writeFileSync("tsconfig.interim.json",JSON.stringify(c,null,2))'
node_modules/.bin/tsc --noEmit --pretty false -p tsconfig.interim.json
B_TYPES_RC=$?
rm -f tsconfig.interim.json
exit "$B_TYPES_RC"
)
(cd backend && npm run typecheck)
~~~

Esperado: formato y pruebas código 0; cinco suites y 12 casos verdes: recipientUi 5/5, Groups.recipient 1/1, recipientTransport 4/4, Groups.export 1/1 y useUserGroups.uploads 1/1. Siete casos nuevos, sin perder exportación segura ni regresiones de grupos. Typecheck backend código 0; frontend provisional código 2 sin diagnósticos nuevos normalizados, o `(cd frontend && npm run typecheck)` código 0 cuando A haya arreglado su configuración. Variación: backend +0/+0, PG +0/+0, frontend +2/+7. Acumulado final de B5 sobre 9fdb733: backend 51 suites/501 casos, PG 6/63 y frontend 26/138.

- [ ] **Step 5: Commit y entrada condicionada en lavado.**

~~~bash
git add frontend/src/components/Notes/ShareNote.tsx frontend/src/components/UserGroups/AddMemberModal.tsx frontend/src/hooks/useUserGroups.ts frontend/src/types/index.ts frontend/src/pages/Groups.tsx frontend/src/services/__tests__/recipientTransport.test.ts frontend/src/components/__tests__/recipientUi.test.tsx frontend/src/pages/__tests__/Groups.recipient.test.tsx
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(privacidad): confirma destinatarios antes de compartir o añadir"
~~~

Esperado: un commit con esos ocho archivos. Comunicar los resultados registrados de cada tarea con su commit. No repetir pruebas de un commit sin cambios; el revisor solo ejecuta las necesarias para una observación concreta. Claude ejecuta una vez el gate completo sobre el candidato final; con lavado en la base indicada, la entrada por fast-forward no crea otro commit ni repite ese gate. Si lavado avanza entretanto, se incorpora mediante merge y se ejecuta el gate completo sobre el commit de merge final, conforme a la aceptación común y la pauta de Nix. Si el gate común ya ejecuta estos comandos, no duplicarlos manualmente:

~~~bash
(cd backend && npm run test:ci -- --runInBand)
(cd backend && npm run test:pg)
(cd backend && npm run migrate:manifest:check)
(cd backend && npm run typecheck)
(cd frontend && npm run test:ci -- --runInBand)
(cd frontend && npm run format:check)
git diff --check
~~~

Esperado en esa base: código 0 en todos, 51/501 backend, 6/63 PG y 26/138 frontend; manifiesto de 000 a 003 sin cambios. Claude compara además el typecheck frontend provisional y los demás pasos del gate contra la última aceptación. Se conservan todos los casos del hotfix y B1 a B4, incluidos logSinks, reset en fragmento, proyección de notas, grupos, validación, impresión, guardado de cuenta y carreras de logout. Una integración posterior puede aumentar la base: sumar los incrementos de B5, no exigir estos totales históricos ni permitir pérdidas.

Ninguna imagen que contenga 004 se lleva al servidor antes de ejecutar el preflight productivo aprobado por separado por Nix y resolver con él las colisiones o nombres inválidos detectados, porque 004 aborta con 23514 y haría fallar el servicio Compose `migrate`, del que depende el backend.

La aprobación de integración no autoriza push, despliegue, consultas productivas ni correcciones de datos. Quedan pendientes A4 y el inventario físico de B10, explícitos arriba; las colisiones o datos históricos incompatibles solo los resuelve Nix, sin automatismos del plan.

## Incremento 6. Gestión de permisos y papelera privada

**Goal:** Listar, conceder, editar y revocar permisos por id; permitir la salida del destinatario; revocar al enviar a papelera y restaurar en privado. Todas las mutaciones correspondientes bloquean primero la misma fila de nota. Conservar la proyección única de B1 y sus rechazos de campos, y todas las regresiones del hotfix y de B1 a B5.

**Base y rama:** `lavado-b/06-permisos`, desde `lavado` en `38bb01675a4aba9f3f25ea2ec3cbc1f2f997f1cc`. Este turno solo confirma documentación. Al implementar:

~~~bash
git switch -c lavado-b/06-permisos 38bb01675a4aba9f3f25ea2ec3cbc1f2f997f1cc
export npm_config_cache="$TMPDIR/npm-cache"
export npm_config_update_notifier=false
~~~

Esperado: rama creada en la base indicada y código 0. No hacer push ni ejecutar `git config`, `npm ci` o `npm install`. Usar las dependencias instaladas por Claude y el Node del gate vigente. A6 está planificándose en paralelo: Node 24, bcrypt 6 y nodemailer 10 todavía no están integrados. B6 no modifica paquetes, lockfiles, Dockerfiles ni la imagen del gate. Si A entra antes, incorporar lavado mediante merge y conservar sus cambios.

**Interfaces de A:** A2 entrega `backend/src/migrate.ts`, `backend/src/migrator/`, `schema_migrations`, `testDb` y `npm run test:pg`. Lavado ocupa 000 a 004: B-M3 se escribe como `backend/migrations/005_comparticion_privada.sql`; el coordinador confirma ese número antes de implementar. Si asigna otro, cambiar conjuntamente nombre y referencias 005 de este incremento antes del rojo, nunca una migración aplicada. Seguir `backend/migrations/README.md`: sin control de transacción de primer nivel, idempotencia, registro y comprobación del manifiesto. No cambiar 000 a 004 ni `baseline-manifest.json`.

**Aceptación:** gate de Claude sobre `git archive`, comparación con la última aceptación, revisión de Claude y OK de Nix antes de entrar en lavado. Base registrada: backend `test:ci` 51 suites/502 casos; `test:pg` 6/63; frontend `test:ci` 26/138. Los incrementos de recuento indicados abajo se suman también si entra A antes. No eliminar, saltar ni renombrar casos anteriores para cuadrar cifras. Mantener el `jwtid` único de ambos tokens de login, decisión `b5_login_409_product_fix_2026_12_14`. Si una prueba compara tokens o caducidades, fijar `Date.now` con `jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2026, 11, 14, 12))` dentro del test y restaurarlo en `finally`: `jsonwebtoken` calcula `iat` en segundos enteros. Las pruebas nuevas de B6 no comparan tokens por el paso del reloj.

Cada rojo y verde se ejecuta una vez sobre su estado. Registrar resultados con el commit; el gate completo se ejecuta una vez sobre el candidato y una vez sobre el merge final, sin repetir pruebas sobre un commit inalterado. Aquí no hay Docker ni PostgreSQL; Claude ejecuta los comandos `test:pg` y `migrate:manifest:check` en el gate con `DB_*` sintéticas y permiso CREATEDB. Supertest requiere abrir un servidor: EPERM en este sandbox no constituye un hallazgo. Los resultados siguientes son expectativas, no ejecuciones de este turno documental.

Frontend: react-scripts 5 aplica `resetMocks: true`. Reponer toda implementación en `beforeEach` o dentro del test; no confiar en `jest.fn(impl)` a nivel de módulo ni en `mockClear()`. Seguir `settingsAccountSync.test.tsx` y B5 para evitar PB-21. Importar globals desde `@jest/globals`; las fábricas hoisted solo llaman a funciones `mock*` después de su inicialización. No ampliar la lista `safe` de `logSinks.test.ts`: este incremento no necesita nuevos logs dinámicos. Los errores visibles son literales y los logs conservados también; nunca registrar `error.message`, conforme a `b2m_log_clash_closed_category_2026_12_08`.

**Producción:** antes de B-M3, el preflight B5 de solo lectura cuenta `notas_estado_nulo`, `concesiones_papelera`, `concesiones_propietario_distinto`, `concesiones_nota_invalida`, `concesiones_propietario_invalido`, `concesiones_destinatario_invalido`, `concesiones_propias`, ambos flags nulos, pares duplicados, notas y grupos personales sin propietario, asociaciones sin nota/grupo o entre propietarios distintos, `activas_con_fecha` y `papelera_sin_fecha`. Sus SQL están en `preflightMetrics.ts`; no crear otro informe con datos personales. Solo `concesiones_papelera` admite una transformación automática prevista: revocar exactamente esas concesiones. Los demás contadores deben ser cero. B-M3 vuelve a verificar bajo bloqueo y aborta con categoría literal `comparticion_bloqueada`, SQLSTATE 23514, como 004, sin anotar 005 ni dejar modificaciones parciales. No convertir NULL en permiso, adivinar propietarios ni reparar datos. La columna de asociación añadida copia únicamente el propietario ya verificado de ambas entidades. Nix decide cualquier saneamiento. Consultar producción y ejecutar allí la migración requieren aprobaciones separadas de Nix; aprobar este plan no las concede. El preflight sigue siendo incompleto hasta B10 y no autoriza el corte.

**Pendiente A4:** probar en navegador real desde los menús de notas listar, conceder, modificar y revocar; abandonar como destinatario; denegación tras revocar; ausencia de controles de imágenes; papelera individual y masiva con aviso previo y restauración privada; cambio de nota durante una carga, teclado y foco. Ahora se entregan pruebas Testing Library con dobles. No inventar archivos ni comandos de `e2e/`, ni presentar JSDOM como navegador. Las URLs de imágenes ya entregadas y los estáticos históricos se cierran en B11/B12; B6 no afirma revocar bytes ya descargados ni adelanta el registro de adjuntos. No cambia Caddy ni los límites aún no configurables de A4.

### Task 6.1: B-M3, integridad de concesiones y asociaciones

**Files:** crear `backend/migrations/005_comparticion_privada.sql` y `backend/src/__tests__/pg/sharingMigration.test.ts`.

**Interfaces:** Consumes: esquema 000 a 004, `runMigrations`, `testDb`, preflight B5. Produces: estado de papelera no ambiguo, concesiones activas y entre cuentas distintas, igualdad de propietarios mediante FKs compuestas, asociaciones personales coherentes y vista sin notas en papelera. Conserva las FKs existentes a usuarios y la unicidad nota/destinatario.

- [ ] **Step 1: Rojo.** Crear `sharingMigration.test.ts` completo:

~~~ts
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { createEmptyDb, applyHistorically, withClient, migrationsWith,
  EmptyDb, MANIFEST_PATH, MIGRATIONS_DIR } from '../helpers/testDb';
import { runMigrations } from '../../migrator/runner';
import { readManifest, diffManifests } from '../../migrator/manifest';
let db: EmptyDb, pool: Pool, dir: string;
let owner: string, reader: string, note: string, group: number;
const options = (d: EmptyDb, migrationsDir = MIGRATIONS_DIR) =>
  ({ connection: d.connection, migrationsDir, manifestPath: MANIFEST_PATH });
beforeEach(async () => {
  db = await createEmptyDb();
  pool = new Pool(db.connection);
  await applyHistorically(db.connection);
  dir = migrationsWith({});
  for (const f of fs.readdirSync(dir))
    if (f.endsWith('.sql') && f.slice(0, 3) > '004') fs.unlinkSync(path.join(dir, f));
  await runMigrations(options(db, dir));
  const users = await pool.query(`INSERT INTO users(username,email,password)
    VALUES ('Owner','owner@example.test','x'),('Reader','reader@example.test','x') RETURNING id`);
  [owner, reader] = users.rows.map(r => r.id);
  note = (await pool.query("INSERT INTO notes(title,user_id) VALUES('Sintética',$1) RETURNING id", [owner])).rows[0].id;
  group = (await pool.query("INSERT INTO note_groups(name,user_id) VALUES('Personal',$1) RETURNING id", [owner])).rows[0].id;
  await pool.query('INSERT INTO shared_notes(note_id,owner_id,shared_with_id) VALUES($1,$2,$3)', [note, owner, reader]);
  await pool.query('INSERT INTO note_group_items(group_id,note_id) VALUES($1,$2)', [group, note]);
});
afterEach(async () => {
  await pool.end(); await db.drop(); fs.rmSync(dir, { recursive: true, force: true });
});
it('revoca solo papelera y conserva asociaciones comprobadas', async () => {
  await pool.query('UPDATE notes SET is_deleted=true,deleted_at=NOW() WHERE id=$1', [note]);
  await runMigrations(options(db));
  expect((await pool.query('SELECT * FROM shared_notes')).rows).toEqual([]);
  expect((await pool.query('SELECT * FROM v_shared_notes')).rows).toEqual([]);
  expect((await pool.query('SELECT owner_id FROM note_group_items')).rows).toEqual([{ owner_id: owner }]);
  expect((await pool.query('SELECT user_id,is_deleted FROM notes')).rows).toEqual([{ user_id: owner, is_deleted: true }]);
});
it('base vacía y antigua convergen e incluyen 005', async () => {
  const fresh = await createEmptyDb();
  try {
    await runMigrations(options(db)); await runMigrations(options(fresh));
    expect(diffManifests(await withClient(db.connection, readManifest), await withClient(fresh.connection, readManifest))).toEqual([]);
    expect((await pool.query('SELECT version FROM schema_migrations ORDER BY version')).rows.map(r => r.version)).toEqual(['000','001','002','003','004','005']);
  } finally { await fresh.drop(); }
});
it('runner y SQL son repetibles y la vista oculta imágenes', async () => {
  await pool.query("UPDATE notes SET images=ARRAY['/uploads/note-images/privada.png'] WHERE id=$1", [note]);
  await pool.query('UPDATE shared_notes SET include_images=false');
  await runMigrations(options(db));
  expect((await runMigrations(options(db))).applied).toEqual([]);
  await withClient(db.connection, async c => {
    await c.query('BEGIN');
    try {
      await c.query(fs.readFileSync(path.join(MIGRATIONS_DIR, '005_comparticion_privada.sql'), 'utf8'));
      await c.query('COMMIT');
    } catch (e) { await c.query('ROLLBACK'); throw e; }
  });
  expect((await pool.query('SELECT images FROM v_shared_notes')).rows).toEqual([{ images: [] }]);
  expect((await pool.query("SELECT count(*)::int AS n FROM schema_migrations WHERE version='005'")).rows[0].n).toBe(1);
});
it.each([
  'UPDATE notes SET is_deleted=NULL',
  'UPDATE notes SET deleted_at=NOW()',
  'UPDATE notes SET is_deleted=true',
  'UPDATE notes SET user_id=NULL',
  'UPDATE shared_notes SET note_id=NULL',
  'UPDATE shared_notes SET owner_id=NULL',
  'UPDATE shared_notes SET shared_with_id=NULL',
  'UPDATE shared_notes SET owner_id=shared_with_id',
  'UPDATE shared_notes SET shared_with_id=owner_id',
  'UPDATE shared_notes SET can_edit=NULL',
  'UPDATE shared_notes SET include_images=NULL',
  'UPDATE note_groups SET user_id=NULL',
  'UPDATE note_groups SET user_id=(SELECT shared_with_id FROM shared_notes LIMIT 1)',
])('aborta antes de cambiar datos: %s', async sql => {
  await pool.query(sql);
  const before = (await pool.query('SELECT row_to_json(s) AS data FROM shared_notes s')).rows;
  await expect(runMigrations(options(db))).rejects.toMatchObject({ code: '23514', message: 'comparticion_bloqueada' });
  expect((await pool.query("SELECT count(*)::int AS n FROM schema_migrations WHERE version='005'")).rows[0].n).toBe(0);
  expect((await pool.query('SELECT row_to_json(s) AS data FROM shared_notes s')).rows).toEqual(before);
  expect((await pool.query("SELECT count(*)::int AS n FROM information_schema.columns WHERE table_name='note_group_items' AND column_name='owner_id'")).rows[0].n).toBe(0);
});
it.each([
  ['UPDATE notes SET is_deleted=NULL', '23502'],
  ['UPDATE notes SET deleted_at=NOW()', '23514'],
  ['UPDATE shared_notes SET include_images=NULL', '23502'],
  ['UPDATE shared_notes SET can_edit=NULL', '23502'],
  ['UPDATE shared_notes SET shared_with_id=owner_id', '23514'],
  ['UPDATE shared_notes SET owner_id=shared_with_id', '23514'],
  ['UPDATE note_groups SET user_id=(SELECT shared_with_id FROM shared_notes LIMIT 1)', '23503'],
  ['UPDATE notes SET user_id=(SELECT shared_with_id FROM shared_notes LIMIT 1)', '23503'],
])('la base impide %s', async (sql, code) => {
  await runMigrations(options(db));
  await expect(pool.query(sql)).rejects.toMatchObject({ code });
});
it('las FKs impiden referencias ausentes y asociaciones ajenas nuevas', async () => {
  await runMigrations(options(db));
  const foreign = (await pool.query("INSERT INTO notes(title,user_id) VALUES('Ajena',$1) RETURNING id", [reader])).rows[0].id;
  await expect(pool.query('INSERT INTO note_group_items(group_id,note_id) VALUES($1,$2)', [group, foreign])).rejects.toMatchObject({ code: '23503' });
  await expect(pool.query("UPDATE shared_notes SET shared_with_id='550e8400-e29b-41d4-a716-446655440099'")).rejects.toMatchObject({ code: '23503' });
  await pool.query('UPDATE notes SET is_deleted=true,deleted_at=NOW() WHERE id=$1', [note]);
  await expect(pool.query('INSERT INTO shared_notes(note_id,owner_id,shared_with_id) VALUES($1,$2,$3)', [note, owner, reader])).rejects.toMatchObject({ code: '23514' });
});
~~~

- [ ] **Step 2: Ejecutar el rojo en el gate PG.**

~~~bash
(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/sharingMigration.test.ts)
~~~

Esperado: suite roja; falta 005, no se revocan concesiones históricas, no existe `note_group_items.owner_id` y se aceptan estados que deberían rechazarse. Son 25 casos: 3 iniciales, 13 de precondiciones, 8 de restricciones y 1 de FKs. Una caída de conexión no acredita este rojo.

- [ ] **Step 3: Implementación mínima.** Crear `005_comparticion_privada.sql` completo:

~~~sql
LOCK TABLE users, notes, shared_notes, note_groups, note_group_items IN SHARE ROW EXCLUSIVE MODE;
DO $sharing$
BEGIN
  IF EXISTS (SELECT 1 FROM notes n WHERE n.is_deleted IS NULL
    OR (n.is_deleted AND n.deleted_at IS NULL) OR (NOT n.is_deleted AND n.deleted_at IS NOT NULL)
    OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id=n.user_id))
  OR EXISTS (SELECT 1 FROM note_groups g WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id=g.user_id))
  OR EXISTS (SELECT 1 FROM shared_notes s LEFT JOIN notes n ON n.id=s.note_id
    WHERE n.id IS NULL OR s.owner_id IS DISTINCT FROM n.user_id
      OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id=s.owner_id)
      OR NOT EXISTS (SELECT 1 FROM users u WHERE u.id=s.shared_with_id)
      OR s.owner_id=s.shared_with_id OR s.can_edit IS NULL OR s.include_images IS NULL)
  OR EXISTS (SELECT 1 FROM shared_notes GROUP BY note_id,shared_with_id HAVING count(*)>1)
  OR EXISTS (SELECT 1 FROM note_group_items i LEFT JOIN notes n ON n.id=i.note_id
    LEFT JOIN note_groups g ON g.id=i.group_id WHERE n.id IS NULL OR g.id IS NULL
      OR n.user_id IS DISTINCT FROM g.user_id)
  THEN RAISE EXCEPTION 'comparticion_bloqueada' USING ERRCODE='23514'; END IF;
END
$sharing$;

DELETE FROM shared_notes s USING notes n WHERE n.id=s.note_id AND n.is_deleted IS TRUE;
ALTER TABLE notes ALTER COLUMN user_id SET NOT NULL, ALTER COLUMN is_deleted SET NOT NULL;
ALTER TABLE note_groups ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE shared_notes ALTER COLUMN note_id SET NOT NULL, ALTER COLUMN owner_id SET NOT NULL,
  ALTER COLUMN shared_with_id SET NOT NULL, ALTER COLUMN can_edit SET NOT NULL,
  ALTER COLUMN include_images SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS notes_owner_pair ON notes(id,user_id);
CREATE UNIQUE INDEX IF NOT EXISTS personal_owner_pair ON note_groups(id,user_id);
ALTER TABLE note_group_items ADD COLUMN IF NOT EXISTS owner_id uuid;
UPDATE note_group_items i SET owner_id=g.user_id FROM note_groups g
  WHERE g.id=i.group_id AND i.owner_id IS NULL;
ALTER TABLE note_group_items ALTER COLUMN owner_id SET NOT NULL;
DO $constraints$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='notes'::regclass AND conname='notes_trash_state') THEN
    ALTER TABLE notes ADD CONSTRAINT notes_trash_state CHECK
      ((is_deleted AND deleted_at IS NOT NULL) OR (NOT is_deleted AND deleted_at IS NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='shared_notes'::regclass AND conname='shared_not_self') THEN
    ALTER TABLE shared_notes ADD CONSTRAINT shared_not_self CHECK (owner_id<>shared_with_id);
    ALTER TABLE shared_notes ADD CONSTRAINT shared_note_owner FOREIGN KEY(note_id,owner_id)
      REFERENCES notes(id,user_id) ON DELETE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='note_group_items'::regclass AND conname='personal_note_owner') THEN
    ALTER TABLE note_group_items ADD CONSTRAINT personal_note_owner FOREIGN KEY(note_id,owner_id)
      REFERENCES notes(id,user_id) ON DELETE CASCADE;
    ALTER TABLE note_group_items ADD CONSTRAINT personal_group_owner FOREIGN KEY(group_id,owner_id)
      REFERENCES note_groups(id,user_id) ON DELETE CASCADE;
  END IF;
END
$constraints$;
CREATE OR REPLACE FUNCTION personal_item_owner() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW.owner_id IS NULL THEN
    SELECT user_id INTO NEW.owner_id FROM note_groups WHERE id=NEW.group_id FOR KEY SHARE;
  END IF;
  RETURN NEW;
END
$fn$;
DROP TRIGGER IF EXISTS personal_item_owner ON note_group_items;
CREATE TRIGGER personal_item_owner BEFORE INSERT OR UPDATE ON note_group_items
  FOR EACH ROW EXECUTE FUNCTION personal_item_owner();
CREATE OR REPLACE FUNCTION shared_active_note() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE note_owner uuid; trashed boolean;
BEGIN
  SELECT user_id,is_deleted INTO note_owner,trashed FROM notes WHERE id=NEW.note_id FOR UPDATE;
  IF NOT FOUND OR trashed OR note_owner IS DISTINCT FROM NEW.owner_id THEN
    RAISE EXCEPTION 'concesion_no_activa' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$fn$;
DROP TRIGGER IF EXISTS shared_active_note ON shared_notes;
CREATE TRIGGER shared_active_note BEFORE INSERT OR UPDATE ON shared_notes
  FOR EACH ROW EXECUTE FUNCTION shared_active_note();
CREATE OR REPLACE FUNCTION revoke_trashed_note() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW.is_deleted OR OLD.is_deleted THEN DELETE FROM shared_notes WHERE note_id=NEW.id; END IF;
  RETURN NEW;
END
$fn$;
DROP TRIGGER IF EXISTS revoke_trashed_note ON notes;
CREATE TRIGGER revoke_trashed_note AFTER UPDATE OF is_deleted ON notes
  FOR EACH ROW EXECUTE FUNCTION revoke_trashed_note();
DROP VIEW IF EXISTS v_shared_notes;
CREATE VIEW v_shared_notes AS
SELECT n.id,n.title,n.content,n.color,
  CASE WHEN sn.include_images IS TRUE THEN n.images ELSE ARRAY[]::text[] END AS images,
  u.username AS shared_by,sn.can_edit,sn.include_images,sn.created_at,sn.shared_with_id
FROM notes n JOIN shared_notes sn ON sn.note_id=n.id AND sn.owner_id=n.user_id
JOIN users u ON u.id=sn.owner_id WHERE n.is_deleted IS FALSE;
~~~

`shared_with_id` solo permite filtrar la vista dentro de SQL; nunca se serializa una fila completa. La API sigue usando exclusivamente `sharedNoteColumns` y `projectSharedNote` de B1. El trigger de concesiones bloquea la nota también ante una escritura SQL directa. Las FKs compuestas impiden cambiar propietarios dejando concesiones o asociaciones cruzadas. El backfill no elige entre propietarios discordantes: el bloque previo ya los rechaza. Los `BEGIN/END` dentro de `$...$` son cuerpos PL/pgSQL permitidos por el README.

- [ ] **Step 4: Verde, manifiesto, formato y tipos.**

~~~bash
backend/node_modules/.bin/prettier --write backend/src/__tests__/pg/sharingMigration.test.ts
(cd backend && npm run typecheck)
(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/sharingMigration.test.ts)
(cd backend && npm run migrate:manifest:check)
~~~

Esperado: código 0 en los cuatro comandos, 1 suite/25 casos verdes y manifiesto histórico sin diferencias. Prettier no tiene parser SQL instalado: revisar el SQL con el runner real, sin instalar plugins. Delta: `test:pg` +1/+25, acumulado 7/88; backend `test:ci` 51/502 y frontend 26/138 sin variación. No ejecutar SQL productivo.

- [ ] **Step 5: Commit.**

~~~bash
git add backend/migrations/005_comparticion_privada.sql backend/src/__tests__/pg/sharingMigration.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(privacidad): protege concesiones y asociaciones en PostgreSQL"
~~~

Esperado: un commit con esos dos archivos y resultado PG registrado en la revisión.

### Task 6.2: Recurso de permisos y edición serializada

**Files:** crear `backend/src/utils/noteLocks.ts`, `backend/src/__tests__/helpers/sharingFixture.ts` y `backend/src/__tests__/pg/sharingApi.test.ts`; modificar `backend/src/controllers/note/NoteSharingController.ts`, `backend/src/routes/noteRoutes.ts`, `backend/src/validation/schemas/operations.schema.ts`, `backend/src/__tests__/noteSharing.controller.test.ts` y `backend/src/__tests__/sharedNotePrivacy.test.ts`.

**Interfaces:** Consumes: B-M3, `withTransaction`, selección por id B5 y proyección B1. Produces: `GET/POST /api/notes/:id/permissions`, `PATCH/DELETE /api/notes/:id/permissions/:recipientUserId`, `DELETE /api/notes/shared-notes/:id/permission`. Los alias de B5 siguen validados y llaman a los mismos métodos transaccionales. Listar devuelve solo id y nombre visible del destinatario y dos booleanos. Conceder conserva el upsert de B5; modificar no crea una concesión ausente. Revocar y salir responden 204 aunque la concesión ya no exista.

- [ ] **Step 1: Rojo.** Crear el helper `sharingFixture.ts`; no simula la base ni autentica mediante un doble:

~~~ts
import { Express } from 'express';
import { Pool } from 'pg';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import { createTestDb, TestDb } from './testDb';
export interface SharingFixture { db: TestDb; app: Express; close(): Promise<void>; }
export async function openSharingFixture(): Promise<SharingFixture> {
  const db = await createTestDb();
  const previous = process.env.DB_NAME;
  process.env.DB_NAME = db.name;
  jest.resetModules();
  let appPool: Pool | undefined;
  try {
    appPool = (await import('../../database')).pool;
    const app = (await import('../../app')).createApp();
    return { db, app, close: async () => {
      await appPool!.end(); await db.drop();
      if (previous === undefined) delete process.env.DB_NAME; else process.env.DB_NAME = previous;
    } };
  } catch (e) {
    if (appPool) await appPool.end(); await db.drop();
    if (previous === undefined) delete process.env.DB_NAME; else process.env.DB_NAME = previous;
    throw e;
  }
}
export async function seedSharing(f: SharingFixture) {
  await f.db.pool.query('TRUNCATE users CASCADE');
  const ids: Record<string, string> = {}, headers: Record<string, Record<string, string>> = {};
  for (const name of ['Owner','Reader','Editor','Stranger','Revoked']) {
    const email = name.toLowerCase() + '@example.test';
    ids[name] = (await f.db.pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3) RETURNING id', [name,email,'sintetica'])).rows[0].id;
    headers[name] = { 'X-Requested-With': 'XMLHttpRequest', Authorization: 'Bearer ' + jwt.sign(
      { id: ids[name], email }, process.env.JWT_SECRET!, { expiresIn: '1h', jwtid: randomUUID() }) };
  }
  const note = (await f.db.pool.query("INSERT INTO notes(title,content,user_id,images) VALUES('Sintética','Texto',$1,ARRAY['/uploads/note-images/privada.png']) RETURNING id", [ids.Owner])).rows[0].id as string;
  for (const name of ['Reader','Editor','Revoked']) await f.db.pool.query(
    'INSERT INTO shared_notes(note_id,owner_id,shared_with_id,can_edit,include_images) VALUES($1,$2,$3,$4,false)',
    [note,ids.Owner,ids[name],name === 'Editor']);
  await f.db.pool.query('DELETE FROM shared_notes WHERE note_id=$1 AND shared_with_id=$2',[note,ids.Revoked]);
  return { ids, headers, note, root: '/api/notes/' + note };
}
~~~

Crear `sharingApi.test.ts` completo:

~~~ts
import request from 'supertest';
import { openSharingFixture, seedSharing, SharingFixture } from '../helpers/sharingFixture';
let f: SharingFixture, s: Awaited<ReturnType<typeof seedSharing>>;
beforeAll(async () => { f = await openSharingFixture(); });
beforeEach(async () => { s = await seedSharing(f); });
afterAll(async () => { if (f) await f.close(); });
it.each(['Owner','Reader','Editor','Stranger','Revoked'])('proyección y escritura efectiva de %s', async role => {
  const list = await request(f.app).get('/api/notes/shared-notes').set(s.headers[role]);
  expect(list.status).toBe(200);
  expect(list.body.sharedNotes).toHaveLength(['Reader','Editor'].includes(role) ? 1 : 0);
  const edit = await request(f.app).put('/api/notes/shared-notes/' + s.note).set(s.headers[role]).send({ title: 'Editada' });
  expect(edit.status).toBe(role === 'Editor' ? 200 : 403);
  for (const row of [...list.body.sharedNotes, ...(edit.status === 200 ? [edit.body.note] : [])]) {
    expect(Object.keys(row).sort()).toEqual(['id','title','content','color','images','shared_by','can_edit','include_images','created_at'].sort());
    expect(row.images).toEqual([]);
    expect(JSON.stringify(row)).not.toContain('privada.png');
  }
});
it.each(['Reader','Editor','Stranger'])('solo el propietario administra: %s', async role => {
  expect((await request(f.app).get(s.root + '/permissions').set(s.headers[role])).status).toBe(404);
  expect((await request(f.app).post(s.root + '/permissions').set(s.headers[role]).send({ recipientUserId: s.ids.Revoked })).status).toBe(404);
  expect((await request(f.app).patch(s.root + '/permissions/' + s.ids.Reader).set(s.headers[role]).send({ canEdit: true })).status).toBe(403);
  expect((await request(f.app).delete(s.root + '/permissions/' + s.ids.Reader).set(s.headers[role])).status).toBe(404);
});
it('el propietario lista, concede, modifica y revoca idempotentemente por id', async () => {
  const url = s.root + '/permissions';
  const list = await request(f.app).get(url).set(s.headers.Owner);
  expect(list.status).toBe(200);
  expect(list.body.permissions).toEqual(expect.arrayContaining([
    { recipientUserId: s.ids.Reader, username: 'Reader', canEdit: false, includeImages: false }
  ]));
  expect(JSON.stringify(list.body)).not.toContain('example.test');
  expect((await request(f.app).post(url).set(s.headers.Owner).send({ recipientUserId: s.ids.Revoked, canEdit: true, includeImages: false })).status).toBe(200);
  expect((await request(f.app).patch(url + '/' + s.ids.Editor).set(s.headers.Owner).send({ includeImages: true })).status).toBe(200);
  const edited = await request(f.app).put('/api/notes/shared-notes/' + s.note).set(s.headers.Editor).send({ content: 'Texto nuevo' });
  expect(edited.body.note.images).toEqual(['/uploads/note-images/privada.png']);
  for (let i=0;i<2;i++) expect((await request(f.app).delete(url + '/' + s.ids.Editor).set(s.headers.Owner)).status).toBe(204);
  expect((await request(f.app).put('/api/notes/shared-notes/' + s.note).set(s.headers.Editor).send({ title: 'Denegada' })).status).toBe(403);
});
it('salir elimina exclusivamente la concesión del actor y es repetible', async () => {
  const url = '/api/notes/shared-notes/' + s.note + '/permission';
  for (let i=0;i<2;i++) expect((await request(f.app).delete(url).set(s.headers.Reader)).status).toBe(204);
  expect((await f.db.pool.query('SELECT shared_with_id FROM shared_notes ORDER BY shared_with_id')).rows).toEqual([{ shared_with_id: s.ids.Editor }]);
  expect((await request(f.app).get('/api/notes/shared-notes').set(s.headers.Reader)).body.sharedNotes).toEqual([]);
});
it('los alias rechazan destinatarios por nombre y cuerpo ambiguo', async () => {
  expect((await request(f.app).post('/api/notes/share').set(s.headers.Owner).send({ noteId: s.note, username: 'Reader' })).status).toBe(400);
  expect((await request(f.app).put(s.root + '/share-permissions').set(s.headers.Owner).send({ recipientUserId: s.ids.Reader, canEdit: true, email: 'reader@example.test' })).status).toBe(400);
});
it('los contratos nuevos son cerrados, incluido un editor de imágenes', async () => {
  for (const body of [{}, { canEdit: 'true' }, { canEdit: true, recipientUserId: s.ids.Reader }])
    expect((await request(f.app).patch(s.root + '/permissions/' + s.ids.Reader).set(s.headers.Owner).send(body)).status).toBe(400);
  for (const field of ['images','user_id','is_deleted','color'])
    expect((await request(f.app).put('/api/notes/shared-notes/' + s.note).set(s.headers.Editor).send({ title: 'x', [field]: 'x' })).status).toBe(400);
  expect((await request(f.app).delete(s.root + '/permissions/no-uuid').set(s.headers.Owner)).status).toBe(400);
});
it('el anónimo no lista ni abandona permisos', async () => {
  expect((await request(f.app).get(s.root + '/permissions')).status).toBe(401);
  expect((await request(f.app).delete('/api/notes/shared-notes/' + s.note + '/permission').set('X-Requested-With','XMLHttpRequest')).status).toBe(401);
});
it('ninguna ruta administra una nota en papelera', async () => {
  await f.db.pool.query('UPDATE notes SET is_deleted=true,deleted_at=NOW() WHERE id=$1', [s.note]);
  expect((await request(f.app).get(s.root + '/permissions').set(s.headers.Owner)).status).toBe(404);
  expect((await request(f.app).post('/api/notes/share').set(s.headers.Owner).send({ noteId: s.note, recipientUserId: s.ids.Reader })).status).toBe(404);
  expect((await request(f.app).put(s.root + '/share-permissions').set(s.headers.Owner).send({ recipientUserId: s.ids.Reader, canEdit: true })).status).toBe(403);
});
~~~

- [ ] **Step 2: Ejecutar rojo.**

~~~bash
(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/sharingApi.test.ts)
~~~

Esperado: 1 suite/14 casos, con fallos por rutas inexistentes y por compartir en papelera. Las pruebas de proyección ya pasan; conservarlas.

- [ ] **Step 3: Implementación mínima.** Crear `noteLocks.ts`:

~~~ts
import { PoolClient } from 'pg';
export async function lockNote(client: PoolClient, id: string): Promise<void> {
  await client.query('SELECT id FROM notes WHERE id=$1 FOR UPDATE /* b6-note */', [id]);
}
~~~

En `NoteSharingController.ts` añadir imports de `withTransaction` desde `../../utils/db` y `lockNote` desde `../../utils/noteLocks`. Conservar literalmente `getSharedNotes`, `searchUsers` y los imports de la proyección. Sustituir `shareNote`, `updateSharedNotePermissions` y `updateSharedNote` por estos métodos y añadir los cinco nuevos:

~~~ts
async shareNote(req: BodyRequest<typeof schema_operations.shareBody>, res: Response, next: NextFunction): Promise<void> {
  try {
    const { noteId,recipientUserId,includeImages=true,canEdit=false } = req.body;
    if (!noteId || !recipientUserId || 'username' in req.body || 'email' in req.body)
      throw new BadRequestError('Se requieren noteId y recipientUserId');
    await withTransaction(async client => {
      await lockNote(client, noteId);
      const ownerId = req.user!.id;
      const note = await client.query('SELECT id FROM notes WHERE id=$1 AND user_id=$2 AND is_deleted IS FALSE', [noteId,ownerId]);
      if (!note.rows.length) throw new NotFoundError('Nota no encontrada o no tienes permiso');
      const target = await client.query('SELECT id FROM users WHERE id=$1', [recipientUserId]);
      if (!target.rows.length) throw new NotFoundError('Usuario no encontrado');
      if (recipientUserId === ownerId) throw new BadRequestError('No puedes compartir una nota contigo mismo');
      const existing = await client.query('SELECT 1 FROM shared_notes WHERE note_id=$1 AND shared_with_id=$2', [noteId,recipientUserId]);
      if (existing.rows.length) await client.query('UPDATE shared_notes SET can_edit=$1,include_images=$2,updated_at=CURRENT_TIMESTAMP WHERE note_id=$3 AND shared_with_id=$4', [canEdit,includeImages,noteId,recipientUserId]);
      else await client.query('INSERT INTO shared_notes(note_id,owner_id,shared_with_id,can_edit,include_images) VALUES($1,$2,$3,$4,$5)', [noteId,ownerId,recipientUserId,canEdit,includeImages]);
    });
    res.status(200).json({ success: true, message: 'Permisos de nota compartida actualizados' });
  } catch (error) { next(error); }
}
async updateSharedNotePermissions(req: BodyRequest<typeof schema_operations.sharePermissionsBody>, res: Response, next: NextFunction): Promise<void> {
  try {
    const { recipientUserId,canEdit,includeImages } = req.body;
    if (!recipientUserId || 'username' in req.body || 'email' in req.body)
      throw new BadRequestError('Se requiere recipientUserId');
    await withTransaction(async client => {
      await lockNote(client, req.params.id);
      const target = await client.query('SELECT id FROM users WHERE id=$1', [recipientUserId]);
      if (!target.rows.length) throw new NotFoundError('Usuario no encontrado');
      const permitted = await client.query(`SELECT 1 FROM shared_notes s JOIN notes n ON n.id=s.note_id
        WHERE s.note_id=$1 AND s.owner_id=$2 AND s.shared_with_id=$3
          AND n.user_id=s.owner_id AND n.is_deleted IS FALSE`, [req.params.id,req.user!.id,recipientUserId]);
      if (!permitted.rows.length) throw new ForbiddenError('No tienes permiso para modificar los permisos de esta nota compartida');
      const { setClause,values } = buildPartialUpdate({ can_edit: canEdit,include_images: includeImages },4);
      if (!setClause) throw new BadRequestError('Faltan permisos');
      await client.query(`UPDATE shared_notes SET updated_at=CURRENT_TIMESTAMP, ${setClause}
        WHERE note_id=$1 AND owner_id=$2 AND shared_with_id=$3`, [req.params.id,req.user!.id,recipientUserId,...values]);
    });
    res.json({ message: 'Permisos actualizados exitosamente' });
  } catch (error) { next(error); }
}
async updateSharedNote(req: BodyRequest<typeof schema_operations.sharedEditBody>, res: Response, next: NextFunction): Promise<void> {
  try {
    if (Object.keys(req.body).some(k => !['title','content'].includes(k)))
      throw new BadRequestError('Solo puedes editar título y contenido');
    const { setClause,values,nextIndex } = buildPartialUpdate({ title: req.body.title,content: req.body.content });
    if (!setClause) throw new BadRequestError('No hay campos para actualizar');
    const note = await withTransaction(async client => {
      await lockNote(client, req.params.id);
      const permitted = await client.query(`SELECT sn.can_edit FROM shared_notes sn JOIN notes n ON n.id=sn.note_id
        WHERE sn.note_id=$1 AND sn.shared_with_id=$2 AND sn.can_edit IS TRUE
        AND n.is_deleted IS FALSE AND sn.owner_id=n.user_id`, [req.params.id,req.user!.id]);
      if (!permitted.rows.length) throw new ForbiddenError('No tienes permiso para editar esta nota');
      const result = await client.query(`WITH edited AS (
        UPDATE notes n SET ${setClause},updated_at=CURRENT_TIMESTAMP
        WHERE n.id=$${nextIndex} AND n.is_deleted IS FALSE
          AND EXISTS (SELECT 1 FROM shared_notes sn WHERE sn.note_id=n.id AND sn.owner_id=n.user_id
            AND sn.shared_with_id=$${nextIndex+1} AND sn.can_edit IS TRUE)
        RETURNING n.id,n.title,n.content,n.color,n.images,n.user_id)
        SELECT ${sharedNoteColumns} FROM edited n JOIN shared_notes sn ON sn.note_id=n.id
        JOIN users u ON u.id=sn.owner_id WHERE sn.shared_with_id=$${nextIndex+1} AND sn.owner_id=n.user_id`, [...values,req.params.id,req.user!.id]);
      if (!result.rows.length) throw new NotFoundError('Nota no encontrada');
      return projectSharedNote(result.rows[0]);
    });
    res.json({ success: true,note });
  } catch (error) { next(error); }
}
async listPermissions(req: Request,res: Response,next: NextFunction): Promise<void> {
  try {
    const permissions = await withTransaction(async client => {
      await lockNote(client,req.params.id);
      const note = await client.query('SELECT id FROM notes WHERE id=$1 AND user_id=$2 AND is_deleted IS FALSE', [req.params.id,req.user!.id]);
      if (!note.rows.length) throw new NotFoundError('Nota no encontrada');
      const result = await client.query(`SELECT s.shared_with_id AS "recipientUserId",u.username,
        s.can_edit AS "canEdit",s.include_images AS "includeImages"
        FROM shared_notes s JOIN users u ON u.id=s.shared_with_id
        WHERE s.note_id=$1 ORDER BY u.username,s.shared_with_id`, [req.params.id]);
      return result.rows;
    });
    res.json({ permissions });
  } catch (error) { next(error); }
}
async grantPermission(req: Request,res: Response,next: NextFunction): Promise<void> {
  req.body = { ...req.body,noteId: req.params.id };
  await this.shareNote(req,res,next);
}
async changePermission(req: Request,res: Response,next: NextFunction): Promise<void> {
  req.body = { ...req.body,recipientUserId: req.params.recipientUserId };
  await this.updateSharedNotePermissions(req,res,next);
}
async revokePermission(req: Request,res: Response,next: NextFunction): Promise<void> {
  try {
    await withTransaction(async client => {
      await lockNote(client,req.params.id);
      const note = await client.query('SELECT id FROM notes WHERE id=$1 AND user_id=$2 AND is_deleted IS FALSE', [req.params.id,req.user!.id]);
      if (!note.rows.length) throw new NotFoundError('Nota no encontrada');
      await client.query('DELETE FROM shared_notes WHERE note_id=$1 AND shared_with_id=$2', [req.params.id,req.params.recipientUserId]);
    });
    res.status(204).end();
  } catch (error) { next(error); }
}
async leavePermission(req: Request,res: Response,next: NextFunction): Promise<void> {
  try {
    await withTransaction(async client => {
      await lockNote(client,req.params.id);
      await client.query('DELETE FROM shared_notes WHERE note_id=$1 AND shared_with_id=$2 AND owner_id<>$2', [req.params.id,req.user!.id]);
    });
    res.status(204).end();
  } catch (error) { next(error); }
}
~~~

El bloqueo se toma antes de consultar estado o permiso, y `res` solo se escribe después del COMMIT. Un fallo hace ROLLBACK y libera el cliente mediante `withTransaction`. Añadir a `operations.schema.ts`, junto a los esquemas de compartición:

~~~ts
export const permissionParams = z.object({ id: uuid, recipientUserId: uuid }).strict();
export const permissionGrantBody = shareBody.omit({ noteId: true });
export const permissionPatchBody = z.object({ canEdit: z.boolean().optional(), includeImages: z.boolean().optional() })
  .strict().refine(data => data.canEdit !== undefined || data.includeImages !== undefined, 'Faltan permisos');
~~~

En `noteRoutes.ts` importar `NoteSharingController` desde `../controllers/note/NoteSharingController`, crear `const sharing = new NoteSharingController();` junto a `noteController` y añadir después de `router.use(authenticateToken)`:

~~~ts
router.get('/:id/permissions',checkParams(op.idParams),checkQuery(op.emptyBody),asyncHandler(sharing.listPermissions.bind(sharing)));
router.post('/:id/permissions',checkParams(op.idParams),checkBody(op.permissionGrantBody),asyncHandler(sharing.grantPermission.bind(sharing)));
router.patch('/:id/permissions/:recipientUserId',checkParams(op.permissionParams),checkBody(op.permissionPatchBody),asyncHandler(sharing.changePermission.bind(sharing)));
router.delete('/:id/permissions/:recipientUserId',checkParams(op.permissionParams),checkBody(op.emptyBody),asyncHandler(sharing.revokePermission.bind(sharing)));
router.delete('/shared-notes/:id/permission',checkParams(op.idParams),checkBody(op.emptyBody),asyncHandler(sharing.leavePermission.bind(sharing)));
~~~

Mantener los alias existentes y sus esquemas. Los dos tests unitarios antiguos de compartición usan respuestas en cola para las consultas de negocio. Añadir a cada uno los siguientes dobles, conservando todos sus títulos, cuerpos y aserciones. Solo estos tests unitarios aíslan la transacción y el bloqueo; los tests PG anteriores y las carreras de 6.3 no los simulan:

~~~ts
jest.mock('../utils/db', () => ({
  withTransaction: (work: (client: unknown) => unknown) => work(require('../database').pool),
}));
jest.mock('../utils/noteLocks', () => ({ lockNote: async () => {} }));
~~~

- [ ] **Step 4: Verde, formato y tipos.**

~~~bash
backend/node_modules/.bin/prettier --write backend/src/utils/noteLocks.ts backend/src/controllers/note/NoteSharingController.ts backend/src/routes/noteRoutes.ts backend/src/validation/schemas/operations.schema.ts backend/src/__tests__/helpers/sharingFixture.ts backend/src/__tests__/pg/sharingApi.test.ts backend/src/__tests__/noteSharing.controller.test.ts backend/src/__tests__/sharedNotePrivacy.test.ts
(cd backend && npm run typecheck)
(cd backend && npm test -- --runInBand noteSharing.controller sharedNotePrivacy recipientMutations recipientSearch operations.schema logSinks)
(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/sharingApi.test.ts)
~~~

Esperado: código 0, seis suites unitarias existentes sin pérdida de casos y 14/14 casos PG. Delta: `test:pg` +1/+14, acumulado 8/102; `test:ci` backend 51/502 y frontend 26/138 sin variación. El comparador conserva los nombres de B1 y B5.

- [ ] **Step 5: Commit.**

~~~bash
git add backend/src/utils/noteLocks.ts backend/src/controllers/note/NoteSharingController.ts backend/src/routes/noteRoutes.ts backend/src/validation/schemas/operations.schema.ts backend/src/__tests__/helpers/sharingFixture.ts backend/src/__tests__/pg/sharingApi.test.ts backend/src/__tests__/noteSharing.controller.test.ts backend/src/__tests__/sharedNotePrivacy.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(permisos): administra concesiones con bloqueo común de nota"
~~~

Esperado: commit de esta unidad con sus resultados registrados.

### Task 6.3: Papelera atómica, caducidad y carreras reales

**Files:** crear `backend/src/utils/noteLifecycle.ts` y `backend/src/__tests__/pg/sharingRaces.test.ts`; modificar `backend/src/controllers/note/NoteCrudController.ts`, `backend/src/controllers/note/NoteGroupController.ts`, `backend/src/utils/cleanupTasks.ts`, `backend/src/routes/noteRoutes.ts`, `backend/src/validation/schemas/operations.schema.ts` y `backend/src/__tests__/notes.controller.test.ts`.

**Interfaces:** Consumes: bloqueo de nota y concesiones de 6.1/6.2, `assertOwnedNotes` de B1. Produces: eliminación individual y masiva con revocación en una transacción, restauración privada, vaciado y caducidad con orden de bloqueo por id. Nueva ruta `POST /api/notes/bulk-delete` con `{noteIds}`; conserva `DELETE /api/notes/trash/empty`. La primera eliminación mueve a papelera; una nota ya en papelera se borra definitivamente, también en el lote. Un lote con un id ajeno falla entero. El registro y la cola física de adjuntos siguen esperando B10/B12.

- [ ] **Step 1: Rojo.** Crear `sharingRaces.test.ts` completo. Los puntos de espera usan `pg_blocking_pids`, no una duración arbitraria como prueba de exclusión:

~~~ts
import request from 'supertest';
import { PoolClient } from 'pg';
import { openSharingFixture, seedSharing, SharingFixture } from '../helpers/sharingFixture';
let f: SharingFixture, s: Awaited<ReturnType<typeof seedSharing>>;
let expireTrash: () => Promise<void>;
beforeAll(async () => {
  f = await openSharingFixture();
  expireTrash = async () => {
    const lifecycle = require('../../utils/noteLifecycle') as { expireTrash(): Promise<void> };
    await lifecycle.expireTrash();
  };
});
beforeEach(async () => { s = await seedSharing(f); });
afterEach(async () => {
  await f.db.pool.query('DROP TRIGGER IF EXISTS b6_pause ON notes; DROP TRIGGER IF EXISTS b6_pause ON shared_notes; DROP FUNCTION IF EXISTS b6_pause()');
});
afterAll(async () => { if (f) await f.close(); });
async function blockedBy(pid: number): Promise<number> {
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    const r = await f.db.pool.query('SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))', [pid]);
    if (r.rows.length) return r.rows[0].pid;
    await new Promise(resolve => setTimeout(resolve,20));
  }
  throw new Error('No apareció el bloqueo esperado');
}
async function holder(): Promise<{ client: PoolClient; pid: number }> {
  const client = await f.db.pool.connect();
  const pid = (await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  return { client,pid };
}
async function pause(table: 'notes'|'shared_notes', event: 'UPDATE OF title'|'DELETE') {
  await f.db.pool.query(`CREATE FUNCTION b6_pause() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_advisory_xact_lock(6006);
    IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW; END $$;
    CREATE TRIGGER b6_pause BEFORE ${event} ON ${table} FOR EACH ROW EXECUTE FUNCTION b6_pause()`);
}
const edit = () => request(f.app).put('/api/notes/shared-notes/' + s.note).set(s.headers.Editor).send({ title: 'Editada' }).then(r => r);
const revoke = () => request(f.app).delete(s.root + '/permissions/' + s.ids.Editor).set(s.headers.Owner).then(r => r);
it.each(['revoke','trash'])('la edición autorizada termina antes de %s que espera su nota', async action => {
  await pause('notes','UPDATE OF title');
  const h = await holder(); let a: ReturnType<typeof edit> | undefined, b: ReturnType<typeof revoke> | undefined;
  try {
    await h.client.query('SELECT pg_advisory_lock(6006)');
    a = edit(); const editorPid = await blockedBy(h.pid);
    b = action==='revoke' ? revoke() : request(f.app).delete(s.root).set(s.headers.Owner).then(r=>r);
    await blockedBy(editorPid);
    await h.client.query('SELECT pg_advisory_unlock(6006)');
    expect((await a).status).toBe(200); expect((await b).status).toBe(action==='revoke'?204:200);
    expect((await edit()).status).toBe(403);
  } finally {
    await h.client.query('SELECT pg_advisory_unlock_all()'); h.client.release();
    await Promise.allSettled([a,b].filter(Boolean));
  }
});
it.each(['revoke','trash'])('la edición que espera %s vuelve a comprobar y no escribe', async action => {
  await pause('shared_notes','DELETE');
  const h = await holder(); let a: ReturnType<typeof revoke> | undefined, b: ReturnType<typeof edit> | undefined;
  try {
    await h.client.query('SELECT pg_advisory_lock(6006)');
    a = action==='revoke' ? revoke() : request(f.app).delete(s.root).set(s.headers.Owner).then(r=>r);
    const revokerPid = await blockedBy(h.pid);
    b = edit(); await blockedBy(revokerPid);
    await h.client.query('SELECT pg_advisory_unlock(6006)');
    expect((await a).status).toBe(action==='revoke'?204:200); expect((await b).status).toBe(403);
    expect((await f.db.pool.query('SELECT title FROM notes WHERE id=$1',[s.note])).rows[0].title).toBe('Sintética');
  } finally {
    await h.client.query('SELECT pg_advisory_unlock_all()'); h.client.release();
    await Promise.allSettled([a,b].filter(Boolean));
  }
});
it.each(['grant','change','revoke','leave','edit','delete','restore','bulk','empty','expire'])('%s espera la misma fila de nota', async action => {
  if (['restore','empty','expire'].includes(action))
    await f.db.pool.query("UPDATE notes SET is_deleted=true,deleted_at=NOW()-INTERVAL '31 days' WHERE id=$1",[s.note]);
  const h = await holder(); let pending: Promise<{status:number}> | undefined;
  try {
    await h.client.query('BEGIN');
    await h.client.query('SELECT id FROM notes WHERE id=$1 FOR UPDATE',[s.note]);
    const calls: Record<string,()=>Promise<{status:number}>> = {
      grant: () => request(f.app).post(s.root+'/permissions').set(s.headers.Owner).send({recipientUserId:s.ids.Revoked}).then(r=>r),
      change: () => request(f.app).patch(s.root+'/permissions/'+s.ids.Editor).set(s.headers.Owner).send({canEdit:false}).then(r=>r),
      revoke, edit,
      leave: () => request(f.app).delete('/api/notes/shared-notes/'+s.note+'/permission').set(s.headers.Editor).then(r=>r),
      delete: () => request(f.app).delete(s.root).set(s.headers.Owner).then(r=>r),
      restore: () => request(f.app).post('/api/notes/trash/'+s.note+'/restore').set(s.headers.Owner).then(r=>r),
      bulk: () => request(f.app).post('/api/notes/bulk-delete').set(s.headers.Owner).send({noteIds:[s.note]}).then(r=>r),
      empty: () => request(f.app).delete('/api/notes/trash/empty').set(s.headers.Owner).then(r=>r),
      expire: () => expireTrash().then(()=>({status:200})),
    };
    pending = calls[action](); await blockedBy(h.pid);
    await h.client.query('COMMIT');
    expect([200,204]).toContain((await pending).status);
    if (['change','revoke','leave','delete','bulk','empty','expire'].includes(action))
      expect((await edit()).status).toBe(403);
  } finally {
    await h.client.query('ROLLBACK'); h.client.release();
    if (pending) await Promise.allSettled([pending]);
  }
});
it('borrar después de una restauración concurrente vuelve a leer el estado bajo bloqueo', async () => {
  await f.db.pool.query('UPDATE notes SET is_deleted=true,deleted_at=NOW() WHERE id=$1',[s.note]);
  const h=await holder(); let pending:Promise<{status:number}>|undefined;
  try {
    await h.client.query('BEGIN');
    await h.client.query('SELECT id FROM notes WHERE id=$1 FOR UPDATE',[s.note]);
    pending=request(f.app).delete(s.root).set(s.headers.Owner).then(r=>r);
    await blockedBy(h.pid);
    await h.client.query('UPDATE notes SET is_deleted=false,deleted_at=NULL WHERE id=$1',[s.note]);
    await h.client.query('COMMIT');
    expect((await pending).status).toBe(200);
    expect((await f.db.pool.query('SELECT id,is_deleted FROM notes WHERE id=$1',[s.note])).rows).toEqual([{id:s.note,is_deleted:true}]);
  } finally {
    await h.client.query('ROLLBACK');h.client.release();
    if(pending)await Promise.allSettled([pending]);
  }
});
it('papelera individual y restauración nunca recuperan concesiones', async () => {
  expect((await request(f.app).delete(s.root).set(s.headers.Owner)).status).toBe(200);
  expect((await f.db.pool.query('SELECT * FROM shared_notes')).rows).toEqual([]);
  expect((await request(f.app).post('/api/notes/trash/'+s.note+'/restore').set(s.headers.Owner)).status).toBe(200);
  expect((await request(f.app).get('/api/notes/shared-notes').set(s.headers.Editor)).body.sharedNotes).toEqual([]);
  expect((await edit()).status).toBe(403);
  expect((await request(f.app).get(s.root+'/permissions').set(s.headers.Owner)).body.permissions).toEqual([]);
});
it('un lote revoca activas y elimina las que ya estaban en papelera', async () => {
  const old = (await f.db.pool.query("INSERT INTO notes(title,user_id,is_deleted,deleted_at) VALUES('Antigua',$1,true,NOW()) RETURNING id",[s.ids.Owner])).rows[0].id;
  expect((await request(f.app).post('/api/notes/bulk-delete').set(s.headers.Owner).send({noteIds:[old,s.note]})).status).toBe(200);
  expect((await f.db.pool.query('SELECT id,is_deleted FROM notes')).rows).toEqual([{id:s.note,is_deleted:true}]);
  expect((await f.db.pool.query('SELECT * FROM shared_notes')).rows).toEqual([]);
});
it('un id ajeno o repetido no produce un lote parcial', async () => {
  const foreign = (await f.db.pool.query("INSERT INTO notes(title,user_id) VALUES('Ajena',$1) RETURNING id",[s.ids.Stranger])).rows[0].id;
  expect((await request(f.app).post('/api/notes/bulk-delete').set(s.headers.Owner).send({noteIds:[s.note,foreign]})).status).toBe(404);
  expect((await request(f.app).post('/api/notes/bulk-delete').set(s.headers.Owner).send({noteIds:[s.note,s.note]})).status).toBe(400);
  expect((await f.db.pool.query('SELECT is_deleted FROM notes WHERE id=$1',[s.note])).rows[0].is_deleted).toBe(false);
  expect((await f.db.pool.query('SELECT * FROM shared_notes')).rows).toHaveLength(2);
});
it.each(['create','add'])('la asociación %s verifica propiedad después de esperar dentro de la transacción', async action => {
  const note = (await f.db.pool.query("INSERT INTO notes(title,user_id) VALUES('Sin concesión',$1) RETURNING id",[s.ids.Owner])).rows[0].id;
  const group = (await f.db.pool.query("INSERT INTO note_groups(name,user_id) VALUES('Personal',$1) RETURNING id",[s.ids.Owner])).rows[0].id;
  const h = await holder(); let pending: Promise<{status:number}> | undefined;
  try {
    await h.client.query('BEGIN');
    await h.client.query('UPDATE notes SET user_id=$1 WHERE id=$2',[s.ids.Stranger,note]);
    pending = action==='create'
      ? request(f.app).post('/api/groups').set(s.headers.Owner).send({name:'Nueva',noteIds:[s.note,note]}).then(r=>r)
      : request(f.app).post('/api/groups/add-note').set(s.headers.Owner).send({groupId:group,noteId:note}).then(r=>r);
    await blockedBy(h.pid); await h.client.query('COMMIT');
    expect((await pending).status).toBe(400);
    expect((await f.db.pool.query('SELECT * FROM note_group_items')).rows).toEqual([]);
    expect((await f.db.pool.query('SELECT * FROM note_groups')).rows).toHaveLength(1);
  } finally {
    await h.client.query('ROLLBACK'); h.client.release();
    if (pending) await Promise.allSettled([pending]);
  }
});
it('quitar asociación exige ambas propiedades dentro de la transacción', async () => {
  const group = (await f.db.pool.query("INSERT INTO note_groups(name,user_id) VALUES('Personal',$1) RETURNING id",[s.ids.Owner])).rows[0].id;
  await f.db.pool.query('INSERT INTO note_group_items(group_id,note_id) VALUES($1,$2)',[group,s.note]);
  const url='/api/groups/'+group+'/notes/'+s.note;
  expect((await request(f.app).delete(url).set(s.headers.Stranger)).status).toBe(400);
  expect((await f.db.pool.query('SELECT * FROM note_group_items')).rows).toHaveLength(1);
  expect((await request(f.app).delete(url).set(s.headers.Owner)).status).toBe(200);
  expect((await f.db.pool.query('SELECT * FROM note_group_items')).rows).toEqual([]);
});
it('un fallo después de revocar revierte todo y libera el bloqueo', async () => {
  await f.db.pool.query(`CREATE FUNCTION b6_pause() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo_sintetico' USING ERRCODE='23514'; END $$;
    CREATE TRIGGER b6_pause BEFORE UPDATE ON notes FOR EACH ROW EXECUTE FUNCTION b6_pause()`);
  expect((await request(f.app).delete(s.root).set(s.headers.Owner)).status).toBe(500);
  expect((await f.db.pool.query('SELECT * FROM shared_notes')).rows).toHaveLength(2);
  const c=await f.db.pool.connect();
  try { await c.query('BEGIN'); await c.query('SELECT id FROM notes WHERE id=$1 FOR UPDATE NOWAIT',[s.note]); }
  finally { await c.query('ROLLBACK'); c.release(); }
});
it('la API informa antes de enviar a papelera', async () => {
  const result=await request(f.app).get('/api/notes/trash-policy').set(s.headers.Owner);
  expect(result.status).toBe(200);
  expect(result.body).toEqual({message:'Enviar a la papelera revoca los permisos. Al restaurar tendrás que compartir de nuevo.',restoreIsPrivate:true});
});
~~~

- [ ] **Step 2: Ejecutar rojo.**

~~~bash
(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/sharingRaces.test.ts)
~~~

Esperado: fallan lote y política por 404, falla el rechazo de `removeNoteFromGroup` con 404 en lugar de comprobar primero la nota y el borrado conserva un estado anterior a la restauración concurrente y fallan los bloqueos que todavía no existen. Solo el caso `expire` carga el módulo nuevo al invocarlo y falla por su ausencia; no impide ejecutar los demás. La prueba contiene 23 casos, sin mocks SQL. Una caída de conexión no acredita este rojo.

- [ ] **Step 3: Implementación mínima.** Crear `noteLifecycle.ts` completo:

~~~ts
import { withTransaction } from './db';
import { NotFoundError } from '../errors/AppError';
export const trashNotice = 'Enviar a la papelera revoca los permisos. Al restaurar tendrás que compartir de nuevo.';
export async function mutateOwnedNotes(userId: string, ids: string[] | undefined, action: 'delete'|'restore'|'empty') {
  return withTransaction(async client => {
    const selected = await client.query(`SELECT id,is_deleted FROM notes WHERE user_id=$1
      ${ids ? 'AND id=ANY($2::uuid[])' : 'AND is_deleted IS TRUE'} ORDER BY id FOR UPDATE`, ids ? [userId,ids] : [userId]);
    if (ids && selected.rows.length!==ids.length) throw new NotFoundError('Nota no encontrada');
    if (action==='restore' && selected.rows.some(n=>n.is_deleted!==true)) throw new NotFoundError('Nota no encontrada en papelera');
    const all = selected.rows.map(n=>n.id);
    if (!all.length) return { notes: [], permanent: false };
    await client.query('DELETE FROM shared_notes WHERE note_id=ANY($1::uuid[])',[all]);
    if (action==='restore') {
      const restored=await client.query('UPDATE notes SET is_deleted=false,deleted_at=NULL WHERE id=ANY($1::uuid[]) RETURNING *',[all]);
      return { notes:restored.rows,permanent:false };
    }
    const permanent=selected.rows.filter(n=>n.is_deleted===true).map(n=>n.id);
    const active=selected.rows.filter(n=>n.is_deleted===false).map(n=>n.id);
    if (permanent.length) await client.query('DELETE FROM notes WHERE id=ANY($1::uuid[])',[permanent]);
    if (active.length) await client.query('UPDATE notes SET is_deleted=true,deleted_at=NOW() WHERE id=ANY($1::uuid[])',[active]);
    return {notes:[],permanent:all.length===permanent.length};
  });
}
export async function expireTrash(): Promise<void> {
  await withTransaction(async client => {
    const result=await client.query("SELECT id FROM notes WHERE is_deleted IS TRUE AND deleted_at<NOW()-INTERVAL '30 days' ORDER BY id FOR UPDATE");
    const ids=result.rows.map(n=>n.id);
    if (!ids.length) return;
    await client.query('DELETE FROM shared_notes WHERE note_id=ANY($1::uuid[])',[ids]);
    await client.query("DELETE FROM notes WHERE id=ANY($1::uuid[]) AND is_deleted IS TRUE AND deleted_at<NOW()-INTERVAL '30 days'",[ids]);
  });
}
~~~

En `NoteCrudController.ts` importar `{ mutateOwnedNotes, trashNotice }` desde `../../utils/noteLifecycle`. Sustituir estos cuatro métodos; conservar los demás, incluida la creación que devuelve el objeto completo:

~~~ts
async deleteNote(req: Request,res: Response,next: NextFunction): Promise<void> {
  try {
    const result=await mutateOwnedNotes(req.user!.id,[req.params.id],'delete');
    res.json({message:result.permanent?'Nota eliminada permanentemente':'Nota movida a la papelera',privacyNotice:trashNotice});
  } catch(error) { next(error); }
}
async deleteMultipleNotes(req: Request,res: Response,next: NextFunction): Promise<void> {
  try {
    await mutateOwnedNotes(req.user!.id,req.body.noteIds,'delete');
    res.json({success:true,message:'Notas eliminadas exitosamente',privacyNotice:trashNotice});
  } catch(error) { next(error); }
}
async restoreNote(req: Request,res: Response,next: NextFunction): Promise<void> {
  try {
    const result=await mutateOwnedNotes(req.user!.id,[req.params.id],'restore');
    res.json({message:'Nota restaurada exitosamente',note:result.notes[0],privacyNotice:trashNotice});
  } catch(error) { next(error); }
}
async emptyTrash(req: Request,res: Response,next: NextFunction): Promise<void> {
  try {
    await mutateOwnedNotes(req.user!.id,undefined,'empty');
    res.json({message:'Papelera vaciada exitosamente'});
  } catch(error) { next(error); }
}
~~~

En `NoteGroupController.ts`, sustituir `removeNoteFromGroup`:

~~~ts
async removeNoteFromGroup(req: Request,res: Response,next: NextFunction): Promise<void> {
  try {
    await withTransaction(async client => {
      await assertOwnedNotes(client,req.user!.id,[req.params.noteId]);
      const group=await client.query('SELECT id FROM note_groups WHERE id=$1 AND user_id=$2 FOR UPDATE',[req.params.groupId,req.user!.id]);
      if (!group.rows.length) throw new NotFoundError('Grupo no encontrado');
      await client.query('DELETE FROM note_group_items WHERE group_id=$1 AND note_id=$2',[req.params.groupId,req.params.noteId]);
    });
    res.json({message:'Nota eliminada del grupo exitosamente'});
  } catch(error) { next(error); }
}
~~~

`createGroup` y `addNoteToGroup` ya comprueban con `assertOwnedNotes` dentro de su transacción y bloquean notas por id antes del grupo. Conservar ese orden y sus rechazos B1. La carrera PG verifica que no se adelanta esa consulta fuera de la transacción.

Sustituir `cleanupTasks.ts` completo; el único log nuevo/reubicado es una categoría literal admitida por B2:

~~~ts
import schedule from 'node-schedule';
import logger from '../config/logger';
import { expireTrash } from './noteLifecycle';
export const setupTrashCleanup = () => {
  schedule.scheduleJob('0 3 * * *',async () => {
    try { await expireTrash(); }
    catch { logger.error('Error durante la limpieza de la papelera:'); }
  });
};
~~~

Añadir en `operations.schema.ts`:

~~~ts
export const bulkDeleteBody = z.object({noteIds:noteIds.refine(ids=>ids.length>0,'Faltan notas')}).strict();
~~~

En `noteRoutes.ts`, importar `trashNotice` desde `../utils/noteLifecycle` y añadir después de `router.use(authenticateToken)`:

~~~ts
router.get('/trash-policy',checkQuery(op.emptyBody),(_req,res)=>{res.json({message:trashNotice,restoreIsPrivate:true});});
router.post('/bulk-delete',checkBody(op.bulkDeleteBody),asyncHandler(noteController.deleteMultipleNotes.bind(noteController)));
~~~

Actualizar exclusivamente el arnés de los cuatro casos históricos de `notes.controller.test.ts` afectados, sin cambiar sus títulos ni aserciones. Añadir `connect: jest.fn()` al doble de `pool`. En el `beforeEach` del describe principal, después de `jest.clearAllMocks()`, añadir:

~~~ts
(mockPool.query as jest.Mock).mockReset();
(mockPool.connect as jest.Mock).mockResolvedValue({
  query: async (sql:string,args?:unknown[]) => {
    if (['BEGIN','COMMIT','ROLLBACK'].includes(sql) || sql.startsWith('DELETE FROM shared_notes')) return {rows:[],rowCount:0};
    return mockPool.query(sql,args);
  },
  release:jest.fn(),
});
~~~

Las colas de los tres casos `deleteNote` ya representan selección y mutación. En el caso `should restore a deleted note successfully`, sustituir únicamente la preparación `mockResolvedValueOnce` por:

~~~ts
(mockPool.query as jest.Mock)
  .mockResolvedValueOnce({rows:[{...restoredNote,is_deleted:true,deleted_at:'2026-12-01'}],rowCount:1})
  .mockResolvedValueOnce({rows:[restoredNote],rowCount:1});
~~~

- [ ] **Step 4: Verde, formato y tipos.**

~~~bash
backend/node_modules/.bin/prettier --write backend/src/utils/noteLifecycle.ts backend/src/utils/cleanupTasks.ts backend/src/controllers/note/NoteCrudController.ts backend/src/controllers/note/NoteGroupController.ts backend/src/routes/noteRoutes.ts backend/src/validation/schemas/operations.schema.ts backend/src/__tests__/notes.controller.test.ts backend/src/__tests__/pg/sharingRaces.test.ts
(cd backend && npm run typecheck)
(cd backend && npm test -- --runInBand notes.controller ownedNotes logSinks)
(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/sharingRaces.test.ts)
~~~

Esperado: código 0, las tres suites unitarias existentes conservan todos sus casos, 23/23 PG verdes. Delta: `test:pg` +1/+23, acumulado 9/125; backend `test:ci` 51/502 y frontend 26/138 sin variación. El fallo provocado revierte las concesiones y permite un `FOR UPDATE NOWAIT` posterior. Tanto edición antes de revocar o enviar a papelera como revocación o papelera antes de autorizar quedan comprobadas con PostgreSQL real.

- [ ] **Step 5: Commit.**

~~~bash
git add backend/src/utils/noteLifecycle.ts backend/src/utils/cleanupTasks.ts backend/src/controllers/note/NoteCrudController.ts backend/src/controllers/note/NoteGroupController.ts backend/src/routes/noteRoutes.ts backend/src/validation/schemas/operations.schema.ts backend/src/__tests__/notes.controller.test.ts backend/src/__tests__/pg/sharingRaces.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(papelera): revoca permisos y serializa borrados y restauraciones"
~~~

Esperado: commit de la unidad con resultados registrados.

### Task 6.4: Lista y edición de permisos desde Compartir

**Files:** crear `frontend/src/components/Notes/NotePermissions.tsx`, `frontend/src/components/__tests__/notePermissions.test.tsx` y `frontend/src/services/__tests__/permissionTransport.test.ts`; modificar `frontend/src/components/Notes/ShareNote.tsx`, `frontend/src/services/api.ts` y `frontend/src/components/__tests__/recipientUi.test.tsx`.

**Interfaces:** Consumes: selección B5 y recurso 6.2. Produces: lista con nombre e id, booleanos efectivos, cambio de permiso y revocación confirmada, errores recuperables y descarte de respuestas de otra nota. Los servicios históricos conservan su contrato por id para no romper B5.

- [ ] **Step 1: Rojo.** Crear `permissionTransport.test.ts`:

~~~ts
import { beforeEach,expect,it } from '@jest/globals';
import { AxiosAdapter } from 'axios';
import api,{noteService} from '../api';
const sent:{method:unknown;url:unknown;body:unknown;signal:unknown}[]=[];
const adapter:AxiosAdapter=async config=>{
  sent.push({method:config.method,url:config.url,body:config.data?JSON.parse(config.data):undefined,signal:config.signal});
  return {data:{permissions:[]},status:200,statusText:'OK',headers:{},config};
};
beforeEach(()=>{sent.length=0;api.defaults.adapter=adapter;api.defaults.baseURL='http://api.test/api';});
it('lista, modifica, revoca y abandona mediante ids',async()=>{
  const c=new AbortController();
  await noteService.listNotePermissions('n',c.signal);
  await noteService.setNotePermission('n','u',{canEdit:false,includeImages:false});
  await noteService.revokeNotePermission('n','u');
  await noteService.leaveSharedNote('n');
  expect(sent.map(({method,url,body})=>({method,url,body}))).toEqual([
    {method:'get',url:'notes/n/permissions',body:undefined},
    {method:'patch',url:'notes/n/permissions/u',body:{canEdit:false,includeImages:false}},
    {method:'delete',url:'notes/n/permissions/u',body:undefined},
    {method:'delete',url:'notes/shared-notes/n/permission',body:undefined},
  ]);
  expect(sent[0].signal).toBe(c.signal);
});
it('una lista cancelada no se convierte en éxito vacío',async()=>{
  const c=new AbortController();c.abort();
  await expect(noteService.listNotePermissions('n',c.signal)).rejects.toMatchObject({code:'ERR_CANCELED'});
  expect(sent).toHaveLength(0);
});
~~~

Crear `notePermissions.test.tsx`:

~~~tsx
import React from 'react';
import {act,render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import {beforeEach,afterEach,expect,it,jest} from '@jest/globals';
import NotePermissions from '../Notes/NotePermissions';
import {NotePermission} from '../../services/api';
const row:NotePermission={recipientUserId:'u',username:'Reader',canEdit:false,includeImages:false};
const mockList=jest.fn(async(_id:string,_signal?:AbortSignal):Promise<{permissions:NotePermission[]}>=>({permissions:[]}));
const mockSet=jest.fn(async(_n:string,_u:string,_p:unknown)=>({}));
const mockRevoke=jest.fn(async(_n:string,_u:string)=>{});
jest.mock('../../services/api',()=>({noteService:{
  listNotePermissions:(n:string,s?:AbortSignal)=>mockList(n,s),
  setNotePermission:(n:string,u:string,p:unknown)=>mockSet(n,u,p),
  revokeNotePermission:(n:string,u:string)=>mockRevoke(n,u),
}}));
beforeEach(()=>{
  mockList.mockReset().mockResolvedValue({permissions:[row]});
  mockSet.mockReset().mockResolvedValue({});mockRevoke.mockReset().mockResolvedValue(undefined);
  jest.spyOn(window,'confirm').mockReturnValue(true);
});
afterEach(()=>{cleanup();jest.restoreAllMocks();});
async function show(){render(<NotePermissions noteId="n" revision={0}/>);await screen.findByText('Reader');}
it('muestra la lista y los dos permisos efectivos',async()=>{
  await show();
  expect((screen.getByLabelText('Permitir edición a Reader') as HTMLInputElement).checked).toBe(false);
  expect((screen.getByLabelText('Compartir imágenes con Reader') as HTMLInputElement).checked).toBe(false);
  expect(screen.queryByText(/example.test/)).toBeNull();
});
it('cambia cada permiso por id y vuelve a leerlo',async()=>{
  await show();
  await act(async()=>{fireEvent.click(screen.getByLabelText('Permitir edición a Reader'));});
  expect(mockSet).toHaveBeenLastCalledWith('n','u',{canEdit:true});
  await screen.findByText('Reader');
  await act(async()=>{fireEvent.click(screen.getByLabelText('Compartir imágenes con Reader'));});
  expect(mockSet).toHaveBeenLastCalledWith('n','u',{includeImages:true});
  expect(mockList.mock.calls.length).toBeGreaterThanOrEqual(3);
});
it('cancelar revocación no muta',async()=>{
  await show();jest.mocked(window.confirm).mockReturnValue(false);
  fireEvent.click(screen.getByRole('button',{name:'Revocar acceso de Reader'}));
  expect(mockRevoke).not.toHaveBeenCalled();expect(screen.getByText('Reader')).toBeTruthy();
});
it('confirmar revocación elimina el destinatario tras éxito',async()=>{
  await show();mockList.mockResolvedValue({permissions:[]});
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Revocar acceso de Reader'}));});
  expect(mockRevoke).toHaveBeenCalledWith('n','u');
  await screen.findByText('Sin destinatarios');
});
it('un error conserva la lista y permite reintentar',async()=>{
  await show();mockSet.mockRejectedValueOnce(new Error('señuelo privado'));
  await act(async()=>{fireEvent.click(screen.getByLabelText('Permitir edición a Reader'));});
  expect(screen.getByRole('alert').textContent).toBe('No se pudieron cambiar los permisos.');
  expect(screen.getByText('Reader')).toBeTruthy();
  expect((screen.getByLabelText('Permitir edición a Reader') as HTMLInputElement).disabled).toBe(false);
});
it('cambiar de nota aborta y descarta la respuesta anterior; desmontar también aborta',async()=>{
  let finish!:(r:{permissions:NotePermission[]})=>void;
  mockList.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const view=render(<NotePermissions noteId="n" revision={0}/>);
  view.rerender(<NotePermissions noteId="otra" revision={0}/>);
  await waitFor(()=>expect(mockList).toHaveBeenCalledTimes(2));
  expect(mockList.mock.calls[0][1]?.aborted).toBe(true);
  await act(async()=>{finish({permissions:[{...row,username:'Antigua'}]});});
  expect(screen.queryByText('Antigua')).toBeNull();
  view.unmount();expect(mockList.mock.calls[1][1]?.aborted).toBe(true);
});
~~~

- [ ] **Step 2: Ejecutar rojo.**

~~~bash
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/components/__tests__/notePermissions.test.tsx src/services/__tests__/permissionTransport.test.ts)
~~~

Esperado: dos suites rojas porque no existen el componente y los cuatro servicios. Ocho casos declarados. Ningún fallo debe deberse al hoisting de Jest o a implementaciones borradas por resetMocks.

- [ ] **Step 3: Implementación mínima.** En `api.ts` exportar junto a `Recipient`:

~~~ts
export interface NotePermission {
  recipientUserId:string;
  username:string;
  canEdit:boolean;
  includeImages:boolean;
}
~~~

Añadir estas propiedades a `noteService`, sin cambiar `shareNote` ni `updateSharedNotePermissions`:

~~~ts
listNotePermissions:async(noteId:string,signal?:AbortSignal):Promise<{permissions:NotePermission[]}>=>
  (await api.get(`notes/${noteId}/permissions`,{signal})).data,
setNotePermission:async(noteId:string,recipientUserId:string,options:ShareNoteOptions)=>
  (await api.patch(`notes/${noteId}/permissions/${recipientUserId}`,options)).data,
revokeNotePermission:async(noteId:string,recipientUserId:string):Promise<void>=>{
  await api.delete(`notes/${noteId}/permissions/${recipientUserId}`);
},
leaveSharedNote:async(noteId:string):Promise<void>=>{
  await api.delete(`notes/shared-notes/${noteId}/permission`);
},
~~~

Crear `NotePermissions.tsx` completo:

~~~tsx
import React,{useEffect,useRef,useState} from 'react';
import {noteService,NotePermission} from '../../services/api';
export default function NotePermissions({noteId,revision}:{noteId:string;revision:number}) {
  const [data,setData]=useState<{noteId:string;rows:NotePermission[]}|null>(null);
  const [reload,setReload]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const epoch=useRef(0);
  useEffect(()=>{
    const version=++epoch.current,c=new AbortController();
    setData(null);setBusy(true);setError('');
    void noteService.listNotePermissions(noteId,c.signal).then(result=>{
      if(version===epoch.current&&!c.signal.aborted)setData({noteId,rows:result.permissions});
    }).catch(()=>{
      if(version===epoch.current&&!c.signal.aborted)setError('No se pudieron cargar los permisos.');
    }).finally(()=>{if(version===epoch.current&&!c.signal.aborted)setBusy(false);});
    return ()=>{epoch.current += 1;c.abort();};
  },[noteId,revision,reload]);
  const mutate=async(work:()=>Promise<unknown>)=>{
    if(busy)return;
    const version=epoch.current;setBusy(true);setError('');
    try {await work();if(version===epoch.current)setReload(n=>n+1);}
    catch {if(version===epoch.current)setError('No se pudieron cambiar los permisos.');}
    finally {if(version===epoch.current)setBusy(false);}
  };
  const rows=data?.noteId===noteId?data.rows:[];
  return <section aria-label="Permisos de la nota">
    <h3>Personas con acceso</h3>
    {error&&<p role="alert">{error}</p>}
    {busy&&<p role="status">Cargando permisos</p>}
    {!busy&&data?.noteId===noteId&&!rows.length&&<p>Sin destinatarios</p>}
    {error&&!data&&<button type="button" onClick={()=>setReload(n=>n+1)}>Reintentar</button>}
    {rows.map(p=><div key={p.recipientUserId}>
      <span>{p.username}</span>
      <label><input type="checkbox" aria-label={'Permitir edición a '+p.username} checked={p.canEdit} disabled={busy}
        onChange={e=>{const canEdit=e.target.checked;void mutate(()=>noteService.setNotePermission(noteId,p.recipientUserId,{canEdit}));}}/>Permitir edición</label>
      <label><input type="checkbox" aria-label={'Compartir imágenes con '+p.username} checked={p.includeImages} disabled={busy}
        onChange={e=>{const includeImages=e.target.checked;void mutate(()=>noteService.setNotePermission(noteId,p.recipientUserId,{includeImages}));}}/>Compartir imágenes</label>
      <button type="button" disabled={busy} aria-label={'Revocar acceso de '+p.username} onClick={()=>{
        if(window.confirm('¿Revocar el acceso a esta nota?'))void mutate(()=>noteService.revokeNotePermission(noteId,p.recipientUserId));
      }}>Revocar</button>
    </div>)}
  </section>;
}
~~~

En `ShareNote.tsx`, importar `NotePermissions` desde `./NotePermissions`; añadir `const [permissionRevision,setPermissionRevision]=useState(0);` junto a los estados. Después del `await noteService.shareNote(...)` exitoso insertar `setPermissionRevision(n=>n+1);`. Antes del cierre del `div.share-note-container` insertar:

~~~tsx
<NotePermissions key={noteId} noteId={noteId} revision={permissionRevision}/>
~~~

Conservar selección y confirmación visibles de B5, sus controles y mensajes. En `recipientUi.test.tsx` añadir junto a `mockShare`:

~~~ts
const mockPermissions=jest.fn(async(_id:string,_signal?:AbortSignal)=>({permissions:[]}));
~~~

Añadir a `noteService` de su fábrica `jest.mock`:

~~~ts
listNotePermissions:(n:string,s?:AbortSignal)=>mockPermissions(n,s),
~~~

Añadir al `beforeEach`:

~~~ts
mockPermissions.mockReset().mockResolvedValue({permissions:[]});
~~~

En el caso histórico `compartir exige seleccionar y envía el id con opciones`, después del bloque `act` que pulsa Compartir, añadir `expect(mockPermissions).toHaveBeenCalledTimes(2);`: una lectura inicial y otra tras conceder. Esto mantiene todos los casos B5. El nuevo componente no obtiene permisos de un caché de nombres y no conserva una lista de otra nota.

- [ ] **Step 4: Verde, formato y tipos.**

~~~bash
frontend/node_modules/.bin/prettier --write frontend/src/components/Notes/NotePermissions.tsx frontend/src/components/Notes/ShareNote.tsx frontend/src/services/api.ts frontend/src/components/__tests__/notePermissions.test.tsx frontend/src/components/__tests__/recipientUi.test.tsx frontend/src/services/__tests__/permissionTransport.test.ts
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/components/__tests__/notePermissions.test.tsx src/components/__tests__/recipientUi.test.tsx src/services/__tests__/permissionTransport.test.ts src/services/__tests__/recipientTransport.test.ts)
(cd backend && npm run typecheck)
(cd frontend
node -e 'const fs=require("fs"),c=require("./tsconfig.json");c.compilerOptions.moduleResolution="node";delete c.compilerOptions.allowImportingTsExtensions;fs.writeFileSync("tsconfig.interim.json",JSON.stringify(c,null,2))'
node_modules/.bin/tsc --noEmit --pretty false -p tsconfig.interim.json
B_TYPES_RC=$?
rm -f tsconfig.interim.json
exit "$B_TYPES_RC"
)
~~~

Esperado: formato, pruebas y tipos backend código 0; cuatro suites, 17 casos (6 nuevos DOM, 2 nuevos de transporte, 5 de recipientUi y 4 de recipientTransport). Frontend provisional: deuda preexistente con código 2 y cero diagnósticos nuevos normalizados; si A ya corrigió herramientas, sustituir el bloque provisional por `(cd frontend && npm run typecheck)` y exigir 0, conforme a aceptación común. Delta frontend +2/+8, acumulado 28/146. Backend conserva 51/502 y PG 9/125.

- [ ] **Step 5: Commit.**

~~~bash
git add frontend/src/components/Notes/NotePermissions.tsx frontend/src/components/Notes/ShareNote.tsx frontend/src/services/api.ts frontend/src/components/__tests__/notePermissions.test.tsx frontend/src/components/__tests__/recipientUi.test.tsx frontend/src/services/__tests__/permissionTransport.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(permisos): lista y modifica destinatarios desde compartir"
~~~

Esperado: commit de la unidad con resultados registrados.

### Task 6.5: Salida del destinatario y controles de imágenes solo del propietario

**Files:** crear `frontend/src/components/__tests__/sharedPermissions.test.tsx`; modificar `frontend/src/components/Notes/SharedNoteCard.tsx`, `frontend/src/components/Notes/SharedNotesGrid.tsx`, `frontend/src/components/Notes/NotesContent.tsx`, `frontend/src/components/Notes/NoteImage.tsx`, `frontend/src/components/Notes/NoteActionsMenu.tsx`, `frontend/src/components/Notes/NoteActionsMenuBase.tsx`, `frontend/src/hooks/useSharedNotes.ts`, `frontend/src/pages/Notes.tsx`, `frontend/src/types/index.ts` y `frontend/src/services/api.ts`.

**Interfaces:** Consumes: `leaveSharedNote` de 6.4, `can_edit` e `include_images` efectivos de B1. Produces: abandonar concesión propia con confirmación; editor limitado a título/contenido; visualización de imágenes sin controles de modificación; respuesta tardía que no resucita una concesión abandonada. La API sigue rechazando imágenes aun si se construye una petición a mano.

- [ ] **Step 1: Rojo.** Crear `sharedPermissions.test.tsx`:

~~~tsx
import React from 'react';
import {act,render,screen,fireEvent,cleanup,waitFor} from '@testing-library/react';
import {beforeEach,afterEach,expect,it,jest} from '@jest/globals';
import SharedNoteCard from '../Notes/SharedNoteCard';
import NoteImage from '../Notes/NoteImage';
import {useSharedNotes} from '../../hooks/useSharedNotes';
import {SharedNote} from '../../types';
const note:SharedNote={id:'n',title:'Título',content:'Texto',color:'#ffffff',images:['/uploads/note-images/a.png'],can_edit:true,include_images:true,shared_by:'Owner',created_at:'2026-12-01'};
const mockGet=jest.fn(async():Promise<{sharedNotes:SharedNote[]}>=>({sharedNotes:[]}));
const mockLeave=jest.fn(async(_id:string)=>{});
const mockUpdate=jest.fn(async(_id:string,_body:unknown)=>({success:true}));
jest.mock('../../services/api',()=>({noteService:{
  getSharedNotes:()=>mockGet(),leaveSharedNote:(id:string)=>mockLeave(id),
  updateSharedNote:(id:string,body:unknown)=>mockUpdate(id,body),
}}));
const mockImage=jest.fn(()=>({loaded:true,error:false}));
jest.mock('../../hooks/useImageLoader',()=>({useImageLoader:()=>mockImage()}));
const props={focusedNoteId:null,handleFocus:()=>{},handleFocusIndicatorClick:()=>{},autoResizeTextarea:()=>{}};
beforeEach(()=>{
  mockGet.mockReset().mockResolvedValue({sharedNotes:[note]});
  mockImage.mockReset().mockReturnValue({loaded:true,error:false});
  mockLeave.mockReset().mockResolvedValue(undefined);mockUpdate.mockReset().mockResolvedValue({success:true});
  jest.spyOn(window,'confirm').mockReturnValue(true);
});
afterEach(()=>{cleanup();jest.restoreAllMocks();});
function Harness(){
  const shared=useSharedNotes();
  return <><span data-testid="has">{String(shared.hasSharedNotes)}</span>
    <button onClick={()=>void shared.loadSharedNotes()}>Recargar</button>
    {shared.sharedNotes.map(n=><SharedNoteCard key={n.id} {...props} note={n} handleLeaveSharedNote={shared.handleLeaveSharedNote}/>)}
  </>;
}
it('el editor ve imágenes pero solo guarda título y contenido',async()=>{
  const view=render(<SharedNoteCard {...props} note={note}/>);
  expect(screen.getByAltText('Imagen 1')).toBeTruthy();
  expect(screen.queryByTitle('Eliminar imagen')).toBeNull();
  expect(screen.queryByTitle('Insertar imagen')).toBeNull();
  expect(view.container.querySelector('input[type="file"]')).toBeNull();
  fireEvent.change(screen.getByDisplayValue('Título'),{target:{value:'Nuevo'}});
  await act(async()=>{fireEvent.blur(screen.getByDisplayValue('Nuevo'));});
  expect(mockUpdate).toHaveBeenCalledWith('n',{title:'Nuevo',content:'Texto'});
});
it('el lector sin imágenes no tiene edición ni descriptores renderizados',()=>{
  render(<SharedNoteCard {...props} note={{...note,can_edit:false,include_images:false}}/>);
  expect((screen.getByDisplayValue('Título') as HTMLInputElement).readOnly).toBe(true);
  expect(screen.queryByAltText('Imagen 1')).toBeNull();
});
it('un cambio de permisos con el mismo id actualiza la tarjeta',()=>{
  const view=render(<SharedNoteCard {...props} note={note}/>);
  view.rerender(<SharedNoteCard {...props} note={{...note,can_edit:false,include_images:false}}/>);
  expect((screen.getByDisplayValue('Título') as HTMLInputElement).readOnly).toBe(true);
  expect(screen.queryByAltText('Imagen 1')).toBeNull();
});
it('NoteImage conserva el borrado explícito para su propietario',()=>{
  const remove=jest.fn();render(<NoteImage imageUrl="/a.png" index={0} onDelete={remove}/>);
  fireEvent.click(screen.getByTitle('Eliminar imagen'));expect(remove).toHaveBeenCalledTimes(1);
});
it('abandonar retira la tarjeta y el indicador después del éxito',async()=>{
  render(<Harness/>);await screen.findByDisplayValue('Título');
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Dejar de recibir esta nota'}));});
  expect(mockLeave).toHaveBeenCalledWith('n');
  expect(screen.queryByDisplayValue('Título')).toBeNull();expect(screen.getByTestId('has').textContent).toBe('false');
});
it('cancelar salida no llama al servicio',async()=>{
  render(<Harness/>);await screen.findByDisplayValue('Título');
  jest.mocked(window.confirm).mockReturnValue(false);
  fireEvent.click(screen.getByRole('button',{name:'Dejar de recibir esta nota'}));
  expect(mockLeave).not.toHaveBeenCalled();expect(screen.getByDisplayValue('Título')).toBeTruthy();
});
it('un fallo de salida conserva la nota y vuelve a habilitar el botón',async()=>{
  render(<Harness/>);await screen.findByDisplayValue('Título');
  mockLeave.mockRejectedValueOnce(new Error('señuelo privado'));
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Dejar de recibir esta nota'}));});
  expect(screen.getByDisplayValue('Título')).toBeTruthy();
  expect((screen.getByRole('button',{name:'Dejar de recibir esta nota'}) as HTMLButtonElement).disabled).toBe(false);
});
it('una recarga anterior a la salida no vuelve a insertar la nota',async()=>{
  render(<Harness/>);await screen.findByDisplayValue('Título');
  let finish!:(r:{sharedNotes:SharedNote[]})=>void;
  mockGet.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  fireEvent.click(screen.getByText('Recargar'));
  await waitFor(()=>expect(mockGet).toHaveBeenCalledTimes(2));
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Dejar de recibir esta nota'}));});
  await act(async()=>{finish({sharedNotes:[note]});});
  expect(screen.queryByDisplayValue('Título')).toBeNull();
});
~~~

- [ ] **Step 2: Ejecutar rojo.**

~~~bash
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/components/__tests__/sharedPermissions.test.tsx)
~~~

Esperado: 1 suite/8 casos, con controles de imágenes presentes, tarjeta que ignora cambios de flags y salida inexistente. El caso del propietario debe continuar pasando.

- [ ] **Step 3: Implementación mínima.** En `types/index.ts`, sustituir el interfaz `SharedNote` completo por el DTO publicado por B1, sin heredar campos privados de `Note` ni fechas inexistentes en la respuesta:

~~~ts
export interface SharedNote {
  id:string;
  title:string;
  content:string|null;
  color:string|null;
  images:string[];
  shared_by:string;
  can_edit:boolean;
  include_images:boolean;
  created_at:string;
}
~~~

En `NotesContentProps`, sustituir el miembro de exportación por `handleExportSharedNote: (format:string,noteData:string|SharedNote)=>void;` para conservar el contrato real del hook y de la tarjeta.

En `NoteImageProps`, sustituir el miembro `onDelete` por `onDelete?: () => void;`. Sustituir su botón completo por:

~~~tsx
{onDelete&&<button title="Eliminar imagen" className="delete-image-button" onClick={e=>{e.stopPropagation();onDelete();}}>
  <i className="fas fa-times"></i>
</button>}
~~~

En `NoteActionsMenuProps` y `NoteActionsMenuBaseProps`, cambiar el miembro a `onImageUpload?: () => void;`. Sustituir el `div.menu-item-container` que contiene el botón `Insertar imagen` por:

~~~tsx
{onImageUpload&&<div className="menu-item-container">
  <button className="list-button" onClick={onImageUpload} title="Insertar imagen"><i className="fas fa-image"></i></button>
</div>}
~~~

En `useSharedNotes.ts`, añadir `useRef` al import de React. Eliminar enteras las funciones `handleDeleteSharedImage` y `handleAddSharedImage` y sus miembros de retorno. Eliminar el estado independiente `hasSharedNotes` y su setter; después de declarar el estado `sharedNotes`, insertar `const hasSharedNotes=sharedNotes.length>0;`. Añadir `const requestVersion=useRef(0);` junto a los estados. Sustituir `loadSharedNotes` y `checkSharedNotes` por:

~~~ts
const loadSharedNotes=useCallback(async()=>{
  const version=++requestVersion.current;setIsLoading(true);
  try {
    const data=await noteService.getSharedNotes();
    if(version!==requestVersion.current)return;
    const rows=data.sharedNotes.map((note:SharedNote)=>({...note,shared_note_id:note.id,id:note.id}));
    setSharedNotes(rows);
  } catch {if(version===requestVersion.current)console.error('Error al cargar notas compartidas:');}
  finally {if(version===requestVersion.current)setIsLoading(false);}
},[]);
const checkSharedNotes=loadSharedNotes;
const handleLeaveSharedNote=async(noteId:string):Promise<boolean>=>{
  try {
    await noteService.leaveSharedNote(noteId);
    ++requestVersion.current;setIsLoading(false);
    setSharedNotes(rows=>rows.filter(n=>n.id!==noteId));
    return true;
  } catch {return false;}
};
~~~

Sustituir el efecto final que invoca `checkSharedNotes` por:

~~~ts
useEffect(()=>{
  void checkSharedNotes();
  return ()=>{requestVersion.current += 1;};
},[checkSharedNotes]);
~~~

Añadir `handleLeaveSharedNote` al retorno. Conservar exportación TXT/PDF, pestañas y `handleTabChange`. En `api.ts` eliminar por completo la propiedad `updateSharedNoteImages`; la subida del propietario permanece.

En `SharedNoteCard.tsx` eliminar los dos props de imágenes, su destructuración, las funciones `handleImageUpload` y `handleDeleteImage`, el input `shared-image-input-*` y el prop `onImageUpload` del menú. Añadir al interfaz y destructuración, respectivamente:

~~~ts
handleLeaveSharedNote?: (noteId:string)=>Promise<boolean>;
~~~

~~~ts
handleLeaveSharedNote,
~~~

Cambiar la condición de la sección de imágenes y su hijo `NoteImage` por estas expresiones, conservando el contenedor existente:

~~~tsx
{note.include_images===true&&note.images&&note.images.length>0&&(
  <div className="note-images">{note.images.map((imageUrl:string,index:number)=>(
    <NoteImage key={index} imageUrl={imageUrl} index={index}/>
  ))}</div>
)}
~~~

Añadir antes del indicador de guardado:

~~~tsx
{handleLeaveSharedNote&&<button type="button" disabled={isSaving} onClick={async e=>{
  e.stopPropagation();
  if(!window.confirm('¿Dejar de recibir esta nota?'))return;
  setIsSaving(true);
  try {
    if(!await handleLeaveSharedNote(note.id))toast.error('No se pudo abandonar la nota.');
  } catch {toast.error('No se pudo abandonar la nota.');}
  finally {setIsSaving(false);}
}}>Dejar de recibir esta nota</button>}
~~~

Sustituir el `export default memo(...)` completo por `export default memo(SharedNoteCard);`: la comparación anterior omitía los permisos. Conservar las funciones de edición de texto y exportación y sus llamadas a la API.

En `SharedNotesGrid.tsx` y `NotesContent.tsx` eliminar los miembros, destructuración y props JSX `handleDeleteSharedImage` y `handleAddSharedImage`. En ambos interfaces añadir `handleLeaveSharedNote: (noteId:string)=>Promise<boolean>;`, añadirlo a la destructuración e introducir `handleLeaveSharedNote={handleLeaveSharedNote}` en su hijo `SharedNoteCard` o `SharedNotesGrid`, respectivamente. En `Notes.tsx`, sustituir ambos nombres del resultado de `useSharedNotes()` por `handleLeaveSharedNote` y ambos props de `NotesContent` por el mismo prop nuevo. Esas son las únicas apariciones de los callbacks retirados; la búsqueda siguiente lo comprueba. `NotesContext` se ocupa de notas propias, no debe recibir una operación de adjuntos compartidos.

- [ ] **Step 4: Verde, formato y tipos.**

~~~bash
if rg 'handleDeleteSharedImage|handleAddSharedImage|updateSharedNoteImages|shared-image-input-' frontend/src; then exit 1; fi
frontend/node_modules/.bin/prettier --write frontend/src/components/Notes/SharedNoteCard.tsx frontend/src/components/Notes/SharedNotesGrid.tsx frontend/src/components/Notes/NotesContent.tsx frontend/src/components/Notes/NoteImage.tsx frontend/src/components/Notes/NoteActionsMenu.tsx frontend/src/components/Notes/NoteActionsMenuBase.tsx frontend/src/hooks/useSharedNotes.ts frontend/src/pages/Notes.tsx frontend/src/types/index.ts frontend/src/services/api.ts frontend/src/components/__tests__/sharedPermissions.test.tsx
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/components/__tests__/sharedPermissions.test.tsx)
(cd backend && npm test -- --runInBand logSinks)
(cd backend && npm run typecheck)
(cd frontend
node -e 'const fs=require("fs"),c=require("./tsconfig.json");c.compilerOptions.moduleResolution="node";delete c.compilerOptions.allowImportingTsExtensions;fs.writeFileSync("tsconfig.interim.json",JSON.stringify(c,null,2))'
node_modules/.bin/tsc --noEmit --pretty false -p tsconfig.interim.json
B_TYPES_RC=$?
rm -f tsconfig.interim.json
exit "$B_TYPES_RC"
)
~~~

Esperado: búsqueda sin coincidencias, formato y pruebas código 0, 8/8 nuevos casos DOM y 2/2 sumideros B2. Tipos backend 0; frontend con el criterio de deuda y sustitución por el typecheck real de A indicado en 6.4. Delta frontend +1/+8, acumulado 29/154. Backend conserva 51/502 y PG 9/125.

- [ ] **Step 5: Commit.**

~~~bash
git add frontend/src/components/Notes/SharedNoteCard.tsx frontend/src/components/Notes/SharedNotesGrid.tsx frontend/src/components/Notes/NotesContent.tsx frontend/src/components/Notes/NoteImage.tsx frontend/src/components/Notes/NoteActionsMenu.tsx frontend/src/components/Notes/NoteActionsMenuBase.tsx frontend/src/hooks/useSharedNotes.ts frontend/src/pages/Notes.tsx frontend/src/types/index.ts frontend/src/services/api.ts frontend/src/components/__tests__/sharedPermissions.test.tsx
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(privacidad): permite salir y retira edición de imágenes compartidas"
~~~

Esperado: commit de la unidad con resultados registrados.

### Task 6.6: Aviso previo, lote único y restauración privada en la interfaz

**Files:** crear `frontend/src/pages/__tests__/Trash.privacy.test.tsx`; modificar `frontend/src/hooks/useNotes.ts`, `frontend/src/components/Notes/NoteCard.tsx`, `frontend/src/contexts/NotesContext.tsx`, `frontend/src/pages/Trash.tsx`, `frontend/src/services/api.ts` y `frontend/src/services/__tests__/permissionTransport.test.ts`.

**Interfaces:** Consumes: ciclo de vida 6.3 y contrato estable `NotesContext.handleDeleteNote`. Produces: confirmación previa que explica revocación y restauración privada, un solo POST por lote, lista local que cambia solo después del éxito y papelera que recuerda la privacidad al restaurar. `NotesContext` documenta que el callback confirma: las tarjetas no deben confirmar por segunda vez.

- [ ] **Step 1: Rojo.** Crear `Trash.privacy.test.tsx` completo; son pruebas DOM con servicios y agrupaciones doblados, no navegador:

~~~tsx
import React from 'react';
import {act,render,screen,fireEvent,cleanup,waitFor} from '@testing-library/react';
import {beforeEach,afterEach,expect,it,jest} from '@jest/globals';
import {useNotes} from '../../hooks/useNotes';
import Trash from '../Trash';
const note={id:'n',title:'Sintética',content:'Texto',images:[],user_id:'u',is_pinned:false,is_marked:false,color:null,created_at:'2026-12-01',updated_at:'2026-12-01',is_deleted:false,deleted_at:null};
const mockGet=jest.fn(async()=>({notes:[note]}));
const mockTrash=jest.fn(async()=>({notes:[{...note,is_deleted:true,deleted_at:'2026-12-01'}]}));
const mockDelete=jest.fn(async(_id:string)=>{});
const mockBulk=jest.fn(async(_ids:string[])=>({success:true}));
const mockRestore=jest.fn(async(_id:string)=>({note}));
const mockEmpty=jest.fn(async()=>({}));
const mockGroups=jest.fn(()=>({groups:[],activeGroup:'main',handleGroupSelect:()=>{},handleDeleteGroup:async()=>{}}));
const mockSort=jest.fn(()=>null);
const mockNavigate=jest.fn();
jest.mock('react-router-dom',()=>({useNavigate:()=>mockNavigate}),{virtual:true});
jest.mock('../../services/api',()=>({noteService:{
  getNotes:()=>mockGet(),getTrashNotes:()=>mockTrash(),deleteNote:(id:string)=>mockDelete(id),
  deleteMultipleNotes:(ids:string[])=>mockBulk(ids),restoreNote:(id:string)=>mockRestore(id),emptyTrash:()=>mockEmpty(),
}}));
jest.mock('../../hooks/useNoteGroups',()=>({useGroups:()=>mockGroups()}));
jest.mock('../../components/Notes/NoteSort',()=>({__esModule:true,default:()=>mockSort()}));
beforeEach(()=>{
  window.history.replaceState({},'','/notes');
  mockGet.mockReset().mockResolvedValue({notes:[note]});
  mockTrash.mockReset().mockResolvedValue({notes:[{...note,is_deleted:true,deleted_at:'2026-12-01'}]});
  mockDelete.mockReset().mockResolvedValue(undefined);mockBulk.mockReset().mockResolvedValue({success:true});
  mockRestore.mockReset().mockResolvedValue({note});mockEmpty.mockReset().mockResolvedValue({});
  mockGroups.mockReset().mockImplementation(()=>({groups:[],activeGroup:'main',handleGroupSelect:()=>{},handleDeleteGroup:async()=>{}}));
  mockSort.mockReset().mockReturnValue(null);mockNavigate.mockReset().mockImplementation(()=>undefined);
  jest.spyOn(window,'confirm').mockReturnValue(true);
});
afterEach(()=>{cleanup();jest.restoreAllMocks();});
function Harness(){
  const n=useNotes();
  return <><span data-testid="notes">{n.notes.length}</span><span data-testid="marked">{n.markedNotes.length}</span>
    <button onClick={()=>void n.handleDeleteNote('n')}>Eliminar una</button>
    <button onClick={()=>n.setMarkedNotes(['n','m'])}>Marcar dos</button>
    <button onClick={()=>void n.handleDeleteMarkedNotes()}>Eliminar marcadas</button></>;
}
async function show(){render(<Harness/>);await waitFor(()=>expect(screen.getByTestId('notes').textContent).toBe('1'));}
it('avisa antes de papelera y cancelar conserva la nota',async()=>{
  await show();jest.mocked(window.confirm).mockReturnValue(false);
  fireEvent.click(screen.getByText('Eliminar una'));
  expect(window.confirm).toHaveBeenCalledWith('Enviar a la papelera revoca los permisos. Al restaurar tendrás que compartir de nuevo. ¿Continuar?');
  expect(mockDelete).not.toHaveBeenCalled();expect(screen.getByTestId('notes').textContent).toBe('1');
});
it('aceptar elimina una vez y actualiza la lista después del éxito',async()=>{
  await show();await act(async()=>{fireEvent.click(screen.getByText('Eliminar una'));});
  expect(mockDelete).toHaveBeenCalledTimes(1);expect(mockDelete).toHaveBeenCalledWith('n');
  expect(screen.getByTestId('notes').textContent).toBe('0');
});
it('el lote usa una petición con todos los ids y aviso de revocación',async()=>{
  await show();fireEvent.click(screen.getByText('Marcar dos'));
  await act(async()=>{fireEvent.click(screen.getByText('Eliminar marcadas'));});
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('revoca los permisos'));
  expect(mockBulk).toHaveBeenCalledTimes(1);expect(mockBulk).toHaveBeenCalledWith(['n','m']);
  expect(mockDelete).not.toHaveBeenCalled();expect(screen.getByTestId('marked').textContent).toBe('0');
});
it('un fallo del lote conserva notas y marcas para reintentar',async()=>{
  await show();fireEvent.click(screen.getByText('Marcar dos'));mockBulk.mockRejectedValueOnce(new Error('señuelo privado'));
  await act(async()=>{fireEvent.click(screen.getByText('Eliminar marcadas'));});
  expect(screen.getByTestId('notes').textContent).toBe('1');expect(screen.getByTestId('marked').textContent).toBe('2');
});
it('la pantalla explica restauración privada y retira la nota restaurada',async()=>{
  window.history.replaceState({},'','/trash');render(<Trash/>);
  await screen.findByText('Sintética');
  expect(screen.getByText('Al restaurar, la nota será privada. Tendrás que compartirla de nuevo.')).toBeTruthy();
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Restaurar'}));});
  expect(mockRestore).toHaveBeenCalledWith('n');expect(screen.queryByText('Sintética')).toBeNull();
});
it('vaciar conserva confirmación y limpia la pantalla tras éxito',async()=>{
  window.history.replaceState({},'','/trash');render(<Trash/>);
  await screen.findByText('Sintética');
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Vaciar papelera'}));});
  expect(mockEmpty).toHaveBeenCalledTimes(1);expect(screen.queryByText('Sintética')).toBeNull();
});
~~~

Añadir a `permissionTransport.test.ts` este caso, conservando los dos de 6.4:

~~~ts
it('el lote es un único POST y vaciar conserva DELETE trash/empty',async()=>{
  await noteService.deleteMultipleNotes(['a','b']);await noteService.emptyTrash();
  expect(sent.map(({method,url,body})=>({method,url,body}))).toEqual([
    {method:'post',url:'notes/bulk-delete',body:{noteIds:['a','b']}},
    {method:'delete',url:'notes/trash/empty',body:undefined},
  ]);
});
~~~

- [ ] **Step 2: Ejecutar rojo.**

~~~bash
(cd frontend && CI=true npm test -- --watchAll=false --runInBand src/pages/__tests__/Trash.privacy.test.tsx src/services/__tests__/permissionTransport.test.ts)
~~~

Esperado: dos suites con 9 casos; fallan aviso, lote único y texto de restauración. Los casos de salida de datos de 6.4 y vaciado previo siguen verdes.

- [ ] **Step 3: Implementación mínima.** Añadir a `noteService`:

~~~ts
deleteMultipleNotes:async(noteIds:string[])=>
  (await api.post('notes/bulk-delete',{noteIds})).data,
~~~

En `useNotes.ts`, al principio de `handleDeleteNote`, antes de su `try`, insertar:

~~~ts
const message=window.location.pathname==='/trash'
  ? '¿Eliminar permanentemente esta nota? Esta acción no se puede deshacer.'
  : 'Enviar a la papelera revoca los permisos. Al restaurar tendrás que compartir de nuevo. ¿Continuar?';
if(!window.confirm(message))return;
~~~

En `NoteCard.tsx`, sustituir el `onClick` del botón `Eliminar` por:

~~~tsx
onClick={e=>{e.stopPropagation();void handleDeleteNote(note.id);}}
~~~

En `NotesContextType`, sustituir la declaración de `handleDeleteNote` por la misma firma con su contrato explícito:

~~~ts
/** Confirma papelera o borrado permanente antes de mutar; la tarjeta no vuelve a confirmar. */
handleDeleteNote: (id: string) => Promise<void>;
~~~

Sustituir `handleDeleteMarkedNotes` completo en `useNotes.ts`:

~~~ts
const handleDeleteMarkedNotes=async()=>{
  if(!markedNotes.length)return;
  const ids=[...markedNotes],permanent=window.location.pathname==='/trash';
  const message=permanent
    ? '¿Eliminar permanentemente las notas marcadas? Esta acción no se puede deshacer.'
    : 'Enviar a la papelera revoca los permisos. Al restaurar tendrás que compartir de nuevo. ¿Continuar con las notas marcadas?';
  if(!window.confirm(message))return;
  try {
    await noteService.deleteMultipleNotes(ids);
    if(permanent)setTrashNotes(rows=>rows.filter(note=>!ids.includes(note.id)));
    else {
      setNotes(rows=>rows.filter(note=>!ids.includes(note.id)));
      setFilteredNotes(rows=>rows.filter(note=>!ids.includes(note.id)));
    }
    setMarkedNotes(rows=>rows.filter(id=>!ids.includes(id)));
    toast.success(permanent?'Notas eliminadas permanentemente':'Notas movidas a la papelera');
  } catch {
    clientLogger.error('Error al procesar notas');
    toast.error('Error al procesar las notas');
  }
};
~~~

En `handleRestoreNote`, sustituir solo el mensaje de éxito por `toast.success('Nota restaurada en privado. Puedes compartirla de nuevo.');`. Conservar `handleEmptyTrash` y el transporte `DELETE /notes/trash/empty`. En `Trash.tsx`, inmediatamente después del párrafo que explica los 30 días, añadir:

~~~tsx
<p>Al restaurar, la nota será privada. Tendrás que compartirla de nuevo.</p>
~~~

- [ ] **Step 4: Formato y tipos; reservar el verde al gate de este candidato.**

~~~bash
frontend/node_modules/.bin/prettier --write frontend/src/hooks/useNotes.ts frontend/src/components/Notes/NoteCard.tsx frontend/src/contexts/NotesContext.tsx frontend/src/pages/Trash.tsx frontend/src/services/api.ts frontend/src/pages/__tests__/Trash.privacy.test.tsx frontend/src/services/__tests__/permissionTransport.test.ts
(cd backend && npm run typecheck)
(cd frontend
node -e 'const fs=require("fs"),c=require("./tsconfig.json");c.compilerOptions.moduleResolution="node";delete c.compilerOptions.allowImportingTsExtensions;fs.writeFileSync("tsconfig.interim.json",JSON.stringify(c,null,2))'
node_modules/.bin/tsc --noEmit --pretty false -p tsconfig.interim.json
B_TYPES_RC=$?
rm -f tsconfig.interim.json
exit "$B_TYPES_RC"
)
~~~

Esperado: formato y tipos backend código 0. No ejecutar aquí otra selección de tests: el verde de esta tarea lo acredita la ejecución completa del paso 5 sobre su commit, incluyendo los 6 casos nuevos DOM, los 3 de transporte, todos los casos históricos de NotesContext y los 2 sumideros B2. Tipos frontend según aceptación común, con cero diagnósticos nuevos o código 0 si A ya corrigió herramientas. Delta de esta tarea: frontend +1 suite/+7 casos, acumulado 30/161. Backend `test:ci` 51/502; PG 9/125. Ningún incremento de backend `test:ci` se oculta en el total PG: los 62 casos nuevos de base real pertenecen exclusivamente a `test:pg`.

- [ ] **Step 5: Commit y aceptación.**

~~~bash
git add frontend/src/hooks/useNotes.ts frontend/src/components/Notes/NoteCard.tsx frontend/src/contexts/NotesContext.tsx frontend/src/pages/Trash.tsx frontend/src/services/api.ts frontend/src/pages/__tests__/Trash.privacy.test.tsx frontend/src/services/__tests__/permissionTransport.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(papelera): explica revocación y envía los lotes de forma atómica"
~~~

Esperado: commit de esta unidad; adjuntar sus resultados en cuanto termine el gate siguiente. Claude ejecuta a continuación la cadena vigente sobre `git archive` de ese candidato, incluyendo estos pasos reales, sin reejecutar aisladamente lo que ya registró para el mismo estado:

~~~bash
(cd backend && npm run test:ci -- --runInBand)
(cd backend && npm run test:pg)
(cd backend && npm run migrate:manifest:check)
(cd backend && npm run format:check)
(cd frontend && npm run test:ci -- --runInBand)
(cd frontend && npm run format:check)
~~~

Esperado respecto a 38bb016: backend 51 suites/502 casos; PG 9/125; frontend 30/161; manifiesto y formatos código 0. La cadena incluye además sus builds, typechecks y comparación vigentes, sin fijar una imagen Node anterior a A6. Claude debe obtener `VERDICT: acceptable (no new failure)` y comprobar las regresiones de aceptación común, proyección única, B1 a B5 y el login de ambos tokens con jwtid. Los resultados se registran con el candidato. Tras revisión y OK de Nix, integrar en lavado y ejecutar una vez el gate completo sobre el merge final. Si aparece un fallo, corregir, confirmar y probar el nuevo estado; no repetir pruebas de un commit inalterado. Los recorridos de navegador enumerados arriba continúan pendientes de A4 y no se marcan verdes por estas pruebas DOM.

## Incremento 7. Coordinación de sesión dentro y entre pestañas

**Goal:** Compartir el arranque y la renovación, resolver todos los pendientes, limitar cada petición original a un reintento y cerrar inmediatamente trabajo privado, medios e impresión. Preparar el cliente antes de activar la rotación del servidor.

**Base y rama:** `lavado-b/07-sesion`, desde `lavado` en `ecfb382857f1e5d7a43930fafa1e0b536bec12c2`. Al implementar, ejecutar desde la raíz:

~~~bash
git switch -c lavado-b/07-sesion ecfb382857f1e5d7a43930fafa1e0b536bec12c2
~~~

Esperado: código 0, rama creada en esa base. Este turno solo escribe y confirma el plan. No ejecutar instalaciones, pruebas ni Docker durante su redacción. Para implementar, Claude prepara las dependencias y el entorno de aceptación; usar Node 24, Vitest y los comandos actuales, no CRA, Jest frontend ni el typecheck provisional de los primeros incrementos. No hacer push ni ejecutar `git config`. Entrada en lavado solo después del gate, revisión de Claude y OK de Nix. Si lavado avanza, incorporarlo mediante merge y conservar los cambios de A.

**Interfaces de A:** A4 ya entrega `e2e/`, `createUser`, `loginUI`, `apiToken`, `auth`, `png`, Caddy HTTPS y Mailpit. A9 entrega límites configurables, `scripts/gate.sh` y `scripts/e2e.sh`. Este último no acepta filtros: levanta la pila aislada, ejecuta Chromium, recrea backend/frontend, ejecuta `tras-recrear` y elimina sus volúmenes al salir. No modificarlo ni sustituir HTTPS por HTTP. A2 entrega `testDb`; sus pruebas del protocolo de rotación se ejecutarán con el servidor de B8. B7 acepta la coordinación del cliente frente al servidor actual, sin afirmar integrada la rotación, los digests, la cookie de medios ni la revocación persistida de B8/B11.

**Migración y concurrencia con A:** ninguna migración prevista; si aparece una necesidad real, proponer `006_<nombre>.sql` y confirmar el número con el coordinador antes de escribirla. No modificar Dockerfiles, `docker-compose*.yml`, `frontend/nginx.conf`, `frontend/security-headers.conf`, `backend/src/config/logger.ts`, `backend/src/index.ts`, `backend/src/utils/shutdown.ts`, `backend/start.sh` ni los documentos que A5 retira en `lavado-a/10-imagenes`. Este diseño no necesita ninguno. Una necesidad sobrevenida se plantea a Nix con el cambio concreto.

**Aceptación:** base backend `test:ci` 53 suites/563 casos, PostgreSQL 9/125, frontend 31 archivos/164 casos; e2e rc 0. Cada tarea indica su delta y acumulado; no son resultados ejecutados al redactar. Se conservan todos los casos del hotfix, incluidos `AuthContext.logoutRaces`, `tokenStore`, `settingsAccountSync`, `api`, `auth.routes` y `auth.controller`. Las pruebas nuevas de Vitest usan JSDOM y dobles, nunca lo presentan como navegador. Con `mockReset: true` de `frontend/vite.config.mts`, toda implementación de un `vi.fn` se fija en `beforeEach` o dentro del caso. No añadir logs: `logSinks.test.ts` debe pasar sin ampliar `safe`, y nunca se registra `error.message` (`b2m_log_clash_closed_category_2026_12_08`).

La credencial de acceso solo reside en memoria o en mensajes efímeros del canal del mismo origen. El almacenamiento conserva el marcador `user` existente y únicamente metadatos de coordinación nuevos: versión aleatoria no autenticadora y plazos de logout. No guarda tokens ni respuestas de refresh. Un mensaje sin correlación, de otra versión o tardío no instala una credencial. Sin Web Locks o BroadcastChannel se mantiene el plazo global de cinco segundos, a lo sumo dos POST de refresh si el primero devuelve 409 y un solo reintento de la petición original. El fallo puede exigir login. El 409 se ensaya con dobles del cliente; la ventana de cinco segundos y su decisión transaccional siguen siendo trabajo del servidor B8.

Los pasos rojos y verdes corresponden a árboles distintos. Ejecutar una vez las pruebas de cada cambio y registrar el resultado con su commit; no repetirlas sobre un commit sin cambios. Claude ejecutará una vez el gate completo del candidato final sobre `git archive`. Si hay merge, ejecutar una vez el gate completo sobre ese commit final. No duplicar manualmente pasos ya incluidos por el runner del coordinador.

### Task 7.1: Promesa compartida, plazo y época de renovación

**Files:** crear `frontend/src/services/sessionCoordinator.ts` y `frontend/src/services/__tests__/sessionCoordinator.test.ts`; modificar `frontend/src/services/tokenStore.ts`.

**Interfaces:** Consumes: `tokenStore.epoch`, `SessionClosedError`, señal de cierre privado y transporte de refresh sin interceptor. Produces: `createSessionCoordinator`, una promesa por época, cancelación que no depende de que el transporte coopere, plazo total de 5000 ms, extensión de exclusión y consulta de pares para 7.2.

- [ ] **Step 1: Rojo.** Crear `sessionCoordinator.test.ts` completo:

~~~ts
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSessionCoordinator, RefreshPorts } from '../sessionCoordinator';
import { isSessionClosedError } from '../tokenStore';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function fixture() {
  let epoch = 0;
  let token: string | null = null;
  const listeners = new Set<() => void>();
  const store = {
    get: () => token,
    set: (value: string | null) => { token = value; },
    epoch: () => epoch,
    subscribeClose: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    clear: () => { epoch += 1; token = null; listeners.forEach(fn => fn()); },
  };
  const request = vi.fn<RefreshPorts['request']>();
  request.mockResolvedValue('nuevo');
  return { store, request };
}
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); sessionStorage.clear(); });
afterEach(() => { vi.useRealTimers(); });

it('bootstrap y tres consumidores comparten exactamente la promesa', async () => {
  const f = fixture();
  const reply = deferred<string>();
  f.request.mockReturnValue(reply.promise);
  const c = createSessionCoordinator(f);
  const a = c.refresh();
  expect(c.refresh()).toBe(a);
  expect(c.refresh()).toBe(a);
  await vi.advanceTimersByTimeAsync(0);
  expect(f.request).toHaveBeenCalledTimes(1);
  reply.resolve('nuevo');
  await expect(a).resolves.toBe('nuevo');
  expect(f.store.get()).toBe('nuevo');
});
it('rechaza todos los pendientes cuando falla la red', async () => {
  const f = fixture();
  f.request.mockRejectedValue(new Error('red'));
  const c = createSessionCoordinator(f);
  const results = await Promise.allSettled([c.refresh(), c.refresh(), c.refresh()]);
  expect(results.map(r => r.status)).toEqual(['rejected', 'rejected', 'rejected']);
  expect(f.request).toHaveBeenCalledTimes(1);
});
it('el plazo incluye la espera del lock y no deja pendientes', async () => {
  const f = fixture();
  const exclusive = vi.fn<NonNullable<RefreshPorts['exclusive']>>();
  exclusive.mockReturnValue(new Promise<string>(() => {}));
  const c = createSessionCoordinator({ ...f, exclusive });
  const result = c.refresh().catch(error => error);
  await vi.advanceTimersByTimeAsync(5000);
  expect((await result).name).toBe('RefreshTimeoutError');
  expect(f.request).not.toHaveBeenCalled();
});
it('logout rechaza ya y un transporte tardío no escribe token', async () => {
  const f = fixture();
  const reply = deferred<string>();
  f.request.mockReturnValue(reply.promise);
  const result = createSessionCoordinator(f).refresh().catch(error => error);
  await vi.advanceTimersByTimeAsync(0);
  f.store.clear();
  expect(isSessionClosedError(await result)).toBe(true);
  reply.resolve('tardío');
  await vi.advanceTimersByTimeAsync(0);
  expect(f.store.get()).toBeNull();
  expect(f.request.mock.calls[0][0].aborted).toBe(true);
});
it('el fallo antiguo no modifica el token de un login posterior', async () => {
  const f = fixture();
  const reply = deferred<string>();
  f.request.mockReturnValue(reply.promise);
  const result = createSessionCoordinator(f).refresh().catch(error => error);
  await vi.advanceTimersByTimeAsync(0);
  f.store.clear();
  f.store.set('login-nuevo');
  reply.reject(new Error('red'));
  expect(isSessionClosedError(await result)).toBe(true);
  expect(f.store.get()).toBe('login-nuevo');
});
it('un conflicto permite solo un intento adicional con la cookie actual', async () => {
  const f = fixture();
  f.request.mockRejectedValueOnce(409).mockResolvedValue('sucesor');
  const c = createSessionCoordinator({ ...f, conflict: error => error === 409 });
  await expect(c.refresh()).resolves.toBe('sucesor');
  expect(f.request).toHaveBeenCalledTimes(2);
});
it('dos conflictos terminan sin recursión', async () => {
  const f = fixture();
  f.request.mockRejectedValue(409);
  const c = createSessionCoordinator({ ...f, conflict: error => error === 409 });
  await expect(c.refresh()).rejects.toBe(409);
  expect(f.request).toHaveBeenCalledTimes(2);
});
it('no persiste credenciales y rechaza una versión cambiada sin evento', async () => {
  const f = fixture();
  let version = 'a';
  const reply = deferred<string>();
  f.request.mockReturnValue(reply.promise);
  const result = createSessionCoordinator({ ...f, version: () => version })
    .refresh().catch(error => error);
  await vi.advanceTimersByTimeAsync(0);
  version = 'b';
  reply.resolve('secreto-sintético');
  expect(isSessionClosedError(await result)).toBe(true);
  expect(f.store.get()).toBeNull();
  expect(localStorage.length + sessionStorage.length).toBe(0);
});
~~~

- [ ] **Step 2: Ejecutar el rojo.**

~~~bash
(cd frontend && npx vitest run src/services/__tests__/sessionCoordinator.test.ts)
~~~

Esperado: código 1 por módulo nuevo ausente. Después de crear sus exports, los ocho contratos deben fallar contra un transporte directo sin coordinación; no aceptar errores de hoisting ni de mocks reiniciados como evidencia funcional.

- [ ] **Step 3: Implementación mínima.** En `tokenStore.ts`, ampliar el import de `authEvents` y sustituir `clear`; añadir `subscribeClose` al objeto, conservando sin cambios `SessionClosedError`, `trackLogout` y el bucle de `logoutsSettled`:

~~~ts
import { authEvents, emitPrivateSessionClosed, PRIVATE_SESSION_CLOSED_EVENT } from '../utils/authEvents';
// Miembros del objeto tokenStore:
clear: (): void => {
  accessToken = null;
  epoch += 1;
  emitPrivateSessionClosed();
},
subscribeClose: (listener: () => void): (() => void) => {
  authEvents.addEventListener(PRIVATE_SESSION_CLOSED_EVENT, listener);
  return () => authEvents.removeEventListener(PRIVATE_SESSION_CLOSED_EVENT, listener);
},
~~~

Crear `sessionCoordinator.ts` completo:

~~~ts
import { sessionClosedError } from './tokenStore';
export interface RefreshPorts {
  store: {
    get(): string | null;
    set(token: string | null): void;
    epoch(): number;
    subscribeClose(listener: () => void): () => void;
  };
  request(signal: AbortSignal): Promise<string>;
  version?: () => string;
  exclusive?: (signal: AbortSignal, work: () => Promise<string>) => Promise<string>;
  peer?: (excluded: string | null, signal: AbortSignal) => Promise<string | null>;
  conflict?: (error: unknown) => boolean;
}
export function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
export function createSessionCoordinator(ports: RefreshPorts) {
  let flight: { epoch: number; promise: Promise<string> } | undefined;
  return {
    refresh(excluded: string | null = ports.store.get()): Promise<string> {
      const epoch = ports.store.epoch();
      if (flight?.epoch === epoch) return flight.promise;
      const version = ports.version?.();
      const controller = new AbortController();
      const signal = controller.signal;
      const unsubscribe = ports.store.subscribeClose(() => controller.abort(sessionClosedError()));
      const timer = setTimeout(() => {
        const error = new Error('No se pudo renovar la sesión a tiempo');
        error.name = 'RefreshTimeoutError';
        controller.abort(error);
      }, 5000);
      const check = () => {
        if (ports.store.epoch() !== epoch || ports.version?.() !== version) throw sessionClosedError();
        if (signal.aborted) throw signal.reason;
      };
      const accept = (token: string) => {
        check();
        if (!token || typeof token !== 'string') throw new Error('Respuesta de sesión inválida');
        ports.store.set(token);
        return token;
      };
      const work = async () => {
        for (let attempt = 0; attempt < 2; attempt += 1) {
          check();
          const shared = await ports.peer?.(excluded, signal);
          check();
          if (shared) return accept(shared);
          try {
            return accept(await ports.request(signal));
          } catch (error) {
            check();
            if (attempt === 1 || !ports.conflict?.(error)) throw error;
          }
        }
        throw new Error('Renovación agotada');
      };
      const started = Promise.resolve().then(() => {
        check();
        return ports.exclusive
          ? ports.exclusive(signal, () => abortable(work(), signal))
          : work();
      });
      const promise = abortable(started, signal)
        .catch(error => {
          if (ports.store.epoch() !== epoch || ports.version?.() !== version) throw sessionClosedError();
          throw error;
        })
        .finally(() => {
          clearTimeout(timer);
          unsubscribe();
          if (flight?.promise === promise) flight = undefined;
        });
      flight = { epoch, promise };
      return promise;
    },
  };
}
~~~

- [ ] **Step 4: Ejecutar el verde.**

~~~bash
(cd frontend && npx vitest run src/services/__tests__/sessionCoordinator.test.ts src/services/__tests__/tokenStore.test.ts)
~~~

Esperado: código 0, 2 archivos/13 casos; ocho nuevos y cinco conservados. Delta backend 0/0, PG 0/0, frontend +1/+8. Acumulado 53/563, 9/125 y 32/172.

- [ ] **Step 5: Formato y tipos.**

~~~bash
(cd frontend && npx prettier --write src/services/sessionCoordinator.ts src/services/tokenStore.ts src/services/__tests__/sessionCoordinator.test.ts && npm run typecheck)
~~~

Esperado: código 0, formato aplicado y ningún diagnóstico. El formato no cambia el comportamiento ni justifica repetir la misma prueba.

- [ ] **Step 6: Commit.**

~~~bash
git add frontend/src/services/sessionCoordinator.ts frontend/src/services/tokenStore.ts frontend/src/services/__tests__/sessionCoordinator.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "fix(sesion): comparte y acota la renovación por época"
~~~

Esperado: un commit con esos tres archivos y sus resultados registrados en la entrega al coordinador.

### Task 7.2: Exclusión entre pestañas y barreras de cambio de sesión

**Files:** crear `frontend/src/services/sessionBridge.ts`, `sessionLifecycle.ts`, `frontend/src/services/__tests__/sessionBridge.test.ts` y `sessionLifecycle.test.ts`; modificar `frontend/src/services/auth.ts`.

**Interfaces:** Consumes: coordinador de 7.1, Web Locks, BroadcastChannel, `storage`, `trackLogout` y cookie HttpOnly existente. Produces: consulta correlacionada al poseedor del token mientras se tiene el lock, versión común sin secretos, cierre remoto y espera de todos los logouts registrados, incluso los que aparecen durante la espera. El logout no espera el lock del refresh. Un cambio de cuenta cierra el árbol privado de las otras pestañas; estas pueden recargar para arrancar la nueva sesión.

Corrección B7f, M1: tanto quien responde como quien recibe exige un JWT decodificable con `exp` numérico finito, estrictamente posterior a ahora más `PEER_TOKEN_EXPIRY_MARGIN_SECONDS` (60 segundos). El helper puro recibe el tiempo como argumento y solo filtra la vigencia del intercambio; la autenticación sigue en el servidor. Sin un token utilizable se conserva el POST de refresh. El backend actual firma el acceso de login y refresh en `backend/src/controllers/auth.controller.ts` con `expiresIn: '1h'`; `jsonwebtoken` añade `exp`. Los trece casos añadidos cubren el par antiguo, el margen, respuestas ilegibles o sin vencimiento válido y la reutilización del token fresco sin POST. Antes del arreglo: doce fallos de aserción y un caso verde, con los seis previos omitidos por el filtro.

- [ ] **Step 1: Rojo.** Crear `sessionBridge.test.ts` completo. Los dobles representan capacidades, no un navegador ni cookies reales:

~~~ts
import { expect, it, vi } from 'vitest';
import { createSessionBridge, ChannelPort } from '../sessionBridge';
import { abortable, createSessionCoordinator } from '../sessionCoordinator';

function jwt(payload: unknown): string {
  const encoded = btoa(JSON.stringify(payload))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `eyJhbGciOiJIUzI1NiJ9.${encoded}.firma`;
}

function channels() {
  const peers: Array<EventTarget> = [];
  return (): ChannelPort => {
    const target = new EventTarget();
    peers.push(target);
    return {
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      postMessage: (data: unknown) => {
        peers.filter(peer => peer !== target).forEach(peer => {
          queueMicrotask(() => peer.dispatchEvent(new MessageEvent('message', { data })));
        });
      },
      close: () => { peers.splice(peers.indexOf(target), 1); },
    };
  };
}
function pair(locks: boolean, broadcast: boolean) {
  const channel = channels();
  let tail = Promise.resolve();
  const lock = (signal: AbortSignal, work: () => Promise<string>) => {
    const pending = tail.then(() => {
      if (signal.aborted) throw signal.reason;
      return work();
    });
    tail = pending.then(() => undefined, () => undefined);
    return abortable(pending, signal);
  };
  const request = vi.fn<(signal: AbortSignal) => Promise<string>>();
  const shared = jwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
  request.mockResolvedValue(shared);
  const tabs = [0, 1].map(() => {
    let token: string | null = null;
    const store = {
      get: () => token,
      set: (value: string | null) => { token = value; },
      epoch: () => 0,
      subscribeClose: () => () => {},
    };
    const port = broadcast ? channel() : undefined;
    const bridge = createSessionBridge({
      getToken: store.get, version: () => 'v1', localVersion: () => 'v1',
      channel: port, lock: locks ? lock : undefined,
    });
    return { store, bridge, channel: port, coordinator: createSessionCoordinator({ ...bridge, store, request }) };
  });
  return { tabs, request, shared, channel };
}
it('dos pestañas con ambas capacidades hacen un POST y comparten el resultado', async () => {
  const { tabs, request, shared } = pair(true, true);
  try {
    expect(await Promise.all(tabs.map(tab => tab.coordinator.refresh()))).toEqual([shared, shared]);
    expect(request).toHaveBeenCalledTimes(1);
  } finally { tabs.forEach(tab => tab.bridge.dispose()); }
});
it.each([-1, 30, 60])(
  'la renovación descarta el token antiguo del par con exp a %s segundos',
  async seconds => {
    const { tabs, request, shared } = pair(true, true);
    const now = Math.floor(Date.now() / 1000);
    const rejected = jwt({ sub: 'T1', exp: now - 1 });
    const stale = jwt({ sub: 'T0', exp: now + seconds });
    tabs[0].store.set(rejected);
    tabs[1].store.set(stale);
    const answer = vi.spyOn(tabs[1].channel!, 'postMessage');
    try {
      await expect(tabs[0].coordinator.refresh(rejected)).resolves.toBe(shared);
      expect(tabs[0].store.get()).toBe(shared);
      expect(request).toHaveBeenCalledTimes(1);
      expect(answer).not.toHaveBeenCalled();
    } finally {
      tabs.forEach(tab => tab.bridge.dispose());
    }
  }
);
it('la renovación acepta el token fresco del par sin POST', async () => {
  const { tabs, request } = pair(true, true);
  const fresh = jwt({ sub: 'par', exp: Math.floor(Date.now() / 1000) + 3600 });
  tabs[0].store.set('rechazado');
  tabs[1].store.set(fresh);
  try {
    await expect(tabs[0].coordinator.refresh('rechazado')).resolves.toBe(fresh);
    expect(tabs[0].store.get()).toBe(fresh);
    expect(request).not.toHaveBeenCalled();
  } finally {
    tabs.forEach(tab => tab.bridge.dispose());
  }
});
it.each([
  ['caducado', (): string => jwt({ exp: Math.floor(Date.now() / 1000) - 1 })],
  ['dentro del margen', (): string => jwt({ exp: Math.floor(Date.now() / 1000) + 30 })],
  ['sin payload', (): string => 'ilegible'],
  ['base64 inválido', (): string => 'e30.%.firma'],
  ['JSON inválido', (): string => `e30.${btoa('no es JSON')}.firma`],
  ['payload nulo', (): string => jwt(null)],
  ['sin exp', (): string => jwt({ sub: 'par' })],
  ['exp no numérico', (): string => jwt({ exp: String(Math.floor(Date.now() / 1000) + 3600) })],
  ['exp no finito', (): string => `e30.${btoa('{"exp":1e400}')}.firma`],
] as const)(
  'ignora una respuesta de un par con token %s y renueva en el servidor',
  async (_label, token) => {
    const { tabs, request, shared, channel } = pair(true, true);
    const peer = channel();
    peer.addEventListener('message', event => {
      const data = (event as MessageEvent).data;
      if (data.type === 'query') {
        peer.postMessage({ type: 'answer', id: data.id, version: data.version, token: token() });
      }
    });
    try {
      await expect(tabs[0].coordinator.refresh('rechazado')).resolves.toBe(shared);
      expect(tabs[0].store.get()).toBe(shared);
      expect(request).toHaveBeenCalledTimes(1);
    } finally {
      tabs.forEach(tab => tab.bridge.dispose());
      peer.close();
    }
  }
);
it.each([[false, false], [true, false], [false, true]])(
  'sin capacidades completas (%s, %s) todas las promesas terminan', async (locks, broadcast) => {
    const { tabs, request } = pair(locks, broadcast);
    try {
      const results = await Promise.allSettled(tabs.map(tab => tab.coordinator.refresh()));
      expect(results.every(result => result.status === 'fulfilled')).toBe(true);
      expect(request.mock.calls.length).toBeLessThanOrEqual(2);
      tabs.forEach(tab => tab.store.set(null));
      request.mockRejectedValue(new Error('red'));
      const failed = await Promise.allSettled(tabs.map(tab => tab.coordinator.refresh()));
      expect(failed.every(result => result.status === 'rejected')).toBe(true);
    } finally { tabs.forEach(tab => tab.bridge.dispose()); }
  }
);
it('ignora mensajes malformados, sin correlación y de otra versión', async () => {
  const channel = channels();
  const a = channel();
  const b = channel();
  const bridge = createSessionBridge({ getToken: () => null, version: () => 'v2', localVersion: () => 'v2', channel: a });
  try {
    const result = bridge.peer(null, new AbortController().signal);
    const token = jwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
    b.postMessage({ type: 'answer', version: 'v1', id: 'ajeno', token });
    b.postMessage({ type: 'answer', version: 'v2', id: 'ajeno', token });
    b.postMessage(null);
    await expect(result).resolves.toBeNull();
  } finally { bridge.dispose(); b.close(); }
});
it('un par cuya versión local ya no es vigente no ofrece su token antiguo', async () => {
  const channel = channels();
  const a = createSessionBridge({ getToken: () => jwt({ exp: Math.floor(Date.now() / 1000) + 3600 }), version: () => 'v2', localVersion: () => 'v1', channel: channel() });
  const b = createSessionBridge({ getToken: () => null, version: () => 'v2', localVersion: () => 'v2', channel: channel() });
  try { await expect(b.peer(null, new AbortController().signal)).resolves.toBeNull(); }
  finally { a.dispose(); b.dispose(); }
});
~~~

Crear `sessionLifecycle.test.ts` completo:

~~~ts
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { beginLogout, beginSession, sessionVersion, synchronizeSession, waitForSessionLogouts } from '../sessionLifecycle';
import { tokenStore, trackLogout } from '../tokenStore';
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); tokenStore.clear(); });
afterEach(() => { vi.useRealTimers(); });
it('beginLogout cierra ya y el plazo remoto no excede tres segundos', async () => {
  tokenStore.set('viejo');
  localStorage.setItem('user', '{}');
  localStorage.setItem('olympus.session.logout.corrupt', String(Date.now() + 10000));
  const finish = beginLogout();
  expect(tokenStore.get()).toBeNull();
  expect(localStorage.getItem('user')).toBeNull();
  let ready = false;
  const waiting = waitForSessionLogouts().then(() => { ready = true; });
  await vi.advanceTimersByTimeAsync(2999);
  expect(ready).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await waiting;
  expect(ready).toBe(true);
  finish();
});
it('login espera también un segundo logout registrado durante su espera', async () => {
  let endA!: () => void;
  let endB!: () => void;
  trackLogout(new Promise<void>(resolve => { endA = resolve; }));
  let ready = false;
  const waiting = waitForSessionLogouts().then(() => { ready = true; });
  trackLogout(new Promise<void>(resolve => { endB = resolve; }));
  endA();
  await vi.advanceTimersByTimeAsync(0);
  expect(ready).toBe(false);
  endB();
  await waiting;
  expect(ready).toBe(true);
});
it('una versión remota borra la memoria sin borrar el usuario de la nueva cuenta', () => {
  beginSession();
  tokenStore.set('viejo');
  localStorage.setItem('user', '{"id":"otra"}');
  localStorage.setItem('olympus.session.version', 'otra-version');
  window.dispatchEvent(new StorageEvent('storage', { key: 'olympus.session.version' }));
  expect(tokenStore.get()).toBeNull();
  expect(localStorage.getItem('user')).toBe('{"id":"otra"}');
  expect(synchronizeSession()).toBe(false);
});
it('cambiar de cuenta cambia versión y época antes de instalar credenciales', () => {
  const epoch = tokenStore.epoch();
  const version = sessionVersion();
  tokenStore.set('viejo');
  beginSession();
  expect(tokenStore.epoch()).toBeGreaterThan(epoch);
  expect(sessionVersion()).not.toBe(version);
  expect(tokenStore.get()).toBeNull();
  expect(Object.values(localStorage).some(value => value === 'viejo')).toBe(false);
});
~~~

- [ ] **Step 2: Ejecutar el rojo.**

~~~bash
(cd frontend && npx vitest run src/services/__tests__/sessionBridge.test.ts src/services/__tests__/sessionLifecycle.test.ts)
~~~

Esperado: código 1 por los dos módulos ausentes. Son diez casos nuevos: seis de capacidades/canal y cuatro de ciclo de sesión.

- [ ] **Step 3: Implementación mínima.** Crear `sessionBridge.ts` completo:

~~~ts
export interface ChannelPort {
  postMessage(data: unknown): void;
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
  close(): void;
}
interface BridgePorts {
  getToken(): string | null;
  version(): string;
  localVersion(): string;
  channel?: ChannelPort;
  lock?: (signal: AbortSignal, work: () => Promise<string>) => Promise<string>;
}
const PEER_TOKEN_EXPIRY_MARGIN_SECONDS = 60;

function isUsablePeerToken(token: string, now: number): boolean {
  try {
    const segments = token.split('.');
    if (segments.length !== 3) return false;
    const payload: unknown = JSON.parse(atob(segments[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (!payload || typeof payload !== 'object') return false;
    const exp = (payload as { exp?: unknown }).exp;
    return (
      typeof exp === 'number' &&
      Number.isFinite(exp) &&
      exp > now / 1000 + PEER_TOKEN_EXPIRY_MARGIN_SECONDS
    );
  } catch {
    return false;
  }
}

export function createSessionBridge(ports: BridgePorts) {
  const pending = new Map<string, { version: string; finish: (token: string | null) => void }>();
  const send = (data: unknown): boolean => {
    try { ports.channel?.postMessage(data); return Boolean(ports.channel); }
    catch { return false; }
  };
  const receive: EventListener = event => {
    const value: unknown = (event as MessageEvent<unknown>).data;
    if (!value || typeof value !== 'object') return;
    const data = value as Record<string, unknown>;
    if (typeof data.id !== 'string' || typeof data.version !== 'string') return;
    if (data.version !== ports.version() || data.version !== ports.localVersion()) return;
    if (data.type === 'query' && (data.excluded === null || typeof data.excluded === 'string')) {
      const token = ports.getToken();
      if (token && token !== data.excluded && isUsablePeerToken(token, Date.now())) send({ type: 'answer', id: data.id, version: data.version, token });
    }
    if (
      data.type === 'answer' &&
      typeof data.token === 'string' &&
      isUsablePeerToken(data.token, Date.now())
    ) {
      const waiting = pending.get(data.id);
      if (waiting?.version === data.version) waiting.finish(data.token);
    }
  };
  ports.channel?.addEventListener('message', receive);
  return {
    exclusive: (signal: AbortSignal, work: () => Promise<string>): Promise<string> =>
      ports.lock ? ports.lock(signal, work) : work(),
    peer: (excluded: string | null, signal: AbortSignal): Promise<string | null> => {
      if (!ports.channel || signal.aborted) return Promise.resolve(null);
      const id = crypto.randomUUID();
      const version = ports.version();
      return new Promise(resolve => {
        const finish = (token: string | null) => {
          clearTimeout(timer);
          pending.delete(id);
          signal.removeEventListener('abort', abort);
          resolve(token === excluded ? null : token);
        };
        const abort = () => finish(null);
        const timer = setTimeout(() => finish(null), 100);
        pending.set(id, { version, finish });
        signal.addEventListener('abort', abort, { once: true });
        if (!send({ type: 'query', id, version, excluded })) finish(null);
      });
    },
    dispose: () => {
      pending.forEach(waiting => waiting.finish(null));
      ports.channel?.removeEventListener('message', receive);
      ports.channel?.close();
    },
  };
}
~~~

Crear `sessionLifecycle.ts` completo. La limpieza remota no borra el marcador que acaba de escribir una nueva cuenta:

~~~ts
import { logoutsSettled, tokenStore } from './tokenStore';
const VERSION = 'olympus.session.version';
const LOGOUT = 'olympus.session.logout.';
export const sessionVersion = (): string => localStorage.getItem(VERSION) || 'legacy';
let localVersion = sessionVersion();
export const localSessionVersion = (): string => localVersion;
export function synchronizeSession(): boolean {
  const current = sessionVersion();
  if (current === localVersion) return false;
  localVersion = current;
  tokenStore.clear();
  return true;
}
window.addEventListener('storage', event => {
  if (event.key === VERSION || event.key === null) synchronizeSession();
});
export function beginSession(): void {
  localVersion = crypto.randomUUID();
  localStorage.setItem(VERSION, localVersion);
  localStorage.removeItem('user');
  tokenStore.clear();
}
export const closeSession = beginSession;
export function beginLogout(): () => void {
  const key = LOGOUT + crypto.randomUUID();
  localStorage.setItem(key, String(Date.now() + 3000));
  closeSession();
  return () => localStorage.removeItem(key);
}
export async function waitForSessionLogouts(): Promise<void> {
  for (;;) {
    await logoutsSettled();
    const now = Date.now();
    let until = now;
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(LOGOUT)) continue;
      const deadline = Number(localStorage.getItem(key));
      if (!Number.isFinite(deadline) || deadline <= now || deadline > now + 3000) localStorage.removeItem(key);
      else until = Math.max(until, deadline);
    }
    if (until === now) return;
    await new Promise<void>(resolve => setTimeout(resolve, Math.min(50, until - now)));
  }
}
~~~

En `auth.ts`, sustituir el import de `tokenStore` y añadir estos imports y este bloque inmediatamente después de crear su instancia `api`:

~~~ts
import { tokenStore, sessionClosedError, isSessionClosedError } from './tokenStore';
import { createSessionCoordinator } from './sessionCoordinator';
import { createSessionBridge, ChannelPort } from './sessionBridge';
import { beginSession, closeSession, sessionVersion, localSessionVersion, synchronizeSession, waitForSessionLogouts } from './sessionLifecycle';

let channel: ChannelPort | undefined;
try {
  if (window.isSecureContext && typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('olympus-session-v1');
  }
} catch { channel = undefined; }
const bridge = createSessionBridge({
  getToken: tokenStore.get, version: sessionVersion, localVersion: localSessionVersion, channel,
  lock: typeof navigator.locks?.request === 'function'
    ? async (signal, work) => navigator.locks.request('olympus-session-refresh', { mode: 'exclusive', signal }, work)
    : undefined,
});
const refresh = createSessionCoordinator({
  store: tokenStore, version: sessionVersion, ...bridge,
  request: async signal => (await api.post<{ token: string }>('/auth/refresh', {}, { signal })).data.token,
  conflict: error => axios.isAxiosError(error) && error.response?.status === 409,
});
~~~

Sustituir por completo estos miembros de `authService`; conservar registro y los demás métodos:

~~~ts
login: async (credentials: LoginCredentials): Promise<AuthResponse> => {
  await waitForSessionLogouts();
  synchronizeSession();
  const epoch = tokenStore.epoch();
  const version = sessionVersion();
  try {
    const response = await api.post<AuthResponse>('/auth/login', credentials);
    if (tokenStore.epoch() !== epoch || sessionVersion() !== version) throw sessionClosedError();
    if (response.data?.token) {
      beginSession();
      tokenStore.set(response.data.token);
      localStorage.setItem('user', JSON.stringify(response.data.user));
    }
    return response.data;
  } catch (error: unknown) {
    if (isSessionClosedError(error)) throw error;
    throw new Error(getFriendlyErrorMessage(error, 'Error en el inicio de sesión'));
  }
},
refreshAccessToken: (excluded?: string | null): Promise<string> => {
  if (synchronizeSession()) return Promise.reject(sessionClosedError());
  return refresh.refresh(excluded);
},
logout: () => {
  themeService.resetToDefault();
  closeSession();
},
updateUser: async (userData: UpdateUserData): Promise<UpdateResponse> => {
  const epoch = tokenStore.epoch();
  const version = sessionVersion();
  try {
    const response = await api.put<UpdateResponse>('/auth/update', userData, {
      headers: { Authorization: `Bearer ${tokenStore.get()}` },
    });
    if (tokenStore.epoch() !== epoch || sessionVersion() !== version) throw sessionClosedError();
    if (response.data.user) localStorage.setItem('user', JSON.stringify(response.data.user));
    return response.data;
  } catch (error: unknown) {
    if (isSessionClosedError(error)) throw error;
    throw new Error(getFriendlyErrorMessage(error, 'Error al actualizar el usuario'));
  }
},
~~~

Sustituir `revokeSession` por este miembro. Mantener `withCredentials` y `X-Requested-With` en la instancia independiente; jamás pasa por el interceptor de 401:

~~~ts
revokeSession: async (accessToken: string | null, signal?: AbortSignal): Promise<void> => {
  await api.post('/auth/logout', {}, {
    signal, timeout: 3000,
    ...(accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {}),
  });
},
~~~
 El número de versión no tiene privilegios en el servidor. El único origen de un token compartido es memoria del mismo origen, ligado a una consulta aleatoria y a la versión vigente. Los 100 ms son plazo de consulta de pares, no un retardo fijo de carga de imágenes.

- [ ] **Step 4: Ejecutar el verde.**

~~~bash
(cd frontend && npx vitest run src/services/__tests__/sessionBridge.test.ts src/services/__tests__/sessionLifecycle.test.ts)
~~~

Esperado: código 0, 2 archivos/23 casos. Delta backend 0/0, PG 0/0, frontend +2/+23. Acumulado 53/563, 9/125 y 34/195.

- [ ] **Step 5: Formato y tipos.**

~~~bash
(cd frontend && npx prettier --write src/services/sessionBridge.ts src/services/sessionLifecycle.ts src/services/auth.ts src/services/__tests__/sessionBridge.test.ts src/services/__tests__/sessionLifecycle.test.ts && npm run typecheck)
~~~

Esperado: código 0 y ningún diagnóstico. No editar `vite.config.mts`, paquetes ni lockfiles.

- [ ] **Step 6: Commit.**

~~~bash
git add frontend/src/services/sessionBridge.ts frontend/src/services/sessionLifecycle.ts frontend/src/services/auth.ts frontend/src/services/__tests__/sessionBridge.test.ts frontend/src/services/__tests__/sessionLifecycle.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "fix(sesion): coordina pestañas y espera los cierres pendientes"
~~~

Esperado: un commit con esos cinco archivos, sin secretos ni resultados de pruebas ficticios.

### Task 7.3: Integrar bootstrap, interceptores, logout e identidad

**Files:** modificar `frontend/src/services/api.ts`, `tokenStore.ts`, `accountService.ts`, `frontend/src/contexts/AuthContext.tsx`, `frontend/src/utils/authEvents.ts`, `frontend/src/pages/settings.tsx`, `frontend/src/pages/__tests__/settingsAccountSync.test.tsx` y `frontend/src/contexts/__tests__/AuthContext.logoutRaces.test.tsx`; crear `frontend/src/contexts/__tests__/sessionIntegration.test.tsx`.

**Interfaces:** Consumes: promesa común de `authService.refreshAccessToken`, versión/época, eventos privados y barreras de logout. Produces: `_retry` por petición antes de esperar, cancelación de solicitudes privadas, ninguna respuesta antigua aplicada, contexto sincronizado con memoria y usuario actualizado solo en su época. Conserva el POST inmediato de logout por cookie, CSRF, Bearer opcional y plazo de tres segundos.

- [ ] **Step 1: Rojo.** Crear `sessionIntegration.test.tsx` completo:

~~~tsx
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { AuthProvider, useAuth } from '../AuthContext';
import api from '../../services/api';
import { authService } from '../../services/auth';
import { tokenStore, isSessionClosedError } from '../../services/tokenStore';
import { closeSession } from '../../services/sessionLifecycle';
import { authEvents, SESSION_EXPIRED_EVENT } from '../../utils/authEvents';

type Transport = (config: InternalAxiosRequestConfig) => Promise<AxiosResponse>;
let transport: Transport;
vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  actual.default.defaults.adapter = (config: InternalAxiosRequestConfig) => transport(config);
  return actual;
});
let sent: InternalAxiosRequestConfig[];
const ok = (config: InternalAxiosRequestConfig, data: unknown = {}): AxiosResponse =>
  ({ config, data, status: 200, statusText: 'OK', headers: {} });
const denied = (config: InternalAxiosRequestConfig) => new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, null,
  { ...ok(config), status: 401, statusText: 'Unauthorized' });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => { resolve = yes; });
  return { promise, resolve };
}
const count = (url: string) => sent.filter(config => config.url === url).length;
function Probe() {
  const { token, isAuthenticated, loading, logout } = useAuth();
  return <><output data-testid="state">{loading ? 'loading' : isAuthenticated ? token : 'closed'}</output>
    <button onClick={() => void logout()}>Salir</button></>;
}
function mount() {
  localStorage.setItem('user', JSON.stringify({ id: 'u1', username: 'uno', email: 'uno@example.test' }));
  return render(<AuthProvider><Probe /></AuthProvider>);
}
beforeEach(() => {
  localStorage.clear(); closeSession(); sent = [];
  transport = async config => {
    sent.push(config);
    return ok(config, config.url === '/auth/refresh' ? { token: 'boot' } : {});
  };
});
afterEach(() => { vi.useRealTimers(); });

it('bootstrap y varios 401 comparten el mismo refresh', async () => {
  const reply = deferred<string>();
  transport = async config => {
    sent.push(config);
    if (config.url === '/auth/refresh') return ok(config, { token: await reply.promise });
    if (config.headers.Authorization !== 'Bearer boot') throw denied(config);
    return ok(config);
  };
  mount();
  const waiting = Promise.all([api.get('uno'), api.get('dos'), api.get('tres')]);
  await waitFor(() => expect(count('tres')).toBe(1));
  await act(async () => { reply.resolve('boot'); await waiting; });
  expect(count('/auth/refresh')).toBe(1);
  expect(screen.getByTestId('state')).toHaveTextContent('boot');
});
it('el fallo de renovación rechaza todos los 401 y emite una sola expiración', async () => {
  mount();
  await screen.findByText('boot');
  const expired = vi.fn();
  authEvents.addEventListener(SESSION_EXPIRED_EVENT, expired);
  transport = async config => { sent.push(config); throw denied(config); };
  try {
    let results: PromiseSettledResult<AxiosResponse>[] = [];
    await act(async () => { results = await Promise.allSettled([api.get('uno'), api.get('dos'), api.get('tres')]); });
    expect(results.map(result => result.status)).toEqual(['rejected', 'rejected', 'rejected']);
    expect(expired).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('state')).toHaveTextContent('closed');
  } finally { authEvents.removeEventListener(SESSION_EXPIRED_EVENT, expired); }
});
it('cada original, incluidos los que esperan, se reintenta como máximo una vez', async () => {
  mount(); await screen.findByText('boot'); sent = [];
  transport = async config => {
    sent.push(config);
    if (config.url === '/auth/refresh') return ok(config, { token: 'renovado' });
    throw denied(config);
  };
  await act(async () => { await Promise.allSettled([api.get('uno'), api.get('dos'), api.get('tres')]); });
  expect(['uno', 'dos', 'tres'].map(count)).toEqual([2, 2, 2]);
  expect(count('/auth/refresh')).toBe(1);
});
it('una respuesta privada posterior al cierre termina con SessionClosedError', async () => {
  mount(); await screen.findByText('boot');
  const reply = deferred<void>();
  transport = async config => { sent.push(config); await reply.promise; return ok(config, { privado: true }); };
  const controller = new AbortController();
  const result = api.get('lento', { signal: controller.signal }).catch(error => error);
  await waitFor(() => expect(count('lento')).toBe(1));
  const request = sent.find(config => config.url === 'lento')!;
  expect(request.signal).toBe(controller.signal);
  act(() => closeSession());
  expect(request.cancelToken?.reason).toBeDefined();
  reply.resolve();
  expect(isSessionClosedError(await result)).toBe(true);
  expect(screen.getByTestId('state')).toHaveTextContent('closed');
});
it('logout envía ya y limpia la vista antes de que responda el servidor', async () => {
  vi.useFakeTimers();
  mount();
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  transport = async config => { sent.push(config); return new Promise<AxiosResponse>(() => {}); };
  fireEvent.click(screen.getByText('Salir'));
  expect(count('/auth/logout')).toBe(1);
  expect(screen.getByTestId('state')).toHaveTextContent('closed');
  const config = sent.find(item => item.url === '/auth/logout')!;
  expect(config.headers.Authorization).toBe('Bearer boot');
  expect(config.headers['X-Requested-With']).toBe('XMLHttpRequest');
  expect(config.withCredentials).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(config.signal?.aborted).toBe(true);
});
it('un login cuya época se cierra en vuelo no instala identidad ni token', async () => {
  const reply = deferred<void>();
  transport = async config => {
    sent.push(config); await reply.promise;
    return ok(config, { token: 'tardío', user: { id: 'u2' } });
  };
  const result = authService.login({ email: 'dos@example.test', password: 'Sintética123' }).catch(error => error);
  await waitFor(() => expect(count('/auth/login')).toBe(1));
  closeSession(); reply.resolve();
  expect(isSessionClosedError(await result)).toBe(true);
  expect(tokenStore.get()).toBeNull();
  expect(localStorage.getItem('user')).toBeNull();
});
~~~

En `settingsAccountSync.test.tsx`, añadir `act` al import de Testing Library e importar `tokenStore` de `../../services/tokenStore`. Añadir estos dos casos dentro del `describe`, conservando el caso existente y su `beforeEach`:

~~~tsx
it.each(['', 'Nueva1234'])('un guardado tardío (%s) no revive ni cierra otra cuenta', async newPassword => {
  let deliver!: (value: unknown) => void;
  mockUpdateUser.mockReturnValue(new Promise(resolve => { deliver = resolve; }));
  const user = userEvent.setup();
  renderApp();
  await user.click(await screen.findByRole('button', { name: 'Editar datos' }));
  await user.type(passwordField('currentPassword'), 'Actual123');
  if (newPassword) {
    await user.type(passwordField('newPassword'), newPassword);
    await user.type(passwordField('confirmNewPassword'), newPassword);
  }
  await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledTimes(1));
  act(() => {
    tokenStore.clear();
    tokenStore.set('otra-cuenta');
    localStorage.setItem('user', '{"id":"otra"}');
  });
  await act(async () => { deliver({ user: { ...storedUser, username: 'tardío' } }); });
  expect(tokenStore.get()).toBe('otra-cuenta');
  expect(localStorage.getItem('user')).toBe('{"id":"otra"}');
});
~~~

En `AuthContext.logoutRaces.test.tsx`, importar `closeSession` de `../../services/sessionLifecycle`. En los dos `beforeEach` existentes, sustituir únicamente la pareja `localStorage.clear(); tokenStore.clear();` por este bloque. Conserva todos los casos y aserciones; el fixture debe inicializar también la versión de sesión introducida en 7.2, sin producir un cambio remoto artificial al arrancar el siguiente caso:

~~~ts
localStorage.clear();
closeSession();
~~~

- [ ] **Step 2: Ejecutar el rojo.**

~~~bash
(cd frontend && npx vitest run src/contexts/__tests__/sessionIntegration.test.tsx src/pages/__tests__/settingsAccountSync.test.tsx)
~~~

Esperado: código 1. La cola antigua deja pendientes al fallar, sus suscriptores pueden reintentar sin marca, logout retiene la vista hasta la respuesta y el guardado tardío cambia la identidad. El límite de Vitest denuncia los pendientes; no alargarlo para ocultarlos.

- [ ] **Step 3: Implementación mínima.** En `authEvents.ts`, añadir:

~~~ts
export const TOKEN_UPDATED_EVENT = 'token-updated';
~~~

En `tokenStore.ts`, incluir `TOKEN_UPDATED_EVENT` en el import de eventos y sustituir `set`:

~~~ts
set: (token: string | null): void => {
  accessToken = token;
  authEvents.dispatchEvent(new Event(TOKEN_UPDATED_EVENT));
},
~~~

En `api.ts`, incluir `InternalAxiosRequestConfig` en el import de axios, sustituir el import de eventos y el de tokenStore, añadir el de ciclo de sesión y sustituir desde el interceptor de petición hasta el final del interceptor de respuesta. Conservar íntegros todos los servicios posteriores:

~~~ts
import { authEvents, emitSessionExpired, PRIVATE_SESSION_CLOSED_EVENT } from '../utils/authEvents';
import { isSessionClosedError, sessionClosedError, tokenStore } from './tokenStore';
import { sessionVersion, synchronizeSession } from './sessionLifecycle';

interface SessionRequest extends InternalAxiosRequestConfig {
  _epoch?: number;
  _version?: string;
  _retry?: boolean;
  _release?: () => void;
}
const outdated = (config: SessionRequest) =>
  config._epoch !== tokenStore.epoch() || config._version !== sessionVersion();
api.interceptors.request.use((config: SessionRequest) => {
  if (synchronizeSession()) throw sessionClosedError();
  if (config._epoch !== undefined && outdated(config)) throw sessionClosedError();
  config._epoch = tokenStore.epoch();
  config._version = sessionVersion();
  const controller = new AbortController();
  const external = config.signal;
  const externalCancellation = config.cancelToken;
  const cancellation = axios.CancelToken.source();
  const abort = () => {
    controller.abort();
    cancellation.cancel(undefined, config);
  };
  externalCancellation?.subscribe(abort);
  external?.addEventListener?.('abort', abort);
  if (external?.aborted) abort();
  authEvents.addEventListener(PRIVATE_SESSION_CLOSED_EVENT, abort);
  // Conserva la señal del llamador; el cierre privado usa además la cancelación de Axios.
  config.signal = external ?? controller.signal;
  config.cancelToken = cancellation.token;
  config._release = () => {
    external?.removeEventListener?.('abort', abort);
    authEvents.removeEventListener(PRIVATE_SESSION_CLOSED_EVENT, abort);
    externalCancellation?.unsubscribe(abort);
    config.cancelToken = externalCancellation;
  };
  const token = authService.getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  else delete config.headers.Authorization;
  return config;
});
api.interceptors.response.use(
  response => {
    const config = response.config as SessionRequest;
    config._release?.();
    if (outdated(config)) throw sessionClosedError();
    return response;
  },
  async (error: unknown) => {
    if (isSessionClosedError(error)) throw error;
    if (!axios.isAxiosError(error) || !error.config) throw error;
    const original = error.config as SessionRequest;
    original._release?.();
    if (outdated(original)) throw sessionClosedError();
    if (error.response?.status !== 401 || original._retry) throw error;
    original._retry = true;
    const authorization = original.headers.Authorization;
    const rejected = typeof authorization === 'string' && authorization.startsWith('Bearer ')
      ? authorization.slice(7) : null;
    try {
      const current = tokenStore.get();
      const token = current && current !== rejected ? current : await authService.refreshAccessToken(rejected);
      if (outdated(original)) throw sessionClosedError();
      original.headers.Authorization = `Bearer ${token}`;
      return api(original);
    } catch (refreshError) {
      if (isSessionClosedError(refreshError) || outdated(original)) throw sessionClosedError();
      authService.logout();
      emitSessionExpired();
      throw error;
    }
  }
);
~~~

Se elimina por completo `isRefreshing`, `refreshSubscribers`, `subscribeTokenRefresh` y `onTokenRefreshed`. El retorno `api(original)` no se espera dentro del `try`: su segundo 401 llega directamente al consumidor y no se confunde con un fallo del refresh. Todas las peticiones, también subidas, reciben señal cancelable. Una respuesta de otra época se rechaza incluso si el adaptador no atendió la cancelación.

Sustituir `AuthContext.tsx` completo:

~~~tsx
import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { User } from '../types';
import { authService } from '../services/auth';
import { tokenStore, isSessionClosedError, trackLogout } from '../services/tokenStore';
import { beginLogout, closeSession, sessionVersion } from '../services/sessionLifecycle';
import { authEvents, PRIVATE_SESSION_CLOSED_EVENT, TOKEN_UPDATED_EVENT } from '../utils/authEvents';
interface AuthContextType {
  user: User | null;
  token: string | null;
  loading: boolean;
  isAuthenticated: boolean;
  setUser: (user: User) => void;
  setToken: (token: string) => void;
  updateUserProfile: (updates: Partial<User>) => void;
  logout: () => Promise<void>;
}
const AuthContext = createContext<AuthContextType | undefined>(undefined);
export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUserState] = useState<User | null>(() => {
    const saved = localStorage.getItem('user');
    return saved ? JSON.parse(saved) : null;
  });
  const [token, setTokenState] = useState<string | null>(() => tokenStore.get());
  const [loading, setLoading] = useState(() => Boolean(localStorage.getItem('user')));
  const renderEpoch = tokenStore.epoch();
  const renderVersion = sessionVersion();
  useEffect(() => {
    const closed = () => { setUserState(null); setTokenState(null); setLoading(false); };
    const changed = () => setTokenState(tokenStore.get());
    authEvents.addEventListener(PRIVATE_SESSION_CLOSED_EVENT, closed);
    authEvents.addEventListener(TOKEN_UPDATED_EVENT, changed);
    return () => {
      authEvents.removeEventListener(PRIVATE_SESSION_CLOSED_EVENT, closed);
      authEvents.removeEventListener(TOKEN_UPDATED_EVENT, changed);
    };
  }, []);
  const setUser = (value: User) => {
    setUserState(value);
    localStorage.setItem('user', JSON.stringify(value));
  };
  const setToken = (value: string) => { tokenStore.set(value); setTokenState(value); };
  const updateUserProfile = (updates: Partial<User>) => {
    if (!user || renderEpoch !== tokenStore.epoch() || renderVersion !== sessionVersion()) return;
    if (updates.id && updates.id !== user.id) return;
    setUser({ ...user, ...updates });
  };
  const logout = (): Promise<void> => {
    const access = tokenStore.get();
    const finish = beginLogout();
    setUserState(null); setTokenState(null); setLoading(false);
    const ending = (async () => {
      const request = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          authService.revokeSession(access, request.signal),
          new Promise<void>(resolve => {
            timer = setTimeout(() => { request.abort(); resolve(); }, 3000);
          }),
        ]);
      } catch {
        // La limpieza local ya se hizo, incluso si el servidor falla.
      } finally {
        clearTimeout(timer);
        finish();
      }
    })();
    trackLogout(ending);
    return ending;
  };
  useEffect(() => {
    let cancelled = false;
    const epoch = tokenStore.epoch();
    const version = sessionVersion();
    const current = () => !cancelled && epoch === tokenStore.epoch() && version === sessionVersion();
    const bootstrap = async () => {
      if (!localStorage.getItem('user')) { setLoading(false); return; }
      try {
        const value = await authService.refreshAccessToken();
        if (current()) setTokenState(value);
      } catch (error) {
        if (current() && !isSessionClosedError(error)) closeSession();
      } finally {
        if (current()) setLoading(false);
      }
    };
    void bootstrap();
    return () => { cancelled = true; };
  }, []);
  return <AuthContext.Provider value={{ user, token, loading, isAuthenticated: Boolean(user), setUser, setToken, updateUserProfile, logout }}>
    {children}
  </AuthContext.Provider>;
};
export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
export default AuthContext;
~~~

En `settings.tsx`, importar `tokenStore` e `isSessionClosedError` desde `../services/tokenStore` y `sessionVersion` desde `../services/sessionLifecycle`. En `handleSubmit`, inmediatamente después de `e.preventDefault()` y antes de `setLoading(true)`, insertar:

~~~ts
const savingEpoch = tokenStore.epoch();
const savingVersion = sessionVersion();
const currentSave = () => savingEpoch === tokenStore.epoch() && savingVersion === sessionVersion();
~~~

Justo después del `await accountService.updateUser(...)`, antes de `if (response.user)`, insertar:

~~~ts
if (!currentSave()) return;
~~~

Como primera instrucción de su `catch`, insertar:

~~~ts
if (!currentSave() || isSessionClosedError(error)) return;
~~~

Dentro de `requiresRelogin`, sustituir el `setTimeout` de navegación posterior a `await authLogout()` por `navigate('/login', { replace: true });`. Así no queda una navegación de dos segundos capaz de expulsar un login nuevo. Conservar el resto del guardado y su texto visible. En `accountService.ts`, importar `isSessionClosedError` de `./tokenStore` y añadir como primera instrucción del `catch` de `updateUser`:

~~~ts
if (isSessionClosedError(error)) throw error;
~~~

- [ ] **Step 4: Ejecutar el verde y las regresiones afectadas.**

~~~bash
(cd frontend && npx vitest run src/contexts/__tests__/sessionIntegration.test.tsx src/contexts/__tests__/AuthContext.test.tsx src/contexts/__tests__/AuthContext.logoutRaces.test.tsx src/pages/__tests__/settingsAccountSync.test.tsx src/pages/__tests__/settings.test.tsx)
~~~

Esperado: código 0, seis casos nuevos de integración y dos de guardado tardío; todos los casos previos se conservan verdes. En particular, el test del segundo logout sigue esperando ambos y ningún refresh tardío emite expiración ni modifica una sesión nueva. Delta backend 0/0, PG 0/0, frontend +1/+8. Acumulado 53/563, 9/125 y 35/203.

- [ ] **Step 5: Formato y tipos.**

~~~bash
(cd frontend && npx prettier --write src/services/api.ts src/services/tokenStore.ts src/services/accountService.ts src/contexts/AuthContext.tsx src/utils/authEvents.ts src/pages/settings.tsx src/pages/__tests__/settingsAccountSync.test.tsx src/contexts/__tests__/sessionIntegration.test.tsx src/contexts/__tests__/AuthContext.logoutRaces.test.tsx && npm run typecheck)
~~~

Esperado: código 0 y ningún diagnóstico. Ningún nuevo sumidero de logs ni cambio de `safe`.

- [ ] **Step 6: Commit.**

~~~bash
git add frontend/src/services/api.ts frontend/src/services/tokenStore.ts frontend/src/services/accountService.ts frontend/src/contexts/AuthContext.tsx frontend/src/utils/authEvents.ts frontend/src/pages/settings.tsx frontend/src/pages/__tests__/settingsAccountSync.test.tsx frontend/src/contexts/__tests__/sessionIntegration.test.tsx frontend/src/contexts/__tests__/AuthContext.logoutRaces.test.tsx
git -c user.name=Codex -c user.email=codex@localhost commit -m "fix(sesion): integra renovación y evita respuestas de épocas cerradas"
~~~

Esperado: un commit con esos nueve archivos y los resultados de esta tarea.

### Task 7.4: Cancelar medios e impresión y demostrar el flujo en HTTPS

**Files:** crear `frontend/src/utils/privateMedia.ts`, `frontend/src/hooks/__tests__/privateMedia.test.tsx`, `e2e/tests/sesion-coordinada.spec.ts` y `e2e/tests/sesion-medios.spec.ts`; modificar `frontend/src/hooks/useProfileImage.ts`, `useImageLoader.ts`, `frontend/src/utils/exportHelpers.ts` y `frontend/src/utils/__tests__/exportHelpers.test.ts`.

**Interfaces:** Consumes: cierre privado de `tokenStore`, `AuthContext.loading`, guardia existente `PrivateRoute`, renderer DOM y helpers reales de e2e. Produces: ninguna precarga privada antes del bootstrap, retirada de `src` y callbacks de cargas pendientes, cancelación de iframe y pruebas en dos páginas del mismo contexto. Mantiene los paths históricos hasta B11/B12; cancelar una carga no revoca bytes descargados ni certifica autorización de esos estáticos.

- [ ] **Step 1: Rojo.** Crear `privateMedia.test.tsx` completo:

~~~tsx
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useAuth } from '../../contexts/AuthContext';
import { useProfileImage } from '../useProfileImage';
import { useImageLoader } from '../useImageLoader';
import { tokenStore } from '../../services/tokenStore';
vi.mock('../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
let images: HTMLImageElement[];
function session(id: string, loading: boolean) {
  vi.mocked(useAuth).mockReturnValue({
    user: { id, username: id, email: id + '@example.test', profile_image: '/uploads/profile-images/' + id + '.png', created_at: new Date(0), updated_at: new Date(0) },
    loading, token: null, isAuthenticated: true,
    setUser: vi.fn(), setToken: vi.fn(), updateUserProfile: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
  });
}
beforeEach(() => {
  images = [];
  tokenStore.clear();
  session('uno', false);
  vi.stubGlobal('Image', function () {
    const image = document.createElement('img'); images.push(image); return image;
  });
});
afterEach(() => { vi.unstubAllGlobals(); document.querySelectorAll('[data-b7]').forEach(node => node.remove()); });
it('el perfil espera al bootstrap y retira la precarga al cerrar', () => {
  session('uno', true);
  const { result, rerender } = renderHook(() => useProfileImage());
  expect(images).toHaveLength(0);
  expect(result.current.profileImageUrl).toBeNull();
  session('uno', false); rerender();
  expect(images).toHaveLength(1);
  act(() => tokenStore.clear());
  expect(images[0].getAttribute('src')).toBeNull();
  expect(images[0].onload).toBeNull();
  expect(result.current.profileImageUrl).toBeNull();
});
it('cierra precargas y elementos privados sin retirar imágenes públicas', () => {
  const { result } = renderHook(() => useImageLoader('/note-images/uno.png'));
  const callback = images[0].onload;
  const privateImage = document.createElement('img'); privateImage.dataset.b7 = '';
  privateImage.src = '/uploads/note-images/uno.png'; document.body.appendChild(privateImage);
  const logo = document.createElement('img'); logo.dataset.b7 = '';
  logo.src = '/sandalias_aladas.svg'; document.body.appendChild(logo);
  act(() => {
    tokenStore.clear();
    callback?.call(images[0], new Event('load'));
  });
  expect(result.current.loaded).toBe(false);
  expect(images[0].getAttribute('src')).toBeNull();
  expect(privateImage.getAttribute('src')).toBeNull();
  expect(logo.getAttribute('src')).toBe('/sandalias_aladas.svg');
});
it('un callback de la cuenta anterior no marca como cargada la imagen nueva', () => {
  const { result, rerender } = renderHook(() => useProfileImage());
  const old = images[0]; const callback = old.onload;
  session('dos', false);
  act(() => tokenStore.clear()); rerender();
  expect(old.getAttribute('src')).toBeNull();
  act(() => { callback?.call(old, new Event('load')); });
  expect(result.current.imageLoaded).toBe(false);
  expect(result.current.profileImageUrl).toContain('/dos.png');
});
~~~

Añadir el import de `tokenStore` desde `../../services/tokenStore` y estos dos casos a `exportHelpers.test.ts`, sin retirar los dos existentes:

~~~ts
it('el cierre de sesión retira el src y el iframe pendiente sin imprimir', async () => {
  const pending = exportAsPDF('Privado', 'Texto', { images: ['/note-images/uno.png', '/note-images/pendiente.png'] });
  const frame = document.querySelector('iframe')!;
  const image = frame.contentDocument!.querySelector('img')!;
  const print = vi.spyOn(frame.contentWindow!, 'print').mockImplementation(() => {});
  image.dispatchEvent(new Event('load'));
  tokenStore.clear();
  await pending;
  expect(image.getAttribute('src')).toBeNull();
  expect(frame.isConnected).toBe(false);
  expect(print).not.toHaveBeenCalled();
});
it('una exportación nueva cancela completamente la anterior', async () => {
  const first = exportAsPDF('Primera', 'Texto', { images: ['/note-images/uno.png', '/note-images/pendiente.png'] });
  const old = document.querySelector('iframe')!;
  const image = old.contentDocument!.querySelector('img')!;
  image.dispatchEvent(new Event('load'));
  const second = exportAsPDF('Segunda', 'Texto', { images: ['/note-images/dos.png'] });
  cancelPrint();
  await Promise.all([first, second]);
  expect(image.getAttribute('src')).toBeNull();
  expect(document.querySelector('iframe')).toBeNull();
});
~~~

Crear `e2e/tests/sesion-coordinada.spec.ts` completo. Todos los helpers importados existen en la base; `latch` es una función local definida aquí para controlar la entrega de respuestas, sin endpoints ni hooks de producción nuevos:

Corrección B7f, E1: el spec esperaba ajustes mientras bloqueaba el bootstrap, pero `SettingsContext` y `PrivateRoute` esperan a que termine, conforme al arranque coordinado de la sección 3.2 de la spec B. Se comprueba un POST compartido al arrancar y otro para los dos 401 posteriores, con un único reintento de ajustes por pestaña. Antes de liberar los 401 se espera al segundo posterior al `iat` del bootstrap: el refresh del backend actual no añade `jti` y emitiría el mismo JWT en el mismo segundo. No se modifica producción para provocar peticiones antes de disponer del token.

~~~ts
import { expect, Page, test } from '@playwright/test';
import { createUser, loginUI } from '../helpers/users';
// about:blank cierra ambos documentos antes de arrancarlos de nuevo; conserva las cookies
// y localStorage del contexto, pero no deja un tercer token vivo que evite el refresh.
function latch() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}
test('dos pestañas: bootstrap y varios 401 comparten una renovación por fase', async ({
  page,
  context,
  request,
}) => {
  const user = await createUser(request);
  await loginUI(page, user);
  const other = await context.newPage();
  await other.goto('/notes');
  await expect(other.getByPlaceholder('Añade una nota...')).toBeVisible();
  const cookie = (await context.cookies()).find(value => value.name === 'refresh_token')!;
  expect(cookie.secure && cookie.httpOnly).toBe(true);
  expect(cookie.sameSite).toBe('Strict');
  expect(cookie.path).toBe('/api/auth');
  expect(await page.evaluate(() => Boolean(navigator.locks && window.BroadcastChannel))).toBe(true);
  const bootstrap = latch();
  const unauthorized = latch();
  const renewal = latch();
  let refreshes = 0;
  let bootstrapIssuedAt = 0;
  const denied = new Set<Page>();
  const retried = new Set<Page>();
  const settingsRequests = new Map<Page, number>();
  await context.route('**/api/auth/refresh', async route => {
    const attempt = ++refreshes;
    await (attempt === 1 ? bootstrap.promise : renewal.promise);
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    if (attempt === 1) {
      const { token } = await response.json();
      bootstrapIssuedAt = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).iat;
    }
    await route.fulfill({ response });
  });
  await context.route('**/api/account/settings', async route => {
    const source = route.request().frame().page();
    settingsRequests.set(source, (settingsRequests.get(source) || 0) + 1);
    if (!denied.has(source)) {
      denied.add(source);
      await unauthorized.promise;
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: '{"error":"sesión"}',
      });
    } else {
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      await route.fulfill({ response });
      retried.add(source);
    }
  });
  try {
    await Promise.all([page.goto('about:blank'), other.goto('about:blank')]);
    await Promise.all([
      page.goto('/notes', { waitUntil: 'domcontentloaded' }),
      other.goto('/notes', { waitUntil: 'domcontentloaded' }),
    ]);
    // SettingsContext espera al bootstrap antes de pedir ajustes.
    await expect.poll(() => refreshes).toBe(1);
    expect(denied.size).toBe(0);
    bootstrap.release();
    await expect.poll(() => denied.size).toBe(2);
    expect(refreshes).toBe(1);
    // El servidor actual firma refresh sin jti: en el mismo segundo emitiría
    // el mismo JWT, que las dos pestañas excluirían tras sus 401.
    await expect.poll(() => Math.floor(Date.now() / 1000)).toBeGreaterThan(bootstrapIssuedAt);
    unauthorized.release();
    await expect.poll(() => refreshes).toBe(2);
    renewal.release();
    await expect.poll(() => retried.size).toBe(2);
    expect([...settingsRequests.values()]).toEqual([2, 2]);
    for (const tab of [page, other]) {
      await expect(tab.getByPlaceholder('Añade una nota...')).toBeVisible();
      await expect(tab).toHaveURL(/\/notes$/);
      expect(
        await tab.evaluate(() => {
          const values = [...Object.values(localStorage), ...Object.values(sessionStorage)];
          return values.some(value => /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\./.test(value));
        })
      ).toBe(false);
    }
    expect(refreshes).toBe(2);
  } finally {
    bootstrap.release();
    unauthorized.release();
    renewal.release();
  }
});
for (const mode of ['red', 'respuesta perdida']) {
  test(`dos pestañas terminan tras ${mode}`, async ({ page, context, request }) => {
    const user = await createUser(request);
    await loginUI(page, user);
    const other = await context.newPage();
    await other.goto('/notes');
    await expect(other.getByPlaceholder('Añade una nota...')).toBeVisible();
    let refreshes = 0;
    await context.route('**/api/auth/refresh', async route => {
      refreshes += 1;
      if (mode === 'respuesta perdida') {
        const response = await route.fetch();
        expect(response.status()).toBe(200);
      }
      await route.abort('failed');
    });
    await Promise.all([page.goto('about:blank'), other.goto('about:blank')]);
    await Promise.all([page.goto('/notes'), other.goto('/notes')]);
    for (const tab of [page, other]) {
      await expect(tab).toHaveURL(/\/login$/, { timeout: 8000 });
      await expect(tab.locator('.page-loader')).toHaveCount(0);
      await expect(tab.locator('img.note-image, #pdf-print-frame')).toHaveCount(0);
      expect(await tab.evaluate(() => localStorage.getItem('user'))).toBeNull();
    }
    expect(refreshes).toBeGreaterThanOrEqual(1);
    expect(refreshes).toBeLessThanOrEqual(2);
  });
}
test('un segundo 401 no vuelve a renovar ni a repetir cada original', async ({ page, context, request }) => {
  const user = await createUser(request);
  await loginUI(page, user);
  const other = await context.newPage();
  await other.goto('/notes');
  await expect(other.getByPlaceholder('Añade una nota...')).toBeVisible();
  const requests = new Map<Page, number>(); let refreshes = 0;
  const both = latch();
  context.on('request', req => { if (new URL(req.url()).pathname === '/api/auth/refresh') refreshes += 1; });
  await context.route('**/api/notes', async route => {
    const source = route.request().frame().page();
    requests.set(source, (requests.get(source) || 0) + 1);
    if (requests.size === 2) both.release();
    await both.promise;
    await route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"sesión"}' });
  });
  await Promise.all([page.goto('about:blank'), other.goto('about:blank')]);
    await Promise.all([page.goto('/notes'), other.goto('/notes')]);
  await expect(page).toHaveURL(/\/login$/);
  await expect(other).toHaveURL(/\/login$/);
  expect(requests.size).toBe(2);
  expect([...requests.values()].every(count => count >= 1 && count <= 2)).toBe(true);
  // Un arranque común y como máximo una renovación por pestaña: el JWT antiguo puede
  // resultar idéntico si el servidor actual lo emite en el mismo segundo.
  expect(refreshes).toBeLessThanOrEqual(3);
});
~~~

Crear `e2e/tests/sesion-medios.spec.ts` completo:

Corrección B7f, E2: `NoteActionsMenuBase` abre por `onMouseEnter`, alterna por clic y cierra 500 ms después de salir; el foco por sí solo no abre. PDF y TXT tienen `role="menuitem"`. El spec enfoca la nota, activa Exportar con foco y Enter, comprueba `aria-expanded` y activa PDF también con teclado, sin depender del hover y su cierre temporizado. El componente del menú queda fuera de este arreglo y no se modifica.

~~~ts
import { expect, test } from '@playwright/test';
import { apiToken, auth, createUser, loginUI } from '../helpers/users';
import { png } from '../helpers/images';
test('logout remoto cancela imágenes e impresión y el cambio de cuenta no las recupera', async ({ page, context, request }) => {
  const owner = await createUser(request);
  const next = await createUser(request);
  const token = await apiToken(request, owner);
  const created = await request.post('/api/notes', {
    headers: auth(token), data: { title: 'Privada B7', content: '<script>parent.__b7Ran=true</script>' },
  });
  expect(created.status()).toBe(201);
  const note = (await created.json()).note;
  await loginUI(page, owner);
  const uploaded = page.waitForResponse(response => response.url().endsWith('/api/notes/upload-image'));
  const saved = page.waitForResponse(response => response.url().endsWith(`/api/notes/${note.id}`) && response.request().method() === 'PUT');
  await page.locator(`#image-input-${note.id}`).setInputFiles(png('rojo'));
  expect((await uploaded).ok()).toBe(true);
  expect((await saved).ok()).toBe(true);
  await expect(page.locator(`.note-card[data-note-id="${note.id}"] img.note-image`)).toHaveClass(/loaded/);
  let releaseImages!: () => void;
  const images = new Promise<void>(resolve => { releaseImages = resolve; });
  let releaseLogout!: () => void;
  const logout = new Promise<void>(resolve => { releaseLogout = resolve; });
  let pendingImages = 0;
  await context.route(/\/(?:uploads\/)?note-images\//, async route => {
    pendingImages += 1; await images;
    await route.abort().catch(() => undefined);
  });
  await context.route('**/api/auth/logout', async route => {
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    await logout;
    await route.abort().catch(() => undefined);
  });
  const other = await context.newPage();
  try {
    await other.goto('/notes');
    const card = other.locator(`.note-card[data-note-id="${note.id}"]`);
    await expect(card).toBeVisible();
    await expect.poll(() => pendingImages).toBeGreaterThan(0);
    await card.locator('.focus-indicator').click();
    await expect(card).toHaveClass(/focused/);
    const exportButton = card.getByTitle('Exportar', { exact: true });
    // Enter activa el clic sin abrir antes por hover ni armar el cierre al salir.
    await other.mouse.move(0, 0);
    await expect(exportButton).toHaveAttribute('aria-expanded', 'false');
    await exportButton.focus();
    await exportButton.press('Enter');
    await expect(exportButton).toHaveAttribute('aria-expanded', 'true');
    const pdf = other.getByRole('menuitem', { name: /PDF$/ });
    await expect(pdf).toBeVisible();
    await pdf.focus();
    await pdf.press('Enter');
    const frame = other.locator('#pdf-print-frame');
    await expect(frame).toHaveCount(1);
    await expect(frame).toHaveAttribute('sandbox', 'allow-same-origin allow-modals');
    const isolation = await other.evaluate(() => {
      const host = window as Window & { __b7Ran?: boolean; __b7Image?: HTMLImageElement };
      host.__b7Ran = false;
      const frame = document.querySelector<HTMLIFrameElement>('#pdf-print-frame')!;
      const doc = frame.contentDocument!;
      host.__b7Image = doc.querySelector('img')!;
      const safe = doc.querySelectorAll('script').length === 0 && doc.body.textContent!.includes('<script>');
      const script = doc.createElement('script');
      script.textContent = 'parent.__b7Ran=true';
      doc.body.appendChild(script);
      return { safe, csp: doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') };
    });
    expect(isolation.safe).toBe(true);
    expect(isolation.csp).toContain("script-src 'none'");
    expect(await other.evaluate(() => (window as Window & { __b7Ran?: boolean }).__b7Ran)).toBe(false);
    const sent = page.waitForRequest(req => req.url().endsWith('/api/auth/logout'));
    await page.getByRole('button', { name: 'Menú de usuario' }).click();
    await page.getByRole('menuitem', { name: 'Cerrar Sesión' }).click();
    expect((await sent).headers()['x-requested-with']).toBe('XMLHttpRequest');
    await expect(other).toHaveURL(/\/login$/, { timeout: 2000 });
    await expect(frame).toHaveCount(0);
    await expect(other.locator('img.note-image')).toHaveCount(0);
    expect(await other.evaluate(() => (window as Window & { __b7Image?: HTMLImageElement }).__b7Image?.getAttribute('src'))).toBeNull();
    await expect(page).toHaveURL(/\/login$/, { timeout: 4500 });
    releaseLogout(); releaseImages();
    await context.unrouteAll({ behavior: 'wait' });
    await loginUI(page, next);
    await other.reload();
    await expect(other.getByPlaceholder('Añade una nota...')).toBeVisible();
    for (const tab of [page, other]) {
      await expect(tab.locator(`.note-card[data-note-id="${note.id}"]`)).toHaveCount(0);
      await expect(tab.locator('#pdf-print-frame')).toHaveCount(0);
    }
  } finally { releaseImages(); releaseLogout(); }
});
~~~

El caso de respuesta perdida hace llegar el POST al servidor con `route.fetch()` y descarta su entrega al cliente. No pretende probar aún pérdida de la cookie sucesora de una rotación inexistente: ese contrato HTTP y sus carreras SQL pertenecen a B8. La manipulación de respuestas no simula Web Locks ni BroadcastChannel: esas capacidades, el DOM, el sandbox y HTTPS son reales en Chromium. No se desactiva Secure ni se cambia Caddy; `ignoreHTTPSErrors` solo acepta la CA interna ya configurada por A.

- [ ] **Step 2: Ejecutar el rojo.** En el entorno de implementación preparado por Claude, no en el turno documental:

~~~bash
(cd frontend && npx vitest run src/hooks/__tests__/privateMedia.test.tsx src/utils/__tests__/exportHelpers.test.ts)
bash scripts/e2e.sh
~~~

Esperado: Vitest código 1 por precarga durante bootstrap y `src` conservados; e2e código 1 si una carga o iframe sobrevive al cierre, o si falla cualquiera de los contratos de coordinación. Los tests previos del navegador se ejecutan también porque el script existente no admite selección. No tolerar fallos del resto de la suite.

- [ ] **Step 3: Implementación mínima.** Crear `privateMedia.ts` completo:

~~~ts
import { authEvents, PRIVATE_SESSION_CLOSED_EVENT } from './authEvents';
const pending = new Set<HTMLImageElement>();
function stop(image: HTMLImageElement): void {
  image.onload = null;
  image.onerror = null;
  image.removeAttribute('src');
}
export function trackPrivateImage(image: HTMLImageElement): () => void {
  pending.add(image);
  return () => { pending.delete(image); stop(image); };
}
export function cancelPrivateMedia(): void {
  pending.forEach(stop);
  pending.clear();
  document.querySelectorAll<HTMLImageElement>('img[src]').forEach(image => {
    const path = new URL(image.src, window.location.origin).pathname;
    if (/^\/(?:uploads\/|note-images\/|api\/media\/)/.test(path)) stop(image);
  });
}
authEvents.addEventListener(PRIVATE_SESSION_CLOSED_EVENT, cancelPrivateMedia);
~~~

Sustituir `useProfileImage.ts` completo:

~~~ts
import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { getFullImageUrl } from '../utils/imageHelpers';
import { tokenStore } from '../services/tokenStore';
import { trackPrivateImage } from '../utils/privateMedia';
export function useProfileImage() {
  const { user, loading } = useAuth();
  const userId = user?.id;
  const [profileImageUrl, setProfileImageUrl] = useState<string | null>(null);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);
  const owner = useRef<string>();
  const active = useRef<HTMLImageElement>();
  const dispose = useRef<() => void>();
  const clear = useCallback(() => {
    dispose.current?.(); dispose.current = undefined; active.current = undefined; owner.current = undefined;
    setProfileImageUrl(null); setImageLoaded(false); setImageError(false);
  }, []);
  const loadImage = useCallback((path: string) => {
    clear();
    if (loading || !userId) return;
    const epoch = tokenStore.epoch();
    const image = new Image();
    active.current = image; owner.current = userId;
    dispose.current = trackPrivateImage(image);
    const valid = () => epoch === tokenStore.epoch() && active.current === image;
    image.onload = () => { if (valid()) { setImageLoaded(true); setImageError(false); } };
    image.onerror = () => { if (valid()) { setImageLoaded(false); setImageError(true); } };
    const url = getFullImageUrl(path);
    setProfileImageUrl(url);
    image.src = url;
  }, [clear, loading, userId]);
  useEffect(() => tokenStore.subscribeClose(clear), [clear]);
  useEffect(() => {
    if (!loading && user?.profile_image) loadImage(user.profile_image);
    else clear();
    return () => { dispose.current?.(); active.current = undefined; };
  }, [loading, user?.profile_image, loadImage, clear]);
  const refreshProfileImage = useCallback((newPath?: string) => {
    const path = newPath ?? user?.profile_image;
    if (path) loadImage(path);
  }, [user?.profile_image, loadImage]);
  return {
    profileImageUrl: !loading && owner.current === userId ? profileImageUrl : null,
    imageLoaded, imageError, setImageError, setImageLoaded, refreshProfileImage,
  };
}
~~~

En `useImageLoader.ts`, importar `tokenStore` desde `../services/tokenStore` y `trackPrivateImage` desde `../utils/privateMedia`; sustituir su efecto completo:

~~~ts
useEffect(() => {
  setError(false); setLoaded(false);
  if (!imageUrl) { setError(true); return; }
  const epoch = tokenStore.epoch();
  const img = new Image();
  const dispose = trackPrivateImage(img);
  let active = true;
  const valid = () => active && epoch === tokenStore.epoch();
  img.onload = () => { if (valid()) { setLoaded(true); setError(false); } };
  img.onerror = () => { if (valid()) { setError(true); setLoaded(false); } };
  img.src = imageUrl.startsWith('http') ? imageUrl
    : `${import.meta.env.VITE_API_URL?.replace('/api', '')}${imageUrl}`;
  return () => { active = false; dispose(); };
}, [imageUrl]);
~~~

Se retira el log redundante de fallo de imagen, sin añadir ninguno. `PrivateRoute` ya impide montar notas y grupos durante bootstrap; el perfil exterior a esa guardia queda cubierto por el hook. Las solicitudes Axios se cancelan en 7.3 y los árboles privados se desmontan al cambiar `user` a null.

En `exportHelpers.ts`, sustituir únicamente la función local `remove` de `exportAsPDF`:

~~~ts
const remove = () => {
  frame.contentDocument?.querySelectorAll('img').forEach(image => image.removeAttribute('src'));
  frame.remove();
};
~~~

Conservar el evento de cancelación, la comparación de época, la espera de carga/fallo con plazo, la confirmación de impresión incompleta y el sandbox sin scripts. No introducir `document.write`, HTML interpolado ni una autorización de imágenes inventada antes de B11.

- [ ] **Step 4: Ejecutar el verde.**

~~~bash
(cd frontend && npx vitest run src/hooks/__tests__/privateMedia.test.tsx src/utils/__tests__/exportHelpers.test.ts)
bash scripts/e2e.sh
~~~

Esperado: Vitest código 0, 2 archivos/7 casos, cinco nuevos. E2e código 0: cinco casos nuevos de B7 más todos los anteriores, incluidos los de Mailpit y el de recreación; tras este incremento son 18 Chromium y 1 `tras-recrear`. Delta backend 0/0, PG 0/0, frontend +1/+5; acumulado 53/563, 9/125 y 36/208. E2e +2 archivos/+5 casos. Registrar por separado el resultado real de cada runner, sin atribuir pruebas de navegador a Vitest.

- [ ] **Step 5: Formato y tipos.**

~~~bash
(cd frontend && npx prettier --write src/utils/privateMedia.ts src/hooks/useProfileImage.ts src/hooks/useImageLoader.ts src/hooks/__tests__/privateMedia.test.tsx src/utils/exportHelpers.ts src/utils/__tests__/exportHelpers.test.ts ../e2e/tests/sesion-coordinada.spec.ts ../e2e/tests/sesion-medios.spec.ts && npm run typecheck)
(cd frontend && npx tsc --noEmit --pretty false -p ../e2e/tsconfig.json)
~~~

Esperado: ambos comandos código 0 y ningún diagnóstico. El segundo usa el TypeScript instalado del frontend y los tipos de Playwright de `e2e/node_modules` que prepara el runner existente; `e2e/package.json` no tiene un script `typecheck`. No inventarlo ni instalar dependencias en este turno.

- [ ] **Step 6: Commit y aceptación final.**

~~~bash
git add frontend/src/utils/privateMedia.ts frontend/src/hooks/useProfileImage.ts frontend/src/hooks/useImageLoader.ts frontend/src/hooks/__tests__/privateMedia.test.tsx frontend/src/utils/exportHelpers.ts frontend/src/utils/__tests__/exportHelpers.test.ts e2e/tests/sesion-coordinada.spec.ts e2e/tests/sesion-medios.spec.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "test(sesion): prueba pestañas y cancela medios e impresión"
~~~

Esperado: un commit con esos ocho archivos. Para la aceptación de Claude sobre el archivo del candidato, los comandos reales de la cadena son:

~~~bash
bash scripts/gate.sh
bash scripts/e2e.sh
~~~

Esperado: código 0 en ambos, backend 53/563, PostgreSQL 9/125, frontend 36/208 y cinco casos e2e nuevos sin perder ninguno. `scripts/gate.sh` incluye instalaciones, lint, tipos, build, formato, cobertura, PostgreSQL y manifest; se ejecuta en el entorno preparado de aceptación, nunca en este turno sin dependencias y con Docker prohibido. Su `test:ci` backend incluye `logSinks.test.ts` y las regresiones HTTP de logout por cookie, CSRF y Bearer opcional. Si el runner común ya invoca alguno de estos comandos, no invocarlo otra vez. Guardar evidencia con el hash que se revisa. No hacer push; pedir el OK de Nix sobre el candidato revisado antes de entrar en lavado.

No queda una espera de A4: los cinco casos de navegador anteriores son parte bloqueante de B7. Sigue pendiente, deliberadamente, el extremo servidor de B8: sesiones persistidas, digests, rotación atómica, tolerancia y replay, revocación concurrente y sustitución de la blacklist. Su entrada exige pruebas HTTP con `testDb` y repetir la aceptación sobre el nuevo cambio, sin reinterpretar los dobles de 409 de B7 como prueba SQL. La cookie de medios y el rechazo de estáticos siguen en B11/B12.


## Incremento 8. Sesiones persistidas y rotación de refresh

**Base, rama y aceptación:** `lavado-b/08-sesiones`, desde `lavado` con A11 (107cbfc o posterior) y B7 integrados. El coordinador entrega el hash exacto al iniciar la construcción; comprobarlo con `git rev-parse lavado` antes de `git switch -c lavado-b/08-sesiones lavado`. La referencia documental es `a1995d8d653d7017d8eb2ace5eb4044a2e9dfe33`, no la futura base de implementación. Entrada en lavado solo después del gate sobre `git archive`, revisión de Claude y OK de Nix. No push. Si entra A, incorporar lavado mediante merge, sin rebase. Node 24, bcrypt 6, Vite y Vitest de A están disponibles. Este turno solo escribe el plan: no instala dependencias ni ejecuta pruebas.

**Goal:** B-M2, acceso de diez minutos, sesión de siete días absolutos, renovación opaca de 256 bits con SHA-256, revocación consultada en cada petición y cambio de contraseña que revoca conjuntamente. Una familia es una sesión; nunca se entrega el sucesor al portador del digest consumido. En los primeros 5000 ms desde el consumo, inclusive, devolver 409 `REFRESH_CONFLICT`, sin token ni Set-Cookie. Después, confirmar la revocación y devolver 401. El tiempo se toma después de adquirir los bloqueos, mediante una función inyectable. No usar esperas reales para demostrar carreras.

**Interfaces y límites:** A2 entrega runner, lock asesor, ledger, manifiesto y `testDb`; A9 entrega `scripts/gate.sh`, `scripts/e2e.sh`, Caddy HTTPS y helpers de Playwright. B-M2 ocupa `006_sesiones_persistidas.sql`, después de 005. No editar migraciones aplicadas ni el manifiesto de 000 a 003. Reservar `auth_reset_digests`, pero B9 implementa emisión, consumo condicional, invalidación de hermanos y limpieza de reset; hasta entonces se conserva el controlador histórico, con sus filas invalidadas al cambiar contraseña. Este incremento intermedio no es desplegable por separado. B11 consume el JWT de propósito media y su cookie, sin adelantar aquí las rutas privadas de imágenes. B15 debe actualizar `sessionHttp.test.ts` al aplicar la comprobación de origen exacto.

**Producción:** decisión `a5_single_deployment_2026_12_16`: 006 solo se ejecuta dentro del único corte al terminar B, con escrituras paradas, API anterior detenida, trabajos drenados y copia consistente previa de PostgreSQL y uploads. Invalida los tokens heredados, no los convierte. No retirar todavía las tablas antiguas ni su función: B9 y B15 eliminan sus consumidores antes de retirarlas. La recuperación de 8.1 completa `docs/despliegue.md` de A11; requiere el arreglo de adopción tras pg_dump/pg_restore de `75164fe`, integrado o contenido en la base. No se toca producción al construir esta rama.

**Recuentos:** referencia anterior a B7: backend 54 suites/572 casos, PG 9/125, frontend 31 archivos/164 casos, navegador 13 Chromium + 1 tras-recrear. Registrar los recuentos reales de B7 integrado como B7-B, B7-P, B7-F y B7-E. Los deltas de cada tarea se suman a ellos, sin sustituirlos por los números antiguos del plan B7. Se conservan todos los casos previos y los nombres históricos, aunque su aserción SQL pase de blacklist a sesión. Cada rojo y verde se ejecuta una vez sobre su árbol correspondiente; registrar el resultado con el commit. El gate completo se ejecuta una vez sobre el candidato y una vez sobre el merge final; no volver a ejecutar pruebas sobre un commit inalterado. Los resultados de abajo son expectativas futuras, no resultados obtenidos en este turno.

Frontend usa `mockReset: true`: toda implementación de un mock se instala en `beforeEach` o dentro del test. Las carreras SQL usan PostgreSQL real, sin doblar BEGIN, COMMIT, ROLLBACK ni las consultas transaccionales. Los dobles de controladores prueban únicamente traducción HTTP. No añadir logs dinámicos ni ampliar `safe` en `logSinks.test.ts`; las nuevas llamadas de log son literales. Nunca registrar `error.message`, conforme a `b2m_log_clash_closed_category_2026_12_08`.

### Task 8.1: B-M2 y recuperación con volúmenes limpios

**Files:** crear `backend/migrations/006_sesiones_persistidas.sql` y `backend/src/__tests__/pg/sessionMigration.test.ts`; modificar `backend/src/__tests__/pg/sharingMigration.test.ts` y completar `docs/despliegue.md` después de integrar A11.

**Interfaces:** Consumes: 000 a 005, `runMigrations`, `createEmptyDb`, `applyHistorically`, `migrationsWith` y procedimiento A11. Produces: sesiones, linaje de digests y reserva de reset, fechas `timestamptz`, invalidación heredada y recuperación que libera el nombre `olympus-scribe` conservando una copia verificable del estado fallido.

- [ ] **Step 1: Rojo.** Crear `sessionMigration.test.ts`:

~~~ts
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { createEmptyDb, applyHistorically, migrationsWith, EmptyDb,
  MIGRATIONS_DIR, MANIFEST_PATH } from '../helpers/testDb';
import { runMigrations } from '../../migrator/runner';
let db: EmptyDb, pool: Pool, dir: string, user: string;
const options = () => ({ connection: db.connection, migrationsDir: MIGRATIONS_DIR, manifestPath: MANIFEST_PATH });
beforeEach(async () => {
  db = await createEmptyDb(); pool = new Pool(db.connection);
  await applyHistorically(db.connection);
  dir = migrationsWith({});
  for (const file of fs.readdirSync(dir)) {
    if (file.endsWith('.sql') && file.slice(0, 3) > '005') { fs.unlinkSync(path.join(dir, file)); }
  }
  await runMigrations({ ...options(), migrationsDir: dir });
  user = (await pool.query("INSERT INTO users(username,email,password) VALUES('Sesion','sesion@example.test','hash') RETURNING id")).rows[0].id;
  for (const table of ['refresh_tokens', 'revoked_tokens', 'password_reset_tokens']) {
    await pool.query(`INSERT INTO ${table}(user_id,token,expires_at) VALUES($1,'sintetico',NOW()+interval '1 day')`, [user]);
  }
});
afterEach(async () => { await pool.end(); await db.drop(); fs.rmSync(dir, { recursive: true, force: true }); });
it('adopta el histórico y anota 006 una sola vez', async () => {
  await runMigrations(options()); await runMigrations(options());
  expect((await pool.query("SELECT count(*)::int n FROM schema_migrations WHERE version='006'")).rows[0].n).toBe(1);
  expect((await pool.query('SELECT auth_version FROM users')).rows).toEqual([{ auth_version: 1 }]);
  expect((await pool.query('SELECT * FROM auth_reset_digests')).rows).toEqual([]);
});
it('invalida todos los secretos heredados sin crear sesiones', async () => {
  await runMigrations(options());
  for (const table of ['refresh_tokens', 'revoked_tokens', 'password_reset_tokens', 'auth_sessions']) {
    expect((await pool.query(`SELECT count(*)::int n FROM ${table}`)).rows[0].n).toBe(0);
  }
});
it('un fallo antes de confirmar conserva datos y no anota 006', async () => {
  await expect(runMigrations({ ...options(), beforeCommit: async (_step, client) => {
    const found = await client.query("SELECT to_regclass('auth_sessions') t");
    if (found.rows[0].t) { throw new Error('corte_sintetico'); }
  } })).rejects.toThrow();
  expect((await pool.query("SELECT to_regclass('auth_sessions') t")).rows[0].t).toBeNull();
  expect((await pool.query("SELECT count(*)::int n FROM schema_migrations WHERE version='006'")).rows[0].n).toBe(0);
  expect((await pool.query('SELECT count(*)::int n FROM refresh_tokens')).rows[0].n).toBe(1);
  await runMigrations(options());
});
it('usa timestamptz y rechaza digest que no sea SHA-256 hexadecimal', async () => {
  await runMigrations(options());
  const columns = await pool.query("SELECT data_type FROM information_schema.columns WHERE table_name LIKE 'auth_%' AND column_name IN ('created_at','expires_at','consumed_at','revoked_at','used_at','invalidated_at')");
  expect(columns.rows.length).toBeGreaterThan(7);
  expect(columns.rows.every(r => r.data_type === 'timestamp with time zone')).toBe(true);
  await expect(pool.query("INSERT INTO auth_reset_digests(digest,user_id,expires_at) VALUES('secreto',$1,NOW())", [user])).rejects.toMatchObject({ code: '23514' });
});
it('instala 006 también en una base vacía', async () => {
  const empty = await createEmptyDb();
  try {
    await runMigrations({ ...options(), connection: empty.connection });
    const p = new Pool(empty.connection);
    try { expect((await p.query("SELECT version FROM schema_migrations ORDER BY version")).rows.map(r => r.version)).toEqual(['000','001','002','003','004','005','006']); }
    finally { await p.end(); }
  } finally { await empty.drop(); }
});
it('dos runners serializan 006 sin duplicar el ledger', async () => {
  await Promise.all([runMigrations(options()), runMigrations(options())]);
  expect((await pool.query("SELECT count(*)::int n FROM schema_migrations WHERE version='006'")).rows[0].n).toBe(1);
});
~~~

- [ ] **Step 2: Ejecutar el rojo.**

~~~bash
(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/sessionMigration.test.ts)
~~~

Esperado: código 1; falla la presencia de 006/tablas/columna y la invalidación. No aceptar falta de PostgreSQL como rojo funcional. Para la parte documental, `rg -q 'B8: liberar el proyecto tras un corte fallido' docs/despliegue.md` devuelve 1 sobre A11.

- [ ] **Step 3: Implementación mínima.** Crear 006; el runner aporta la transacción y su lock asesor, igual que para 004 y 005:

~~~sql
LOCK TABLE users, refresh_tokens, revoked_tokens, password_reset_tokens IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_version integer NOT NULL DEFAULT 1 CHECK (auth_version > 0);
CREATE TABLE IF NOT EXISTS auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  auth_version integer NOT NULL CHECK (auth_version > 0),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '168 hours'),
  UNIQUE (id, expires_at)
);
CREATE INDEX IF NOT EXISTS auth_sessions_user ON auth_sessions(user_id, id);
CREATE INDEX IF NOT EXISTS auth_sessions_expiry ON auth_sessions(expires_at, id);
CREATE TABLE IF NOT EXISTS auth_refresh_digests (
  digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
  session_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  consumed_at timestamptz,
  successor_digest text,
  UNIQUE (digest, session_id),
  FOREIGN KEY (session_id, expires_at) REFERENCES auth_sessions(id, expires_at) ON DELETE CASCADE,
  FOREIGN KEY (successor_digest, session_id) REFERENCES auth_refresh_digests(digest, session_id) DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX IF NOT EXISTS auth_refresh_current ON auth_refresh_digests(session_id) WHERE consumed_at IS NULL;
CREATE INDEX IF NOT EXISTS auth_refresh_expiry ON auth_refresh_digests(expires_at, digest);
CREATE TABLE IF NOT EXISTS auth_reset_digests (
  digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  invalidated_at timestamptz
);
CREATE INDEX IF NOT EXISTS auth_reset_user ON auth_reset_digests(user_id);
DELETE FROM refresh_tokens;
DELETE FROM revoked_tokens;
DELETE FROM password_reset_tokens;
~~~

En `sharingMigration.test.ts`, en «base vacía y antigua convergen e incluyen 005», sustituir únicamente la expectativa del ledger por:

~~~ts
.toEqual(['000','001','002','003','004','005','006']);
~~~

El caso conserva su nombre y comprobación de convergencia; no se elimina ni se duplica.

En `docs/despliegue.md`, sustituir el párrafo de «Restauración en volúmenes limpios» que deja pendiente liberar el proyecto por «Si quedan volúmenes del corte fallido, ejecutar primero B8: liberar el proyecto tras un corte fallido. No restaurar sobre ellos». Añadir antes de esa sección este texto completo. Es un procedimiento futuro de producción, no órdenes para este turno ni para el gate:

~~~markdown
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

```bash
docker compose -p olympus-scribe exec -T postgres sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
BEGIN;
LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE;
UPDATE users SET auth_version=auth_version+1;
UPDATE auth_sessions SET revoked_at=COALESCE(revoked_at,NOW());
UPDATE auth_reset_digests SET invalidated_at=COALESCE(invalidated_at,NOW());
DELETE FROM password_reset_tokens;
DELETE FROM refresh_tokens;
DELETE FROM revoked_tokens;
COMMIT;
SQL
```

Este SQL corresponde al esquema de B8 a B14; B15 lo ajustará al retirar tablas antiguas. Si la copia es anterior a 006, ejecutar primero las migraciones del B corregido con la API detenida y después el mismo SQL. Esperado: transacción confirmada sin exponer filas. Si ya se habían reabierto escrituras, se pierden los cambios posteriores a la copia y Nix reconcilia revocaciones, bajas y transferencias antes de reabrir. La aceptación de esta documentación no autoriza ejecutar el corte ni crear usuarios sintéticos en producción.
~~~

- [ ] **Step 4: Ejecutar el verde.**

~~~bash
(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/sessionMigration.test.ts src/__tests__/pg/sharingMigration.test.ts && npm run migrate:manifest:check)
rg -q 'B8: liberar el proyecto tras un corte fallido' docs/despliegue.md
~~~

Esperado: código 0, seis casos nuevos y todos los casos previos de sharingMigration pasados, manifiesto de baseline sin cambios y marcador documental presente. Delta relativo a B7: backend 0/0, PG +1/+6, frontend 0/0, navegador 0. No afirma haber ensayado producción; la restauración completa sigue en el ensayo final de B15.

- [ ] **Step 5: Formato y tipos.**

~~~bash
(cd backend && npx prettier --write src/__tests__/pg/sessionMigration.test.ts src/__tests__/pg/sharingMigration.test.ts && npm run typecheck)
git diff --check
~~~

Esperado: código 0; SQL y Markdown se revisan con `git diff --check`, sin plugin SQL ni formateador de Markdown nuevo.

- [ ] **Step 6: Commit.**

~~~bash
git add backend/migrations/006_sesiones_persistidas.sql backend/src/__tests__/pg/sessionMigration.test.ts backend/src/__tests__/pg/sharingMigration.test.ts docs/despliegue.md
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(seguridad): crea sesiones persistidas y documenta su recuperación"
~~~

Esperado: un commit con esos cuatro archivos y resultado PG registrado en la entrega.

### Task 8.2: Contrato criptográfico y cookies por propósito

**Files:** crear `backend/src/services/sessionCredentials.ts` y `backend/src/__tests__/sessionCredentials.test.ts`.

**Interfaces:** Consumes: `JWT_SECRET` de A y `jsonwebtoken`, `crypto`, Express. Produces: JWT HS256 con issuer, audience, propósito, usuario, sesión, versión, exp e id único; renovación opaca; cookies Secure incluso en integración, sin Domain, rutas `/api/auth` y `/api/media`. El acceso dura como máximo 600 s y media 300 s, ambos acotados por la sesión.

- [ ] **Step 1: Rojo.** Crear el test completo:

~~~ts
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import { mint, readAccess, digest, opaque, setSessionCookies, clearSessionCookies } from '../services/sessionCredentials';
import { Response } from 'express';
const now = new Date('2026-12-16T12:00:00Z');
const session = { id: randomUUID(), user_id: randomUUID(), auth_version: 3, expires_at: new Date(now.getTime()+604800000) };
it('limita acceso a diez minutos y medios a cinco', () => {
  const a = mint(session, now, 'access'), m = mint(session, now, 'media');
  expect(readAccess(a, now)).toMatchObject({ id: session.user_id, sid: session.id, ver: 3, purpose: 'access' });
  const access = jwt.decode(a) as jwt.JwtPayload, media = jwt.decode(m) as jwt.JwtPayload;
  expect(access.exp! - access.iat!).toBe(600); expect(media.exp! - media.iat!).toBe(300);
  expect(access.jti).not.toBe((jwt.decode(mint(session, now, 'access')) as jwt.JwtPayload).jti);
});
it.each(['issuer','audience','algorithm','purpose','legacy'] as const)('rechaza contrato %s', field => {
  const claims: Record<string, unknown> = { id: session.user_id, sid: session.id, ver: 3, purpose: 'access', iat: now.getTime()/1000, exp: now.getTime()/1000+600 };
  if (field === 'purpose') { claims.purpose='media'; }
  if (field === 'legacy') { delete claims.sid; delete claims.ver; delete claims.purpose; }
  const token = jwt.sign(claims, process.env.JWT_SECRET!, {
    issuer: field === 'issuer' ? 'otro' : 'olympus-scribe',
    audience: field === 'audience' ? 'otro' : 'olympus-api',
    algorithm: field === 'algorithm' ? 'HS384' : 'HS256',
  });
  expect(() => readAccess(token, now)).toThrow();
});
it('rechaza media como acceso y acceso vencido', () => {
  expect(() => readAccess(mint(session, now, 'media'), now)).toThrow();
  expect(() => readAccess(mint(session, now, 'access'), new Date(now.getTime()+600000))).toThrow();
});
it('no prolonga la fecha absoluta ni acepta exp ausente', () => {
  const end = new Date(session.expires_at.getTime()-2000);
  expect((jwt.decode(mint(session, end, 'access')) as jwt.JwtPayload).exp).toBe(session.expires_at.getTime()/1000);
  const token = jwt.sign({ id: session.user_id, sid: session.id, ver: 3, purpose: 'access' }, process.env.JWT_SECRET!, { issuer: 'olympus-scribe', audience: 'olympus-api' });
  expect(() => readAccess(token, now)).toThrow();
});
it('genera 256 bits y solo un digest de 64 hexadecimales', () => {
  const a = opaque(), b = opaque();
  expect(Buffer.from(a, 'base64url')).toHaveLength(32); expect(a).not.toBe(b);
  expect(digest(a)).toMatch(/^[a-f0-9]{64}$/); expect(digest(a)).not.toContain(a);
});
it('emite y borra ambas cookies con atributos y rutas exactas', () => {
  const res = { cookie: jest.fn(), clearCookie: jest.fn() } as unknown as Response;
  setSessionCookies(res, 'opaco', 'media', session.expires_at, now);
  expect(res.cookie).toHaveBeenNthCalledWith(1, 'refresh_token', 'opaco', { httpOnly: true, secure: true, sameSite: 'strict', path: '/api/auth', expires: session.expires_at });
  expect(res.cookie).toHaveBeenNthCalledWith(2, 'media_token', 'media', { httpOnly: true, secure: true, sameSite: 'strict', path: '/api/media', expires: new Date(now.getTime()+300000) });
  clearSessionCookies(res);
  expect(res.clearCookie).toHaveBeenCalledWith('refresh_token', { httpOnly: true, secure: true, sameSite: 'strict', path: '/api/auth' });
  expect(res.clearCookie).toHaveBeenCalledWith('media_token', { httpOnly: true, secure: true, sameSite: 'strict', path: '/api/media' });
});
~~~

- [ ] **Step 2: Ejecutar el rojo.**

~~~bash
(cd backend && npm test -- --runInBand --runTestsByPath src/__tests__/sessionCredentials.test.ts)
~~~

Esperado: código 1 por módulo ausente. Tras crear exports, los diez casos deben comprobar contratos, no errores de compilación.

- [ ] **Step 3: Implementación mínima.** Crear `sessionCredentials.ts`:

~~~ts
import { createHash, randomBytes, randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import { CookieOptions, Response } from 'express';
import { UnauthorizedError } from '../errors/AppError';
export const sessionClock = { now: (): Date => new Date() };
export interface SessionIdentity { id: string; user_id: string; auth_version: number; expires_at: Date; }
export interface AccessClaims { id: string; sid: string; ver: number; purpose: 'access'; }
export const opaque = (): string => randomBytes(32).toString('base64url');
export const digest = (token: string): string => createHash('sha256').update(token).digest('hex');
export function mint(s: SessionIdentity, now: Date, purpose: 'access' | 'media'): string {
  const iat = Math.floor(now.getTime()/1000);
  const exp = Math.min(iat + (purpose === 'access' ? 600 : 300), Math.floor(s.expires_at.getTime()/1000));
  return jwt.sign({ id: s.user_id, sid: s.id, ver: s.auth_version, purpose, iat, exp }, process.env.JWT_SECRET!, {
    algorithm: 'HS256', issuer: 'olympus-scribe', audience: purpose === 'access' ? 'olympus-api' : 'olympus-media', jwtid: randomUUID(),
  });
}
export function readAccess(token: string, now: Date = sessionClock.now()): AccessClaims {
  const p = jwt.verify(token, process.env.JWT_SECRET!, { algorithms: ['HS256'], issuer: 'olympus-scribe', audience: 'olympus-api', clockTimestamp: Math.floor(now.getTime()/1000) });
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (typeof p === 'string' || p.purpose !== 'access' || !uuid.test(p.id) || !uuid.test(p.sid) || !Number.isSafeInteger(p.ver) || p.ver < 1 || typeof p.exp !== 'number' || typeof p.iat !== 'number' || p.exp-p.iat > 600) {
    throw new UnauthorizedError('Token inválido', 'INVALID_TOKEN');
  }
  return { id: p.id, sid: p.sid, ver: p.ver, purpose: 'access' };
}
const options = (path: string): CookieOptions => ({ httpOnly: true, secure: true, sameSite: 'strict', path });
export function setSessionCookies(res: Response, refresh: string, media: string, expires: Date, now: Date): void {
  res.cookie('refresh_token', refresh, { ...options('/api/auth'), expires });
  res.cookie('media_token', media, { ...options('/api/media'), expires: new Date(Math.min(expires.getTime(), now.getTime()+300000)) });
}
export function clearSessionCookies(res: Response): void {
  res.clearCookie('refresh_token', options('/api/auth'));
  res.clearCookie('media_token', options('/api/media'));
}
~~~

- [ ] **Step 4: Ejecutar el verde.**

~~~bash
(cd backend && npm test -- --runInBand --runTestsByPath src/__tests__/sessionCredentials.test.ts)
~~~

Esperado: código 0, diez casos. Delta de tarea backend +1/+10, PG 0/0, frontend 0/0, navegador 0. Acumulado sobre B7: backend +1/+10, PG +1/+6.

- [ ] **Step 5: Formato y tipos.**

~~~bash
(cd backend && npx prettier --write src/services/sessionCredentials.ts src/__tests__/sessionCredentials.test.ts && npm run typecheck)
~~~

Esperado: código 0, sin diagnósticos.

- [ ] **Step 6: Commit.**

~~~bash
git add backend/src/services/sessionCredentials.ts backend/src/__tests__/sessionCredentials.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(seguridad): separa credenciales y fija cookies seguras"
~~~

Esperado: commit de dos archivos con diez casos registrados.

### Task 8.3: Repositorio transaccional, carreras y revocación conjunta

**Files:** crear `backend/src/services/sessions.ts` y `backend/src/__tests__/pg/sessions.test.ts`.

**Interfaces:** Consumes: 006, credenciales 8.2, Pool de pg y reloj `() => Date`. Produces: `createSessionService` y singleton `sessions`, login, refresh, logout por dos credenciales opcionales, autorización actual y cambio de cuenta. Orden de bloqueo: usuarios por id, sesiones por id, digest. Login compara bcrypt dentro del bloqueo del usuario; cambiar contraseña también lo hace dentro, sin ventana entre comprobación y escritura. Logout puede identificar dos usuarios distintos y los ordena antes de bloquear sesiones. Los errores SQL inesperados se convierten en 503; un 23505 sigue llegando al adaptador como conflicto de identidad.

- [ ] **Step 1: Rojo.** Crear `sessions.test.ts` completo. Los triggers de fallo y los bloqueos son reales; el reloj controla vencimiento, no la sincronización del scheduler:

~~~ts
import bcrypt from 'bcrypt';
import { createTestDb, TestDb } from '../helpers/testDb';
import { createSessionService } from '../../services/sessions';
import { digest, readAccess } from '../../services/sessionCredentials';
let db: TestDb, svc: ReturnType<typeof createSessionService>, now: Date, id: string;
const password = ' Clave123 ';
beforeAll(async () => { db = await createTestDb(); });
beforeEach(async () => {
  await db.pool.query('TRUNCATE users CASCADE');
  now = new Date('2026-12-16T12:00:00Z'); svc = createSessionService(db.pool, () => now);
  id = (await db.pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3) RETURNING id', ['Ana','ana@example.test',await bcrypt.hash(password, 4)])).rows[0].id;
});
afterEach(async () => {
  await db.pool.query('DROP TRIGGER IF EXISTS fail_refresh ON auth_refresh_digests; DROP FUNCTION IF EXISTS fail_refresh(); DROP TRIGGER IF EXISTS fail_password ON auth_sessions; DROP FUNCTION IF EXISTS fail_password()');
});
afterAll(async () => { await db.drop(); });
const login = () => svc.login(' ANA@example.test ', password);
async function blocked(n: number) {
  const end = Date.now()+5000;
  while (Date.now()<end) {
    const r = await db.pool.query("SELECT count(*)::int n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'");
    if (r.rows[0].n >= n) { return; }
  }
  throw new Error('no_se_observo_el_bloqueo');
}
async function race<T>(work: () => Promise<T>): Promise<T> {
  const c = await db.pool.connect();
  try {
    await c.query('BEGIN'); await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [id]);
    const result = work();
    try { await blocked(2); } finally { await c.query('COMMIT'); }
    return await result;
  } finally { c.release(); }
}
it('login conserva contraseña literal, normaliza identidad y guarda solo digests', async () => {
  const a = await login(), b = await login();
  expect(a.refresh).not.toBe(b.refresh); expect(a.token).not.toBe(b.token);
  const rows = (await db.pool.query('SELECT * FROM auth_refresh_digests')).rows;
  expect(rows).toHaveLength(2); expect(rows.map(r => r.digest)).toContain(digest(a.refresh));
  expect(JSON.stringify(rows)).not.toContain(a.refresh);
  expect((await db.pool.query('SELECT count(*)::int n FROM refresh_tokens')).rows[0].n).toBe(0);
  await expect(svc.login('ana@example.test', password.trim())).rejects.toMatchObject({ statusCode: 401 });
});
it('rota, conserva el consumido y enlaza su sucesor en la misma familia', async () => {
  const a = await login(), b = await svc.rotate(a.refresh);
  expect(b.refresh).not.toBe(a.refresh); expect(b.sessionId).toBe(a.sessionId);
  expect(b.expiresAt).toEqual(a.expiresAt);
  const old = (await db.pool.query('SELECT * FROM auth_refresh_digests WHERE digest=$1', [digest(a.refresh)])).rows[0];
  expect(old.consumed_at).toEqual(now); expect(old.successor_digest).toBe(digest(b.refresh));
});
it.each([0,4999,5000])('repetición a %i ms: conflicto sin sucesor ni revocación', async elapsed => {
  const a = await login(); await svc.rotate(a.refresh); now = new Date(now.getTime()+elapsed);
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 409, code: 'REFRESH_CONFLICT' });
  expect((await db.pool.query('SELECT count(*)::int n FROM auth_refresh_digests')).rows[0].n).toBe(2);
  expect((await db.pool.query('SELECT revoked_at FROM auth_sessions')).rows[0].revoked_at).toBeNull();
});
it('a 5001 ms confirma revocación aunque la respuesta sea un error', async () => {
  const a = await login(), b = await svc.rotate(a.refresh); now = new Date(now.getTime()+5001);
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 401 });
  await expect(svc.rotate(b.refresh)).rejects.toMatchObject({ statusCode: 401 });
  await expect(svc.authorize(readAccess(b.token, now))).rejects.toMatchObject({ statusCode: 401 });
  expect((await db.pool.query('SELECT revoked_at FROM auth_sessions')).rows[0].revoked_at).toEqual(now);
});
it('dos renovaciones bloqueadas producen un éxito y un conflicto', async () => {
  const a = await login();
  const results = await race(() => Promise.allSettled([svc.rotate(a.refresh),svc.rotate(a.refresh)]));
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.find(r => r.status === 'rejected')).toMatchObject({ reason: { code: 'REFRESH_CONFLICT' } });
  expect((await db.pool.query('SELECT count(*)::int n FROM auth_refresh_digests WHERE consumed_at IS NULL')).rows[0].n).toBe(1);
});
it('un error SQL revierte consumo y sucesor', async () => {
  const a = await login();
  await db.pool.query("CREATE FUNCTION fail_refresh() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo_sintetico'; END $$; CREATE TRIGGER fail_refresh BEFORE INSERT ON auth_refresh_digests FOR EACH ROW EXECUTE FUNCTION fail_refresh()");
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 503 });
  const r = (await db.pool.query('SELECT consumed_at,successor_digest FROM auth_refresh_digests')).rows;
  expect(r).toEqual([{ consumed_at: null, successor_digest: null }]);
  await db.pool.query('DROP TRIGGER fail_refresh ON auth_refresh_digests; DROP FUNCTION fail_refresh()');
  await expect(svc.rotate(a.refresh)).resolves.toHaveProperty('token');
});
it('la respuesta perdida no convierte la tolerancia en acceso permanente', async () => {
  const a = await login(); await svc.rotate(a.refresh);
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ code: 'REFRESH_CONFLICT' });
  now = new Date(now.getTime()+5001);
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 401 });
});
it('siete días absolutos: la última rotación no amplía la sesión', async () => {
  const a = await login(); now = new Date(a.expiresAt.getTime()-1000);
  const b = await svc.rotate(a.refresh); expect(b.expiresAt).toEqual(a.expiresAt);
  now = a.expiresAt;
  await expect(svc.rotate(b.refresh)).rejects.toMatchObject({ statusCode: 401 });
  await expect(svc.authorize({ id, sid: a.sessionId, ver: 1, purpose: 'access' })).rejects.toMatchObject({ statusCode: 401 });
});
it('logout reconoce el digest consumido y el Bearer de otra sesión', async () => {
  const a = await login(), b = await svc.rotate(a.refresh), c = await login();
  await svc.logout(a.refresh,c.token);
  await expect(svc.rotate(b.refresh)).rejects.toMatchObject({ statusCode: 401 });
  await expect(svc.authorize(readAccess(c.token,now))).rejects.toMatchObject({ statusCode: 401 });
  expect((await db.pool.query('SELECT count(*)::int n FROM revoked_tokens')).rows[0].n).toBe(0);
});
it('un Bearer inválido no impide logout con cookie', async () => {
  const a = await login(); await svc.logout(a.refresh,'invalido');
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 401 });
});
it('logout y rotación serializados nunca dejan acceso utilizable', async () => {
  const a = await login();
  const results = await race(() => Promise.allSettled([svc.rotate(a.refresh),svc.logout(a.refresh)] as const));
  expect(results[1].status).toBe('fulfilled');
  if (results[0].status === 'fulfilled') { await expect(svc.authorize(readAccess(results[0].value!.token,now))).rejects.toMatchObject({ statusCode: 401 }); }
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 401 });
});
it('cambiar contraseña revoca sesiones, resets reservados y resets heredados', async () => {
  const a = await login(), b = await login();
  await db.pool.query("INSERT INTO auth_reset_digests(digest,user_id,expires_at) VALUES($1,$2,$3)",[digest('reset'),id,a.expiresAt]);
  await db.pool.query("INSERT INTO password_reset_tokens(user_id,token,expires_at) VALUES($1,'reset',NOW()+interval '1 hour')",[id]);
  await svc.updateAccount(readAccess(a.token,now),{ currentPassword: password, newPassword: 'Nueva123' });
  await expect(svc.authorize(readAccess(b.token,now))).rejects.toMatchObject({ statusCode: 401 });
  expect((await db.pool.query('SELECT auth_version FROM users')).rows[0].auth_version).toBe(2);
  expect((await db.pool.query('SELECT invalidated_at FROM auth_reset_digests')).rows[0].invalidated_at).toEqual(now);
  expect((await db.pool.query('SELECT count(*)::int n FROM password_reset_tokens')).rows[0].n).toBe(0);
});
it('login concurrente al cambio no sobrevive con la contraseña antigua', async () => {
  const a = await login();
  const r = await race(() => Promise.allSettled([login(),svc.updateAccount(readAccess(a.token,now),{ currentPassword: password, newPassword: 'Nueva123' })] as const));
  expect(r[1].status).toBe('fulfilled');
  if (r[0].status === 'fulfilled') { await expect(svc.authorize(readAccess(r[0].value.token,now))).rejects.toMatchObject({ statusCode: 401 }); }
  await expect(login()).rejects.toMatchObject({ statusCode: 401 });
  await expect(svc.login('ana@example.test','Nueva123')).resolves.toHaveProperty('token');
});
it('refresh frente a cambio de contraseña no deja un sucesor autorizado', async () => {
  const a = await login();
  const r = await race(() => Promise.allSettled([svc.rotate(a.refresh),svc.updateAccount(readAccess(a.token,now),{currentPassword:password,newPassword:'Nueva123'})] as const));
  expect(r[1].status).toBe('fulfilled');
  if(r[0].status==='fulfilled') { await expect(svc.authorize(readAccess(r[0].value.token,now))).rejects.toMatchObject({statusCode:401}); }
  await expect(svc.rotate(a.refresh)).rejects.toMatchObject({statusCode:401});
});
it('el fallo del cambio de contraseña revierte versión y revocaciones', async () => {
  const a = await login();
  await db.pool.query("CREATE FUNCTION fail_password() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo_sintetico'; END $$; CREATE TRIGGER fail_password BEFORE UPDATE ON auth_sessions FOR EACH ROW EXECUTE FUNCTION fail_password()");
  await expect(svc.updateAccount(readAccess(a.token,now),{ currentPassword: password, newPassword: 'Nueva123' })).rejects.toMatchObject({ statusCode: 503 });
  expect((await db.pool.query('SELECT auth_version FROM users')).rows[0].auth_version).toBe(1);
  await expect(svc.authorize(readAccess(a.token,now))).resolves.toHaveProperty('id',id);
});
it('solo identidad no revoca y una petición con versión antigua no cambia contraseña', async () => {
  const a = await login();
  const changed = await svc.updateAccount(readAccess(a.token,now),{ currentPassword: password, username: 'Nueva' });
  expect(changed.user.username).toBe('Nueva'); expect(changed.reloginRequired).toBe(false);
  await svc.updateAccount(readAccess(a.token,now),{ currentPassword: password, newPassword: 'Nueva123' });
  await expect(svc.updateAccount(readAccess(a.token,now),{ currentPassword: 'Nueva123', newPassword: 'Otra123' })).rejects.toMatchObject({ statusCode: 401 });
});
~~~

- [ ] **Step 2: Ejecutar el rojo.**

~~~bash
(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/sessions.test.ts)
~~~

Esperado: código 1 por módulo ausente. Después de crear exports, no aceptar una transacción doblada ni error de harness como evidencia de las carreras.

- [ ] **Step 3: Implementación mínima.** Crear `sessions.ts` completo:

~~~ts
import bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { Pool, PoolClient } from 'pg';
import { pool } from '../database';
import { AppError, ConflictError, NotFoundError, UnauthorizedError, ServiceUnavailableError } from '../errors/AppError';
import { AccessClaims, SessionIdentity, digest, opaque, mint, readAccess, sessionClock } from './sessionCredentials';
interface UserRow { id: string; username: string; email: string; password: string; auth_version: number; profile_image: string | null; created_at: Date; }
interface SessionRow extends SessionIdentity { revoked_at: Date | null; }
interface RefreshRow { digest: string; session_id: string; expires_at: Date; consumed_at: Date | null; }
export interface AccountChange { username?: string; email?: string; currentPassword: string; newPassword?: string; }
const denied = () => new UnauthorizedError('Sesión no válida', 'SESSION_REVOKED');
export function createSessionService(db: Pool, clock: () => Date = () => sessionClock.now()) {
  async function database<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); }
    catch (error) {
      if (error instanceof AppError || (error as { code?: string })?.code === '23505') { throw error; }
      throw new ServiceUnavailableError('Servicio temporalmente no disponible', 'AUTH_UNAVAILABLE');
    }
  }
  async function tx<T>(work: (c: PoolClient) => Promise<T>): Promise<T> {
    return database(async () => {
      const c = await db.connect();
      try {
        await c.query('BEGIN');
        const result = await work(c);
        await c.query('COMMIT'); return result;
      } catch (error) { await c.query('ROLLBACK'); throw error; }
      finally { c.release(); }
    });
  }
  const publicUser = (u: UserRow) => ({ id: u.id, username: u.username, email: u.email, profile_image: u.profile_image, created_at: u.created_at });
  function valid(s: SessionRow | undefined, u: UserRow | undefined, now: Date): s is SessionRow {
    return Boolean(s && u && !s.revoked_at && s.expires_at > now && s.auth_version === u.auth_version);
  }
  async function grant(c: PoolClient, u: UserRow, s: SessionRow, refresh: string, now: Date) {
    const settings = (await c.query('SELECT theme, notifications_enabled, language FROM settings WHERE user_id = $1',[u.id])).rows[0] || { theme: 'dark', notifications_enabled: true, language: 'es' };
    return { token: mint(s,now,'access'), media: mint(s,now,'media'), refresh, expiresAt: s.expires_at, issuedAt: now, sessionId: s.id, user: publicUser(u), settings };
  }
  async function locate(c: PoolClient, raw: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(raw)) { return undefined; }
    return (await c.query<{ user_id: string; session_id: string }>('SELECT s.user_id,r.session_id FROM auth_refresh_digests r JOIN auth_sessions s ON s.id=r.session_id WHERE r.digest=$1',[digest(raw)])).rows[0];
  }
  const service = {
    login: async (email: string, password: string) => tx(async c => {
      const u = (await c.query<UserRow>('SELECT * FROM users WHERE email_key = lower(btrim($1)) FOR UPDATE',[email])).rows[0];
      if (!u) { throw new NotFoundError('Correo no encontrado','USER_NOT_FOUND'); }
      if (!await bcrypt.compare(password,u.password)) { throw new UnauthorizedError('Contraseña incorrecta','INVALID_PASSWORD'); }
      const now = clock(), expires = new Date(now.getTime()+604800000), raw = opaque();
      const s = (await c.query<SessionRow>('INSERT INTO auth_sessions(id,user_id,auth_version,created_at,expires_at) VALUES($1,$2,$3,$4,$5) RETURNING *',[randomUUID(),u.id,u.auth_version,now,expires])).rows[0];
      await c.query('INSERT INTO auth_refresh_digests(digest,session_id,expires_at,created_at) VALUES($1,$2,$3,$4)',[digest(raw),s.id,expires,now]);
      return grant(c,u,s,raw,now);
    }),
    rotate: async (raw: string) => {
      const result = await tx(async c => {
        const found = await locate(c,raw); if (!found) { throw denied(); }
        const u = (await c.query<UserRow>('SELECT * FROM users WHERE id=$1 FOR UPDATE',[found.user_id])).rows[0];
        const s = (await c.query<SessionRow>('SELECT * FROM auth_sessions WHERE id=$1 FOR UPDATE',[found.session_id])).rows[0];
        const r = (await c.query<RefreshRow>('SELECT * FROM auth_refresh_digests WHERE digest=$1 FOR UPDATE',[digest(raw)])).rows[0];
        const now = clock();
        if (!valid(s,u,now) || !r || r.expires_at <= now) { throw denied(); }
        if (r.consumed_at) {
          if (now.getTime()-r.consumed_at.getTime() <= 5000) { return { error: new ConflictError('Renovación en curso','REFRESH_CONFLICT') }; }
          await c.query('UPDATE auth_sessions SET revoked_at=$2 WHERE id=$1',[s.id,now]);
          return { error: denied() };
        }
        const next = opaque(), nextDigest = digest(next);
        await c.query('UPDATE auth_refresh_digests SET consumed_at=$2,successor_digest=$3 WHERE digest=$1',[r.digest,now,nextDigest]);
        await c.query('INSERT INTO auth_refresh_digests(digest,session_id,expires_at,created_at) VALUES($1,$2,$3,$4)',[nextDigest,s.id,s.expires_at,now]);
        return { value: await grant(c,u,s,next,now) };
      });
      // El replay se responde después de COMMIT; lanzarlo dentro revertiría la revocación.
      if (result.error) { throw result.error; }
      return result.value!;
    },
    authorize: async (p: AccessClaims) => database(async () => {
      const r = await db.query('SELECT u.id,u.email FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE s.id=$1 AND s.user_id=$2 AND s.auth_version=$3 AND u.auth_version=$3 AND s.revoked_at IS NULL AND s.expires_at>$4',[p.sid,p.id,p.ver,clock()]);
      if (!r.rows[0]) { throw denied(); }
      return { id: r.rows[0].id as string, email: r.rows[0].email as string, sessionId: p.sid, authVersion: p.ver };
    }),
    logout: async (raw?: string, bearer?: string) => {
      let access: AccessClaims | undefined;
      if (bearer) { try { access = readAccess(bearer,clock()); } catch { /* Cookie válida sigue siendo suficiente. */ } }
      if (!raw && !access) { return; }
      await tx(async c => {
        const cookie = raw ? await locate(c,raw) : undefined;
        const candidates = [cookie,access ? { user_id: access.id, session_id: access.sid } : undefined].filter((v): v is { user_id: string; session_id: string } => Boolean(v));
        for (const user of [...new Set(candidates.map(v => v.user_id))].sort()) { await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[user]); }
        for (const s of candidates.sort((a,b) => a.session_id.localeCompare(b.session_id))) {
          await c.query('SELECT id FROM auth_sessions WHERE id=$1 AND user_id=$2 FOR UPDATE',[s.session_id,s.user_id]);
          if (cookie?.session_id === s.session_id) { await c.query('SELECT digest FROM auth_refresh_digests WHERE digest=$1 FOR UPDATE',[digest(raw!)]); }
          await c.query('UPDATE auth_sessions SET revoked_at=COALESCE(revoked_at,$3) WHERE id=$1 AND user_id=$2',[s.session_id,s.user_id,clock()]);
        }
      });
    },
    updateAccount: async (p: AccessClaims, input: AccountChange) => tx(async c => {
      const u = (await c.query<UserRow>('SELECT * FROM users WHERE id=$1 FOR UPDATE',[p.id])).rows[0];
      if (!u) { throw new NotFoundError('Usuario no encontrado'); }
      // Bloquear todas las sesiones en orden antes de revocar, también la solicitante.
      const all = (await c.query<SessionRow>('SELECT * FROM auth_sessions WHERE user_id=$1 ORDER BY id FOR UPDATE',[p.id])).rows;
      const s = all.find(row => row.id === p.sid), now = clock();
      if (!valid(s,u,now) || p.ver !== u.auth_version) { throw denied(); }
      if (!await bcrypt.compare(input.currentPassword,u.password)) { throw new UnauthorizedError('Contraseña actual incorrecta'); }
      const changed = Boolean(input.newPassword);
      const hash = changed ? await bcrypt.hash(input.newPassword!,10) : u.password;
      const updated = (await c.query<UserRow>('UPDATE users SET username=$1,email=$2,password=$3,auth_version=auth_version+$4,updated_at=NOW() WHERE id=$5 RETURNING *',[input.username ?? u.username,input.email ?? u.email,hash,changed ? 1 : 0,u.id])).rows[0];
      if (changed) {
        await c.query('UPDATE auth_sessions SET revoked_at=COALESCE(revoked_at,$2) WHERE user_id=$1',[u.id,now]);
        await c.query('UPDATE auth_reset_digests SET invalidated_at=COALESCE(invalidated_at,$2) WHERE user_id=$1',[u.id,now]);
        await c.query('DELETE FROM password_reset_tokens WHERE user_id=$1',[u.id]);
      }
      return { user: publicUser(updated), reloginRequired: changed };
    }),
  };
  return service;
}
export const sessions = createSessionService(pool);
~~~

- [ ] **Step 4: Ejecutar el verde.**

~~~bash
(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/sessions.test.ts)
~~~

Esperado: código 0, dieciocho casos, ningún mock de transacción ni sleep. El pool de cinco conexiones permite bloqueador, dos operaciones y observador. Delta de tarea PG +1/+18, restantes 0. Acumulado sobre B7: backend +1/+10, PG +2/+24.

- [ ] **Step 5: Formato y tipos.**

~~~bash
(cd backend && npx prettier --write src/services/sessions.ts src/__tests__/pg/sessions.test.ts && npm run typecheck)
~~~

Esperado: código 0, sin diagnósticos.

- [ ] **Step 6: Commit.**

~~~bash
git add backend/src/services/sessions.ts backend/src/__tests__/pg/sessions.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(seguridad): serializa renovación y revocación de sesiones"
~~~

Esperado: commit de dos archivos con las carreras reales registradas.

### Task 8.4: Activar sesiones en HTTP y conservar las regresiones

**Files:** crear `backend/src/__tests__/pg/sessionHttp.test.ts`; modificar `backend/src/controllers/auth.controller.ts`, `backend/src/controllers/accountController.ts`, `backend/src/middleware/auth.ts`, `backend/src/models/types.ts`, `backend/src/app.ts`, `backend/src/__tests__/auth.controller.test.ts`, `backend/src/__tests__/auth.routes.test.ts`, `backend/src/__tests__/middleware.auth.test.ts`, `backend/src/__tests__/identityAuth.test.ts`, `backend/src/__tests__/helpers/sharingFixture.ts` y `backend/src/__tests__/pg/app.test.ts`.

**Interfaces:** Consumes: servicios 8.3, rutas reales, CSRF global y configuración `ALLOWED_ORIGINS` de A. Produces: cookies exclusivamente como transporte de refresh, sin fallback al body; respuesta temporal 503; sesión consultada en cada petición; cambio de contraseña con revocación y borrado de cookies; logout sin acceso obligatorio. El control de origen exacto existente sigue admitiendo clientes sin Origin que llevan X-Requested-With; rechaza `Origin: null` y orígenes ajenos. No se infiere origen de Host ni X-Forwarded-Host.

- [ ] **Step 1: Rojo.** Crear `sessionHttp.test.ts`:

~~~ts
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { openSharingFixture, SharingFixture } from '../helpers/sharingFixture';
let f: SharingFixture, now: Date, clock: { now(): Date };
const H = { 'X-Requested-With': 'XMLHttpRequest' };
const cookies = (r: request.Response): string[] => ([] as string[]).concat(r.headers['set-cookie'] || []);
const refreshCookie = (r: request.Response): string => cookies(r).find(v => v.startsWith('refresh_token='))!.split(';')[0];
const refresh = (cookie: string) => request(f.app).post('/api/auth/refresh').set(H).set('Cookie',cookie);
const profile = (token: string) => request(f.app).get('/api/account/profile').set('Authorization','Bearer '+token);
beforeAll(async () => { f = await openSharingFixture(); clock = (await import('../../services/sessionCredentials')).sessionClock; });
beforeEach(async () => {
  await f.db.pool.query('TRUNCATE users CASCADE');
  now = new Date('2026-12-16T12:00:00Z'); jest.spyOn(clock,'now').mockImplementation(() => now);
});
afterEach(() => { jest.restoreAllMocks(); });
afterAll(async () => { await f.close(); });
async function actor(name='Usuario') {
  const data = { username: name, email: name.toLowerCase()+'@example.test', password: 'Clave123' };
  expect((await request(f.app).post('/api/auth/register').set(H).send(data)).status).toBe(201);
  const r = await request(f.app).post('/api/auth/login').set(H).send({ email:data.email,password:data.password });
  expect(r.status).toBe(200); return r;
}
it('login entrega acceso y ambas cookies, nunca refresh en el body', async () => {
  const a = await actor(); expect(a.body.refresh).toBeUndefined(); expect(a.body.refreshToken).toBeUndefined();
  expect(cookies(a)).toHaveLength(2);
  for (const c of cookies(a)) { expect(c).toMatch(/Secure/); expect(c).toMatch(/HttpOnly/); expect(c).toMatch(/SameSite=Strict/); expect(c).not.toMatch(/Domain=/i); }
  expect(cookies(a).join('\n')).toMatch(/Path=\/api\/media/);
  expect((await profile(a.body.token)).status).toBe(200);
});
it('rota y un conflicto no emite token ni modifica cookies', async () => {
  const a=await actor(), b=await refresh(refreshCookie(a)), conflict=await refresh(refreshCookie(a));
  expect(b.status).toBe(200); expect(refreshCookie(b)).not.toBe(refreshCookie(a));
  expect(conflict.status).toBe(409); expect(conflict.body.error.code).toBe('REFRESH_CONFLICT');
  expect(conflict.body.token).toBeUndefined(); expect(cookies(conflict)).toEqual([]);
  expect(conflict.headers['retry-after']).toBe('1');
});
it('replay fuera de ventana revoca también el acceso ya emitido', async () => {
  const a=await actor(), b=await refresh(refreshCookie(a)); now=new Date(now.getTime()+5001);
  expect((await refresh(refreshCookie(a))).status).toBe(401);
  expect((await profile(b.body.token)).status).toBe(401);
});
it('refresh simultáneo HTTP produce un 200 y un 409', async () => {
  const a=await actor();
  const r=await Promise.all([refresh(refreshCookie(a)),refresh(refreshCookie(a))]);
  expect(r.map(v=>v.status).sort()).toEqual([200,409]);
  expect(cookies(r.find(v=>v.status===409)!)).toEqual([]);
});
it('rollback de rotación HTTP conserva cookie anterior y no entrega ninguna nueva', async () => {
  const a=await actor();
  await f.db.pool.query("CREATE FUNCTION fail_http() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'sintetico'; END $$; CREATE TRIGGER fail_http BEFORE INSERT ON auth_refresh_digests FOR EACH ROW EXECUTE FUNCTION fail_http()");
  try { const r=await refresh(refreshCookie(a)); expect(r.status).toBe(503); expect(cookies(r)).toEqual([]); }
  finally { await f.db.pool.query('DROP TRIGGER fail_http ON auth_refresh_digests; DROP FUNCTION fail_http()'); }
  expect((await refresh(refreshCookie(a))).status).toBe(200);
});
it('logout por cookie consumida funciona sin Bearer y borra ambas rutas', async () => {
  const a=await actor(), b=await refresh(refreshCookie(a));
  const r=await request(f.app).post('/api/auth/logout').set(H).set('Cookie',refreshCookie(a));
  expect(r.status).toBe(200); expect((await profile(b.body.token)).status).toBe(401);
  expect(cookies(r).some(c=>c.startsWith('refresh_token=;')&&c.includes('Path=/api/auth'))).toBe(true);
  expect(cookies(r).some(c=>c.startsWith('media_token=;')&&c.includes('Path=/api/media'))).toBe(true);
});
it('el Bearer opcional revoca además la sesión de otra cuenta', async () => {
  const a=await actor('Primera'), b=await actor('Segunda');
  expect((await request(f.app).post('/api/auth/logout').set(H).set('Cookie',refreshCookie(a)).set('Authorization','Bearer '+b.body.token)).status).toBe(200);
  expect((await profile(a.body.token)).status).toBe(401); expect((await profile(b.body.token)).status).toBe(401);
});
it.each(['missing','null','https://ajeno.example.test'])('logout rechaza CSRF/origen %s', async origin => {
  const a=await actor(); let r=request(f.app).post('/api/auth/logout').set('Cookie',refreshCookie(a));
  if(origin!=='missing') { r=r.set(H).set('Origin',origin); }
  expect((await r).status).toBe(403); expect((await profile(a.body.token)).status).toBe(200);
});
it('rechaza JWT antiguo, cookie media como refresh y refresh en body', async () => {
  const a=await actor();
  const old=jwt.sign({ id:a.body.user.id,email:a.body.user.email },process.env.JWT_SECRET!,{ expiresIn:'1h' });
  expect([401,403]).toContain((await profile(old)).status);
  const media=cookies(a).find(c=>c.startsWith('media_token='))!.split(';')[0].slice('media_token='.length);
  expect((await refresh('refresh_token='+media)).status).toBe(401);
  expect((await request(f.app).post('/api/auth/refresh').set(H).send({refreshToken:refreshCookie(a).split('=')[1]})).status).toBe(401);
});
it('el cambio de contraseña termina las dos sesiones y no emite sustitutas', async () => {
  const a=await actor();
  const b=await request(f.app).post('/api/auth/login').set(H).send({email:'usuario@example.test',password:'Clave123'});
  const r=await request(f.app).put('/api/account/update').set(H).set('Authorization','Bearer '+a.body.token).send({currentPassword:'Clave123',newPassword:'Nueva123'});
  expect(r.status).toBe(200); expect(r.body.reloginRequired).toBe(true); expect(r.body.token).toBeUndefined();
  expect((await profile(b.body.token)).status).toBe(401); expect(cookies(r)).toHaveLength(2);
});
it('la caída SQL deniega con 503, sin detalles ni cookies nuevas', async () => {
  const a=await actor(); await f.db.pool.query('ALTER TABLE auth_sessions RENAME TO auth_sessions_unavailable');
  try {
    const r=await profile(a.body.token); expect(r.status).toBe(503); expect(r.body.code).toBe('AUTH_UNAVAILABLE');
    const renewed=await refresh(refreshCookie(a)); expect(renewed.status).toBe(503); expect(cookies(renewed)).toEqual([]);
    expect(JSON.stringify(r.body)).not.toContain('relation');
  } finally { await f.db.pool.query('ALTER TABLE auth_sessions_unavailable RENAME TO auth_sessions'); }
});
~~~

Son trece casos. Mantener el `jest.resetModules` del helper: importar el reloj después de abrirlo, para inyectar exactamente el que usa la aplicación.

- [ ] **Step 2: Ejecutar el rojo.**

~~~bash
(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/sessionHttp.test.ts)
~~~

Esperado: código 1 por refresh sin rotación, cookies incompletas, sesión antigua aceptada, ausencia de revocación o fallo SQL confundido con credenciales inválidas. Los tres rechazos de CSRF/origen pueden pasar ya parcialmente; no cuentan como rojo de rotación.

- [ ] **Step 3: Implementación mínima.** En `auth.controller.ts`, conservar `register` completo. Retirar imports jwt, randomUUID, logger y errores que ya no se usan; conservar bcrypt y pool para registro y `log` para los eventos literales de login, fallo de contraseña y logout (PB-27). Añadir estos imports y sustituir login, refreshAccessToken y logout completos:

~~~ts
import { sessions } from '../services/sessions';
import { setSessionCookies, clearSessionCookies } from '../services/sessionCredentials';

export const login = async (req: BodyRequest<typeof schema_user.loginSchema>, res: Response, next: NextFunction): Promise<void> => {
  try {
    const {email,password}=req.body;
    if (!email || !password) { throw new BadRequestError('Todos los campos son requeridos','MISSING_FIELDS'); }
    const result=await sessions.login(email,password);
    setSessionCookies(res,result.refresh,result.media,result.expiresAt,result.issuedAt);
    res.json({success:true,message:'Login exitoso',token:result.token,user:{...result.user,profile_image:getProfileImageUrl(result.user.profile_image)},settings:result.settings});
  } catch(error) { next(error); }
};
export const refreshAccessToken = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const raw=req.cookies?.refresh_token;
    if(typeof raw!=='string' || !raw) { throw new UnauthorizedError('Refresh token requerido','MISSING_REFRESH_TOKEN'); }
    const result=await sessions.rotate(raw);
    setSessionCookies(res,result.refresh,result.media,result.expiresAt,result.issuedAt);
    res.json({success:true,message:'Token renovado exitosamente',token:result.token});
  } catch(error) {
    if ((error as {code?:string})?.code==='REFRESH_CONFLICT') { res.setHeader('Retry-After','1'); }
    next(error);
  }
};
export const logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const raw=typeof req.cookies?.refresh_token==='string' ? req.cookies.refresh_token : undefined;
    const bearer=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    await sessions.logout(raw,bearer);
    clearSessionCookies(res);
    res.json({success:true,message:'Logout exitoso'});
  } catch(error) { clearSessionCookies(res); next(error); }
};
~~~

No borrar cookies en 409 ni en un refresh que falle: una respuesta paralela podría haber instalado la cookie válida. Logout las borra también ante fallo de base; el cliente conserva su plazo de tres segundos y limpieza local.

En `models/types.ts`, añadir a `AuthUser` dos propiedades opcionales para no romper fixtures de controladores que inyectan solo identidad. El middleware siempre las establece; `updateUser` las exige:

~~~ts
sessionId?: string;
authVersion?: number;
~~~

Sustituir `middleware/auth.ts` completo:

~~~ts
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AuthUser } from '../models/types';
import { AppError } from '../errors/AppError';
import { readAccess } from '../services/sessionCredentials';
import { sessions } from '../services/sessions';
declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}
export const authenticateToken = async (req: Request, res: Response, next: NextFunction) => {
  const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) {
    return res.status(401).json({ success: false, error: 'Access denied - No token' });
  }
  try {
    req.user = await sessions.authorize(readAccess(token));
    next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      return res
        .status(401)
        .json({ success: false, error: 'Token expired', code: 'TOKEN_EXPIRED' });
    }
    if (error instanceof AppError) {
      return res.status(error.statusCode).json({
        success: false,
        error:
          error.code === 'AUTH_UNAVAILABLE'
            ? 'Servicio temporalmente no disponible'
            : 'Sesión no válida',
        code: error.code,
      });
    }
    return res.status(403).json({ success: false, error: 'Invalid token', code: 'INVALID_TOKEN' });
  }
};
~~~

El middleware devuelve textos HTTP literales según el código cerrado del error, sin copiar `error.message`, conforme a la instrucción de implementación. PostgreSQL pasa por el mapeo cerrado de 8.3. En `app.ts`, importar `ForbiddenError` de `./errors/AppError` y sustituir exclusivamente el callback CORS que interpola el origen:

~~~ts
callback(new ForbiddenError('Origen no permitido','ORIGIN_DENIED'));
~~~

En `accountController.ts`, añadir imports de `sessions` y `clearSessionCookies`, retirar bcrypt si queda sin otros usos y sustituir `updateUser`:

~~~ts
updateUser: async (req: BodyRequest<typeof schema_user.updateUserSchema>,res: Response,next: NextFunction): Promise<void> => {
  try {
    if(!req.user?.sessionId || !req.user.authVersion) { throw new UnauthorizedError('Sesión no válida','SESSION_REVOKED'); }
    const result=await sessions.updateAccount({id:req.user.id,sid:req.user.sessionId,ver:req.user.authVersion,purpose:'access'},req.body);
    if(result.reloginRequired) { clearSessionCookies(res); }
    res.json({message:'Usuario actualizado exitosamente',user:{...result.user,profile_image:getProfileImageUrl(result.user.profile_image)},reloginRequired:result.reloginRequired});
  } catch(error) {
    if((error as {code?:string})?.code==='23505') { return next(new ConflictError('El usuario o correo ya existe','USER_EXISTS')); }
    next(error);
  }
},
~~~

Adaptar las fixtures a sesiones válidas, sin permitir JWT antiguo por compatibilidad. En `sharingFixture.ts`, sustituir el import jwt por `mint` de `../../services/sessionCredentials`. Dentro del bucle de `seedSharing`, después de insertar el usuario y antes de `headers[name]`, insertar:

~~~ts
const now = new Date();
const session = (await f.db.pool.query('INSERT INTO auth_sessions(id,user_id,auth_version,created_at,expires_at) VALUES($1,$2,1,$3,$4) RETURNING *',[randomUUID(),ids[name],now,new Date(now.getTime()+604800000)])).rows[0];
~~~

Sustituir la expresión `jwt.sign(...)` de esa cabecera por `mint(session,now,'access')`. En los dos recuentos de `pg/app.test.ts`, sustituir solo `FROM refresh_tokens` por `FROM auth_sessions`; conservan la prueba de creación y de eliminación por cascada.

Las pruebas unitarias históricas mantienen todos sus nombres y aserciones de negocio. Su SQL interno ya no es la interfaz del controlador. En `auth.controller.test.ts`, añadir el import de `sessions` y este mock, y retirar imports de generación de tokens y bcrypt que queden sin uso:

~~~ts
jest.mock('../services/sessions',()=>({sessions:{login:jest.fn(),rotate:jest.fn(),logout:jest.fn()}}));
const grantForTest = () => ({token:'acceso',refresh:'renovacion',media:'medios',sessionId:'s',expiresAt:new Date('2026-12-23T12:00:00Z'),issuedAt:new Date('2026-12-16T12:00:00Z'),user:{id:'u',username:'Ana',email:'ana@example.test',profile_image:null,created_at:new Date()},settings:{theme:'dark',notifications_enabled:true,language:'es'}});
~~~

Conservar `describe('register')` y el beforeEach existente. Añadir a ese beforeEach:

~~~ts
jest.mocked(sessions.login).mockReset().mockResolvedValue(grantForTest());
jest.mocked(sessions.rotate).mockReset().mockResolvedValue(grantForTest());
jest.mocked(sessions.logout).mockReset().mockResolvedValue(undefined);
mockRes.setHeader=jest.fn().mockReturnThis();
~~~

Sustituir los otros tres bloques describe completos. Sus nombres permanecen aunque cambie la implementación del almacenamiento:

~~~ts
describe('login',()=>{
  it('should login user successfully',async()=>{
    mockReq.body={email:'ana@example.test',password:'Clave123'};
    await login(mockReq as Request,mockRes as Response,mockNext);
    expect(sessions.login).toHaveBeenCalledWith('ana@example.test','Clave123');
    expect(mockRes.cookie).toHaveBeenCalledWith('refresh_token','renovacion',expect.objectContaining({httpOnly:true,secure:true,sameSite:'strict'}));
    expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({success:true,token:'acceso',user:expect.objectContaining({email:'ana@example.test'})}));
  });
  it('should issue different refresh tokens for two logins in the same second',async()=>{
    const a=grantForTest(), b={...grantForTest(),refresh:'otra',token:'otro'};
    jest.mocked(sessions.login).mockResolvedValueOnce(a).mockResolvedValueOnce(b);
    mockReq.body={email:'ana@example.test',password:'Clave123'};
    await login(mockReq as Request,mockRes as Response,mockNext); await login(mockReq as Request,mockRes as Response,mockNext);
    expect(mockRes.cookie).toHaveBeenCalledWith('refresh_token',a.refresh,expect.any(Object));
    expect(mockRes.cookie).toHaveBeenCalledWith('refresh_token',b.refresh,expect.any(Object));
    expect(mockNext).not.toHaveBeenCalled();
  });
  it('should return error when user not found',async()=>{
    const error=new NotFoundError('Correo no encontrado','USER_NOT_FOUND'); jest.mocked(sessions.login).mockRejectedValueOnce(error);
    mockReq.body={email:'ausente@example.test',password:'Clave123'};
    await login(mockReq as Request,mockRes as Response,mockNext); expect(mockNext).toHaveBeenCalledWith(error);
  });
  it('should return error when password is incorrect',async()=>{
    const error=new UnauthorizedError('Contraseña incorrecta','INVALID_PASSWORD'); jest.mocked(sessions.login).mockRejectedValueOnce(error);
    mockReq.body={email:'ana@example.test',password:'otra'};
    await login(mockReq as Request,mockRes as Response,mockNext); expect(mockNext).toHaveBeenCalledWith(error);
  });
  it('should return error when fields are missing',async()=>{
    mockReq.body={email:'ana@example.test'}; await login(mockReq as Request,mockRes as Response,mockNext);
    expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({statusCode:400})); expect(sessions.login).not.toHaveBeenCalled();
  });
});
describe('refreshAccessToken',()=>{
  it('should refresh token successfully',async()=>{
    mockReq.cookies={refresh_token:'opaco'}; await refreshAccessToken(mockReq as Request,mockRes as Response,mockNext);
    expect(sessions.rotate).toHaveBeenCalledWith('opaco'); expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({token:'acceso',success:true}));
  });
  it('should return error when refresh token is missing',async()=>{
    await refreshAccessToken(mockReq as Request,mockRes as Response,mockNext);
    expect(mockNext).toHaveBeenCalledWith(expect.objectContaining({statusCode:401,code:'MISSING_REFRESH_TOKEN'}));
  });
  it('should return error when refresh token is invalid',async()=>{
    const error=new UnauthorizedError('Sesión no válida'); jest.mocked(sessions.rotate).mockRejectedValueOnce(error);
    mockReq.cookies={refresh_token:'invalido'}; await refreshAccessToken(mockReq as Request,mockRes as Response,mockNext);
    expect(mockNext).toHaveBeenCalledWith(error); expect(mockRes.cookie).not.toHaveBeenCalled();
  });
  it('should return error when refresh token not in database',async()=>{
    const error=new UnauthorizedError('Sesión no válida'); jest.mocked(sessions.rotate).mockRejectedValueOnce(error);
    mockReq.cookies={refresh_token:'ausente'}; await refreshAccessToken(mockReq as Request,mockRes as Response,mockNext);
    expect(mockNext).toHaveBeenCalledWith(error); expect(mockRes.cookie).not.toHaveBeenCalled();
  });
});
describe('logout',()=>{
  it('should logout successfully with both tokens',async()=>{
    mockReq.cookies={refresh_token:'opaco'}; mockReq.headers={authorization:'Bearer acceso'};
    await logout(mockReq as Request,mockRes as Response,mockNext);
    expect(sessions.logout).toHaveBeenCalledWith('opaco','acceso'); expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({success:true}));
  });
  it('revokes the refresh token from the cookie and clears the cookie',async()=>{
    mockReq.cookies={refresh_token:'opaco'}; await logout(mockReq as Request,mockRes as Response,mockNext);
    expect(sessions.logout).toHaveBeenCalledWith('opaco',undefined);
    expect(mockRes.clearCookie).toHaveBeenCalledWith('refresh_token',expect.objectContaining({path:'/api/auth'}));
    expect(mockRes.clearCookie).toHaveBeenCalledWith('media_token',expect.objectContaining({path:'/api/media'}));
  });
  it('should logout successfully without refresh token',async()=>{
    mockReq.headers={authorization:'Bearer acceso'}; await logout(mockReq as Request,mockRes as Response,mockNext);
    expect(sessions.logout).toHaveBeenCalledWith(undefined,'acceso'); expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({success:true}));
  });
  it('should logout successfully without any tokens',async()=>{
    await logout(mockReq as Request,mockRes as Response,mockNext);
    expect(sessions.logout).toHaveBeenCalledWith(undefined,undefined); expect(mockRes.json).toHaveBeenCalledWith(expect.objectContaining({success:true}));
  });
});
~~~

Añadir `NotFoundError, UnauthorizedError` desde `../errors/AppError` al test. La unicidad criptográfica real en el mismo segundo queda además cubierta por 8.2 y 8.3, no solo por este doble de transporte.

En `auth.routes.test.ts`, añadir el mock de `sessions.logout` y su import, manteniendo ambos casos, su app y el mock de pool. En beforeEach instalar `jest.mocked(sessions.logout).mockReset().mockResolvedValue(undefined)`. Sustituir la aserción SQL del primer caso por:

~~~ts
expect(sessions.logout).toHaveBeenCalledWith('refresh-123',undefined);
~~~

El segundo mantiene `expect(mockQuery).not.toHaveBeenCalled()` y añade `expect(sessions.logout).toHaveBeenCalledWith(undefined,undefined)`. La consulta real y ausencia de Bearer se prueban en PG; el middleware CSRF global se comprueba allí también.

En `middleware.auth.test.ts`, mantener los ocho casos y sus nombres. Sustituir los dos generadores por estos, añadir `randomUUID` de crypto y los imports `sessions`, `mint`; mockear solo `sessions.authorize`, no las transacciones:

~~~ts
jest.mock('../services/sessions',()=>({sessions:{authorize:jest.fn()}}));
const userUuid='550e8400-e29b-41d4-a716-446655440000';
const makeAccessToken=(_payload:Record<string,unknown>={},expiresIn=600):string=>{
  const now=new Date();
  return mint({id:randomUUID(),user_id:userUuid,auth_version:1,expires_at:new Date(now.getTime()+expiresIn*1000)},now,'access');
};
const makeExpiredToken=():string=>{
  const past=new Date(Date.now()-7200000);
  return mint({id:randomUUID(),user_id:userUuid,auth_version:1,expires_at:new Date(past.getTime()+600000)},past,'access');
};
~~~

En beforeEach, añadir:

~~~ts
jest.mocked(sessions.authorize).mockReset().mockResolvedValue({
  id: 'user-xyz',
  email: 'user@test.com',
  sessionId: 's',
  authVersion: 1,
});
~~~

Eliminar los tres `mockPool.query.mockResolvedValueOnce`/`mockRejectedValueOnce` de los casos válido, blacklist y caída, y retirar el import y constante `mockPool` sin uso. En blacklist instalar `jest.mocked(sessions.authorize).mockRejectedValueOnce(new UnauthorizedError('Sesión revocada','SESSION_REVOKED'))`; sustituir sus aserciones por:

~~~ts
expect(res.status).toHaveBeenCalledWith(401);
expect(res.json).toHaveBeenCalledWith(expect.objectContaining({code:'SESSION_REVOKED'}));
expect(mockNext).not.toHaveBeenCalled();
~~~

En caída instalar `jest.mocked(sessions.authorize).mockRejectedValueOnce(new ServiceUnavailableError('Servicio temporalmente no disponible','AUTH_UNAVAILABLE'))`; la aserción 403 pasa a `expect(res.status).toHaveBeenCalledWith(503)`. Importar ambos errores de `../errors/AppError`. PB-26 permite renombrar «devuelve 403 (fail-closed)» a «devuelve 503 (fail-closed)», «devuelve 403 cuando el token aparece en revoked_tokens» a «devuelve 401 cuando la sesión está revocada» y «devuelve 401» de refresh-como-access a «devuelve 403 para propósito media». Registrar los tres renombres para el comparador del gate. En el caso refresh-como-access, sustituir la declaración `refreshToken` por el código siguiente y cambiar la aserción de estado a `expect(res.status).toHaveBeenCalledWith(403)`, porque falla audience antes de propósito:

~~~ts
const now=new Date();
const refreshToken=mint({id:randomUUID(),user_id:userUuid,auth_version:1,expires_at:new Date(now.getTime()+604800000)},now,'media');
~~~
 Conservar su aserción `success:false` y ausencia de next; 8.2 prueba además el propósito incorrecto con audience correcta.

En `identityAuth.test.ts`, conservar los siete nombres. Añadir `createSessionService` y `AccessClaims` a los imports, ampliar el mock de pool con `connect:jest.fn()`, y añadir este bloque. Se usa solo para comprobar identidad y contraseña literal, nunca para carreras:

~~~ts
const principal:AccessClaims={id:'550e8400-e29b-41d4-a716-446655440000',sid:'550e8400-e29b-41d4-a716-446655440001',ver:1,purpose:'access'};
const oldUser={id:principal.id,username:'Ana',email:'a@example.test',password:'hash',auth_version:1,profile_image:null,created_at:new Date()};
const live={id:principal.sid,user_id:principal.id,auth_version:1,expires_at:new Date(Date.now()+604800000),revoked_at:null};
const identityService=createSessionService(pool);
beforeEach(()=>{
  jest.mocked(pool.connect).mockImplementation((async()=>({
    query:async(sql:string,params?:unknown[])=>/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)?{rows:[]}:q(sql,params),release:jest.fn(),
  })) as unknown as typeof pool.connect);
  jest.mocked(bcrypt.compare).mockImplementation(async()=>true);
  jest.mocked(bcrypt.hash).mockImplementation(async()=> 'hash_sintetico');
});
~~~

Reemplazar solo los cuerpos de estos tres casos por los siguientes, manteniendo sus títulos. «edición 23505 produce el mismo conflicto cerrado» sigue llamando al controlador: añadir `sessionId` y `authVersion` a `req().user`, devolver `[oldUser]`, `[live]` y después rechazar con 23505 en las tres llamadas q; el código exacto del cuerpo es:

~~~ts
q.mockResolvedValueOnce({rows:[oldUser]}).mockResolvedValueOnce({rows:[live]}).mockRejectedValueOnce(Object.assign(new Error('SEÑUELO'),{code:'23505'}));
const next=jest.fn();
await accountController.updateUser(req({username:'Bea',currentPassword:' vieja '}),res(),next);
expect(next).toHaveBeenCalledWith(expect.objectContaining({statusCode:409,message:'El usuario o correo ya existe'}));
~~~

El cuerpo de «login consulta la clave SQL y no transforma la contraseña» queda:

~~~ts
q.mockResolvedValueOnce({rows:[oldUser]}).mockResolvedValueOnce({rows:[live]}).mockResolvedValueOnce({rows:[]}).mockResolvedValueOnce({rows:[]});
await identityService.login(' ANA@example.test ',' vieja ');
expect(q).toHaveBeenCalledWith(expect.stringContaining('email_key = lower(btrim($1))'),[' ANA@example.test ']);
expect(bcrypt.compare).toHaveBeenCalledWith(' vieja ','hash');
~~~

El cuerpo de «edición parcial conserva identidad y compara contraseña literal» queda:

~~~ts
q.mockResolvedValueOnce({rows:[oldUser]}).mockResolvedValueOnce({rows:[live]}).mockResolvedValueOnce({rows:[oldUser]}).mockResolvedValue({rows:[]});
await identityService.updateAccount(principal,{currentPassword:' vieja ',newPassword:' Nueva123 '});
expect(bcrypt.compare).toHaveBeenCalledWith(' vieja ','hash');
expect(bcrypt.hash).toHaveBeenCalledWith(' Nueva123 ',10);
expect(q.mock.calls.find(([sql])=>sql.startsWith('UPDATE users'))![1].slice(0,2)).toEqual(['Ana','a@example.test']);
~~~

En el helper `req`, el objeto user pasa a `{id:principal.id,email:'a@example.test',sessionId:principal.sid,authVersion:1}` ; usar `as unknown as Request` como en la respuesta parcial, para que el rojo anterior al cambio de modelo no falle por TS2352. Retirar el import `login` sin uso; los otros cuatro casos conservan su código. No añadir una excepción al escáner de logs.

- [ ] **Step 4: Ejecutar el verde y los consumidores afectados.**

~~~bash
(cd backend && npm test -- --runInBand --runTestsByPath src/__tests__/auth.controller.test.ts src/__tests__/auth.routes.test.ts src/__tests__/middleware.auth.test.ts src/__tests__/identityAuth.test.ts src/__tests__/account.controller.test.ts src/__tests__/csrf.middleware.test.ts src/__tests__/logSinks.test.ts)
(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/sessionHttp.test.ts src/__tests__/pg/app.test.ts src/__tests__/pg/identityApi.test.ts src/__tests__/pg/sharingApi.test.ts src/__tests__/pg/sharingRaces.test.ts)
~~~

Esperado: código 0, trece casos HTTP nuevos y todos los anteriores conservados. Delta de tarea PG +1/+13, restantes 0. Acumulado sobre B7: backend +1/+10, PG +3/+37. La prueba de caída usa una tabla temporalmente renombrada en una base sintética, no un mock de error de transacción.

- [ ] **Step 5: Formato y tipos.**

~~~bash
(cd backend && npx prettier --write src/controllers/auth.controller.ts src/controllers/accountController.ts src/middleware/auth.ts src/models/types.ts src/app.ts src/__tests__/auth.controller.test.ts src/__tests__/auth.routes.test.ts src/__tests__/middleware.auth.test.ts src/__tests__/identityAuth.test.ts src/__tests__/helpers/sharingFixture.ts src/__tests__/pg/app.test.ts src/__tests__/pg/sessionHttp.test.ts && npm run typecheck)
~~~

Esperado: código 0, sin diagnósticos ni llamadas nuevas rechazadas por logSinks.

- [ ] **Step 6: Commit.**

~~~bash
git add backend/src/controllers/auth.controller.ts backend/src/controllers/accountController.ts backend/src/middleware/auth.ts backend/src/models/types.ts backend/src/app.ts backend/src/__tests__/auth.controller.test.ts backend/src/__tests__/auth.routes.test.ts backend/src/__tests__/middleware.auth.test.ts backend/src/__tests__/identityAuth.test.ts backend/src/__tests__/helpers/sharingFixture.ts backend/src/__tests__/pg/app.test.ts backend/src/__tests__/pg/sessionHttp.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(seguridad): exige sesión vigente y revoca al cerrar o cambiar contraseña"
~~~

Esperado: commit de doce archivos con resultados unitarios y PG registrados.

### Task 8.5: Espera acotada del conflicto y conservación de B7

**Files:** crear `frontend/src/services/refreshConflict.ts` y `frontend/src/services/__tests__/refreshConflict.test.ts`; modificar `frontend/src/services/sessionCoordinator.ts`, `frontend/src/services/auth.ts` y `frontend/src/services/__tests__/sessionCoordinator.test.ts`.

**Interfaces:** Consumes: `RefreshPorts`, bridge Web Locks/BroadcastChannel y transporte independiente de B7. Produces: reconocimiento exclusivo de `409 REFRESH_CONFLICT`, espera abortable de un segundo dentro del plazo total de cinco, consulta posterior del resultado del par y como máximo un segundo POST con la cookie actual. Los tres archivos modificados dependen del código de B7: **depends on B7 as merged**. Comparar sus símbolos con el plan 7.1/7.2 al recibir la base, conservando las correcciones de revisión de B7.

- [ ] **Step 1: Rojo.** Crear `refreshConflict.test.ts`:

~~~ts
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
import { isRefreshConflict,waitRefreshConflict } from '../refreshConflict';
beforeEach(()=>{vi.useFakeTimers();});
afterEach(()=>{vi.useRealTimers();});
it('solo acepta el conflicto cerrado de renovación',()=>{
  expect(isRefreshConflict({isAxiosError:true,response:{status:409,data:{error:{code:'REFRESH_CONFLICT'}}}})).toBe(true);
  expect(isRefreshConflict({isAxiosError:true,response:{status:409,data:{error:{code:'USER_EXISTS'}}}})).toBe(false);
  expect(isRefreshConflict({isAxiosError:true,response:{status:503,data:{}}})).toBe(false);
});
it('espera un segundo antes de permitir otro intento',async()=>{
  const done=vi.fn(); const c=new AbortController(); const p=waitRefreshConflict(c.signal).then(done);
  await vi.advanceTimersByTimeAsync(999); expect(done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1); await p; expect(done).toHaveBeenCalledTimes(1);
});
it('el cierre cancela el plazo y retira el timer',async()=>{
  const c=new AbortController(); const error=new Error('cerrada');
  const p=waitRefreshConflict(c.signal).catch(e=>e); c.abort(error);
  expect(await p).toBe(error); expect(vi.getTimerCount()).toBe(0);
});
~~~

Añadir estos tres casos al fichero de B7 `sessionCoordinator.test.ts`, usando sus `fixture` y `deferred` existentes y su beforeEach con timers falsos:

~~~ts
it('tras conflicto espera al par y no envía un segundo POST si recibió su token',async()=>{
  const f=fixture(), waiting=deferred<void>();
  const peer=vi.fn<NonNullable<RefreshPorts['peer']>>(); peer.mockResolvedValue(null);
  const wait=vi.fn<NonNullable<RefreshPorts['conflictWait']>>(); wait.mockReturnValue(waiting.promise);
  f.request.mockRejectedValueOnce(409);
  const p=createSessionCoordinator({...f,peer,conflict:e=>e===409,conflictWait:wait}).refresh();
  await vi.advanceTimersByTimeAsync(0); expect(wait).toHaveBeenCalledTimes(1);
  peer.mockResolvedValue('ganador'); waiting.resolve();
  await expect(p).resolves.toBe('ganador'); expect(f.request).toHaveBeenCalledTimes(1);
});
it('logout durante la espera de conflicto rechaza todo sin reintentar',async()=>{
  const f=fixture(), waiting=deferred<void>();
  f.request.mockRejectedValueOnce(409);
  const wait=vi.fn<NonNullable<RefreshPorts['conflictWait']>>(); wait.mockReturnValue(waiting.promise);
  const c=createSessionCoordinator({...f,conflict:e=>e===409,conflictWait:wait});
  const a=c.refresh().catch(e=>e), b=c.refresh().catch(e=>e);
  await vi.advanceTimersByTimeAsync(0); f.store.clear();
  expect(isSessionClosedError(await a)).toBe(true); expect(isSessionClosedError(await b)).toBe(true);
  waiting.resolve(); await vi.advanceTimersByTimeAsync(0);
  expect(f.request).toHaveBeenCalledTimes(1); expect(f.store.get()).toBeNull();
});
it('la espera de conflicto consume el mismo presupuesto de cinco segundos',async()=>{
  const f=fixture(); f.request.mockRejectedValueOnce(409);
  const wait=vi.fn<NonNullable<RefreshPorts['conflictWait']>>(); wait.mockReturnValue(new Promise(()=>{}));
  const p=createSessionCoordinator({...f,conflict:e=>e===409,conflictWait:wait}).refresh().catch(e=>e);
  await vi.advanceTimersByTimeAsync(5000);
  expect((await p).name).toBe('RefreshTimeoutError'); expect(f.request).toHaveBeenCalledTimes(1);
});
~~~

- [ ] **Step 2: Ejecutar el rojo.**

~~~bash
(cd frontend && npx vitest run src/services/__tests__/refreshConflict.test.ts src/services/__tests__/sessionCoordinator.test.ts)
~~~

Esperado: código 1 por módulo nuevo ausente y espera no invocada. Los ocho casos previos del coordinador siguen siendo obligatorios; el rojo no puede ser PB-21 ni una implementación de mock borrada por `mockReset`.

- [ ] **Step 3: Implementación mínima, depends on B7 as merged.** Crear `refreshConflict.ts`:

~~~ts
import axios from 'axios';
export const isRefreshConflict=(error:unknown):boolean=>axios.isAxiosError(error)&&error.response?.status===409&&error.response?.data?.error?.code==='REFRESH_CONFLICT';
export function waitRefreshConflict(signal:AbortSignal):Promise<void>{
  return new Promise((resolve,reject)=>{
    const finish=()=>{signal.removeEventListener('abort',abort);resolve();};
    const timer=setTimeout(finish,1000);
    const abort=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);reject(signal.reason);};
    signal.addEventListener('abort',abort,{once:true});
    if(signal.aborted) { abort(); }
  });
}
~~~

En `RefreshPorts` añadir `conflictWait?: (signal: AbortSignal) => Promise<void>;`. En el catch de `work`, inmediatamente después de `if (attempt === 1 || !ports.conflict?.(error)) throw error;`, insertar:

~~~ts
await abortable(ports.conflictWait?.(signal) ?? Promise.resolve(),signal);
check();
~~~

En `auth.ts`, importar ambos exports de `./refreshConflict`; sustituir el miembro `conflict` del `createSessionCoordinator` de B7 y añadir el miembro de espera:

~~~ts
conflict: isRefreshConflict,
conflictWait: waitRefreshConflict,
~~~

No cambia el bucle de dos intentos, el peer al principio de cada intento, la exclusión Web Locks ni la época. Si se perdió Set-Cookie y ningún par entrega el resultado, el segundo 409 termina; no se repite indefinidamente. B7 ya fuerza nuevo login al guardar una contraseña y no reinstala identidad de una época cerrada; sus `settings.tsx`, `accountService.ts` y `AuthContext.tsx` se consumen tal como fueron integrados, sin editarlos aquí.

- [ ] **Step 4: Ejecutar el verde.**

~~~bash
(cd frontend && npx vitest run src/services/__tests__/refreshConflict.test.ts src/services/__tests__/sessionCoordinator.test.ts src/services/__tests__/sessionBridge.test.ts src/services/__tests__/sessionLifecycle.test.ts src/services/__tests__/tokenStore.test.ts src/contexts/__tests__/sessionIntegration.test.tsx src/contexts/__tests__/AuthContext.logoutRaces.test.tsx src/pages/__tests__/settingsAccountSync.test.tsx)
~~~

Esperado: código 0, seis casos nuevos y todas las regresiones de B7 verdes, incluido `SessionClosedError` sin reintento ni aviso de expiración. Delta de tarea frontend +1/+6, restantes 0. Acumulado sobre B7: backend +1/+10, PG +3/+37, frontend +1/+6.

- [ ] **Step 5: Formato y tipos.**

~~~bash
(cd frontend && npx prettier --write src/services/refreshConflict.ts src/services/sessionCoordinator.ts src/services/auth.ts src/services/__tests__/refreshConflict.test.ts src/services/__tests__/sessionCoordinator.test.ts && npm run typecheck)
~~~

Esperado: código 0, usando el typecheck real de A8, sin tsconfig provisional.

- [ ] **Step 6: Commit.**

~~~bash
git add frontend/src/services/refreshConflict.ts frontend/src/services/sessionCoordinator.ts frontend/src/services/auth.ts frontend/src/services/__tests__/refreshConflict.test.ts frontend/src/services/__tests__/sessionCoordinator.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "fix(sesion): espera el conflicto de renovación sin perder la época"
~~~

Esperado: commit de cinco archivos con el resultado Vitest registrado.

### Task 8.6: Limpieza de familias vencidas sin perder detección de replay

**Files:** crear `backend/src/services/sessionCleanup.ts` y `backend/src/__tests__/pg/sessionCleanup.test.ts`; modificar `backend/src/index.ts`.

**Interfaces:** Consumes: 006, pool y tareas drenables de A10. Produces: lotes de hasta cien familias, repitiendo mientras se borren cien y con un máximo de veinte lotes por ejecución (PB-28), exclusivamente después de su límite absoluto. Revocar antes no permite eliminar el digest consumido. B9 completa los lotes de reset y B15 retira la limpieza heredada. No añadir un scheduler paralelo: usar el que ya detiene y espera `shutdown.ts`.

- [ ] **Step 1: Rojo.** Crear `sessionCleanup.test.ts`:

~~~ts
import bcrypt from 'bcrypt';
import { createTestDb,TestDb } from '../helpers/testDb';
import { createSessionService } from '../../services/sessions';
import { cleanupSessions } from '../../services/sessionCleanup';
let db:TestDb, now:Date, svc:ReturnType<typeof createSessionService>;
beforeAll(async()=>{db=await createTestDb();});
beforeEach(async()=>{
  await db.pool.query('TRUNCATE users CASCADE'); now=new Date('2026-12-16T12:00:00Z');
  svc=createSessionService(db.pool,()=>now);
  await db.pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3)',['Limpieza','limpieza@example.test',await bcrypt.hash('Clave123',4)]);
});
afterAll(async()=>{await db.drop();});
const login=()=>svc.login('limpieza@example.test','Clave123');
it('retiene digests consumidos y revocados antes del límite absoluto',async()=>{
  const a=await login(); await svc.rotate(a.refresh); await svc.logout(a.refresh);
  expect(await cleanupSessions(db.pool,()=>now)).toBe(0);
  expect((await db.pool.query('SELECT count(*)::int n FROM auth_refresh_digests')).rows[0].n).toBe(2);
});
it('el lote respeta el máximo y una repetición termina sin huérfanos',async()=>{
  const a=await login(); await svc.rotate(a.refresh); await login(); now=a.expiresAt;
  expect(await cleanupSessions(db.pool,()=>now,1)).toBe(1);
  expect((await db.pool.query('SELECT count(*)::int n FROM auth_sessions')).rows[0].n).toBe(1);
  expect(await cleanupSessions(db.pool,()=>now,1)).toBe(1);
  expect(await cleanupSessions(db.pool,()=>now,1)).toBe(0);
  expect((await db.pool.query('SELECT count(*)::int n FROM auth_refresh_digests')).rows[0].n).toBe(0);
});
it('un fallo del borrado revierte el lote y conserva la familia',async()=>{
  const a=await login(); now=a.expiresAt;
  await db.pool.query("CREATE FUNCTION fail_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'sintetico'; END $$; CREATE TRIGGER fail_cleanup BEFORE DELETE ON auth_sessions FOR EACH ROW EXECUTE FUNCTION fail_cleanup()");
  try { await expect(cleanupSessions(db.pool,()=>now)).rejects.toThrow(); }
  finally { await db.pool.query('DROP TRIGGER fail_cleanup ON auth_sessions; DROP FUNCTION fail_cleanup()'); }
  expect((await db.pool.query('SELECT count(*)::int n FROM auth_refresh_digests')).rows[0].n).toBe(1);
});
~~~

- [ ] **Step 2: Ejecutar el rojo.**

~~~bash
(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/sessionCleanup.test.ts)
~~~

Esperado: código 1 por módulo ausente. Tres contratos de PG real, sin sustituir el fallo del trigger por un mock.

- [ ] **Step 3: Implementación mínima.** Crear `sessionCleanup.ts`:

~~~ts
import { Pool } from 'pg';
import { sessionClock } from './sessionCredentials';
async function cleanupBatch(db: Pool, clock: () => Date, limit: number): Promise<number> {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const now = clock();
    const candidates = (
      await c.query<{ id: string; user_id: string }>(
        'SELECT id,user_id FROM auth_sessions WHERE expires_at<=$1 ORDER BY user_id,id LIMIT $2',
        [now, limit]
      )
    ).rows;
    for (const user of [...new Set(candidates.map(s => s.user_id))].sort()) {
      await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
    }
    let removed = 0;
    for (const s of candidates) {
      await c.query('SELECT id FROM auth_sessions WHERE id=$1 FOR UPDATE', [s.id]);
      const r = await c.query('DELETE FROM auth_sessions WHERE id=$1 AND expires_at<=$2', [
        s.id,
        now,
      ]);
      removed += r.rowCount ?? 0;
    }
    await c.query('COMMIT');
    return removed;
  } catch (error) {
    await c.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    c.release();
  }
}
// Tamaño y número de lotes se pueden reducir en pruebas; producción conserva 100 y 20.
export async function cleanupSessions(
  db: Pool,
  clock: () => Date = () => sessionClock.now(),
  limit = 100,
  maxBatches = 20
): Promise<number> {
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    !Number.isInteger(maxBatches) ||
    maxBatches < 1 ||
    maxBatches > 20
  ) {
    throw new Error('lote_invalido');
  }
  let total = 0;
  for (let batch = 0; batch < maxBatches; batch += 1) {
    const removed = await cleanupBatch(db, clock, limit);
    total += removed;
    if (removed < limit) {
      break;
    }
  }
  return total;
}
~~~

El lote cuenta familias, y la cascada elimina todos sus digests juntos para no dejar roto el linaje. En `index.ts`, junto a los imports dinámicos de arranque añadir:

~~~ts
const { cleanupSessions } = await import('./services/sessionCleanup');
~~~

Sustituir `cleanupExpiredTokens` por dos limpiezas con try/catch independientes, para que el fallo de sesiones no omita el borrado de resets:

~~~ts
async function cleanupExpiredTokens() {
  try {
    await cleanupSessions(pool);
  } catch {
    logger.error('Error al limpiar sesiones');
  }
  try {
    const result = await pool.query(
      'DELETE FROM password_reset_tokens WHERE expires_at < NOW() OR used = TRUE'
    );
    if (result.rowCount && result.rowCount > 0) {
      logger.info(`Tokens expirados eliminados: ${result.rowCount}`);
    }
  } catch (error) {
    logger.error('Error al limpiar tokens de restablecimiento');
  }
}
~~~

Conservar `tokenRuns`, `cleanupIntervalId`, `stop` e `inFlight`. Cada captura registra su propio texto literal, sin mensajes del error ni identificadores; `safe` no cambia. El reset heredado se sigue limpiando hasta que B9 lo sustituya, y nunca se eliminan refresh consumidos por su `consumed_at`.

- [ ] **Step 4: Ejecutar el verde.**

~~~bash
(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/sessionCleanup.test.ts)
(cd backend && npm test -- --runInBand --runTestsByPath src/__tests__/logSinks.test.ts src/__tests__/shutdown.test.ts)
~~~

Esperado: código 0, tres casos PG nuevos, logs y apagado verdes. Delta de tarea PG +1/+3, restantes 0. Acumulado sobre B7: backend +1/+10, PG +4/+40, frontend +1/+6.

- [ ] **Step 5: Formato y tipos.**

~~~bash
(cd backend && npx prettier --write src/services/sessionCleanup.ts src/index.ts src/__tests__/pg/sessionCleanup.test.ts && npm run typecheck)
~~~

Esperado: código 0, sin diagnósticos.

- [ ] **Step 6: Commit.**

~~~bash
git add backend/src/services/sessionCleanup.ts backend/src/index.ts backend/src/__tests__/pg/sessionCleanup.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(seguridad): limpia familias vencidas conservando los digests necesarios"
~~~

Esperado: commit de tres archivos y resultados registrados.

### Task 8.7: Cookies, rotación y vencimiento real en Chromium sobre HTTPS

**Files:** crear `e2e/tests/sesiones-persistidas.spec.ts`; modificar `e2e/tests/sesion-coordinada.spec.ts`, `scripts/e2e.sh` y `.gitignore`.

**Interfaces:** Consumes: `createUser`, `loginUI`, `XRW` de `e2e/helpers/users.ts`, `context.newPage()`, el Caddy HTTPS existente y el servicio real 8.3. Produces: cinco casos Chromium y dos familias sintéticas de preparación. La sesión vencida se crea con reloj inyectado siete días y un segundo atrás; la de replay se rota seis segundos atrás. El servidor HTTP conserva su reloj real. No se añade endpoint, variable de producción para reducir TTL, helper imaginario, puerto PostgreSQL ni dependencia de e2e. La provisión se ejecuta en el contenedor backend de la pila `olympus-e2e`, donde ya existen pg y bcrypt.

- [ ] **Step 1: Rojo.** Crear el spec completo:

~~~ts
import fs from 'node:fs';
import path from 'node:path';
import { test,expect } from '@playwright/test';
import { createUser,loginUI,XRW } from '../helpers/users';
interface Seed { user:{id:string;username:string;email:string}; refresh:string; token:string; }
const seeds=():{expired:Seed;replay:Seed}=>JSON.parse(fs.readFileSync(path.join(__dirname,'../.session-fixtures.json'),'utf8'));
test('cookies host-only con atributos y rutas exactas tras Caddy HTTPS',async({context})=>{
  const user=await createUser(context.request), page=await context.newPage();
  const response=page.waitForResponse(r=>r.url().endsWith('/api/auth/login')&&r.request().method()==='POST');
  await loginUI(page,user); const headers=await (await response).allHeaders();
  expect(headers['set-cookie']).not.toMatch(/Domain=/i);
  const values=await context.cookies();
  for(const [name,route] of [['refresh_token','/api/auth'],['media_token','/api/media']]){
    const cookie=values.find(c=>c.name===name)!;
    expect(cookie).toMatchObject({domain:'localhost',path:route,secure:true,httpOnly:true,sameSite:'Strict'});
  }
  expect(await page.evaluate(()=>document.cookie)).not.toMatch(/refresh_token|media_token/);
});
test('dos páginas comparten cookie rotada sin ampliar el límite absoluto',async({context})=>{
  const user=await createUser(context.request), first=await context.newPage(), second=await context.newPage();
  await loginUI(first,user); await second.goto('/login');
  const before=(await context.cookies()).find(c=>c.name==='refresh_token')!;
  const result=await second.evaluate(async()=>{
    const r=await fetch('/api/auth/refresh',{method:'POST',headers:{'X-Requested-With':'XMLHttpRequest'}});
    return {status:r.status,body:await r.json()};
  });
  expect(result.status).toBe(200); expect(result.body.token).toBeTruthy();
  const after=(await context.cookies()).find(c=>c.name==='refresh_token')!;
  expect(after.value).not.toBe(before.value);
  // El navegador ajusta la caducidad según la cabecera Date del servidor.
  expect(Math.abs(after.expires - before.expires)).toBeLessThanOrEqual(2);
  const check=await first.evaluate(async token=>(await fetch('/api/account/profile',{headers:{Authorization:'Bearer '+token}})).status,result.body.token);
  expect(check).toBe(200);
  for(const page of [first,second]){
    const storage=await page.evaluate(()=>JSON.stringify({local:{...localStorage},session:{...sessionStorage}}));
    expect(storage).not.toContain(after.value); expect(storage).not.toContain(result.body.token);
  }
});
test('reutilizar un refresh consumido revoca la familia en ambas páginas',async({context})=>{
  const seed=seeds().replay, first=await context.newPage(), second=await context.newPage();
  await first.goto('/login'); await second.goto('/login');
  await context.addCookies([{name:'refresh_token',value:seed.refresh,domain:'localhost',path:'/api/auth',secure:true,httpOnly:true,sameSite:'Strict',expires:Date.now()/1000+60}]);
  const replay=await first.evaluate(async()=>{
    const r=await fetch('/api/auth/refresh',{method:'POST',headers:{'X-Requested-With':'XMLHttpRequest'}});
    return {status:r.status,body:await r.json()};
  });
  expect(replay.status).toBe(401); expect(replay.body.token).toBeUndefined();
  for (const page of [first, second]) {
    const profile = await page.evaluate(async token => {
      const response = await fetch('/api/account/profile', {
        headers: { Authorization: 'Bearer ' + token },
      });
      return { status: response.status, body: await response.json() };
    }, seed.token);
    expect(profile.status).toBe(401);
    expect(profile.body.code).toBe('SESSION_REVOKED');
  }
});
test('el límite absoluto del servidor termina el arranque en dos páginas',async({context})=>{
  const seed=seeds().expired, first=await context.newPage(), second=await context.newPage();
  await first.goto('/login'); await second.goto('/login');
  await first.evaluate(user=>localStorage.setItem('user',JSON.stringify(user)),seed.user);
  // La cookie se mantiene en el navegador para demostrar el rechazo por la fecha SQL.
  await context.addCookies([{name:'refresh_token',value:seed.refresh,domain:'localhost',path:'/api/auth',secure:true,httpOnly:true,sameSite:'Strict',expires:Date.now()/1000+60}]);
  const rejected=first.waitForResponse(r=>r.url().endsWith('/api/auth/refresh'));
  await first.goto('/notes'); expect((await rejected).status()).toBe(401);
  await second.goto('/notes');
  await expect(first).toHaveURL(/\/login$/); await expect(second).toHaveURL(/\/login$/);
  expect((await context.request.post('/api/auth/refresh',{headers:XRW})).status()).toBe(401);
});
test('logout propaga cierre y la cookie desaparece en sus dos rutas',async({context})=>{
  const user=await createUser(context.request), first=await context.newPage(), second=await context.newPage();
  const login=first.waitForResponse(r=>r.url().endsWith('/api/auth/login')&&r.request().method()==='POST');
  await loginUI(first,user); const token=(await (await login).json()).token;
  await second.goto('/notes'); await expect(second.getByPlaceholder('Añade una nota...')).toBeVisible();
  const logout=first.waitForResponse(r=>r.url().endsWith('/api/auth/logout'));
  await first.getByRole('button',{name:'Menú de usuario'}).click();
  await first.getByRole('menuitem',{name:'Cerrar Sesión'}).click();
  expect((await logout).status()).toBe(200);
  await expect(first).toHaveURL(/\/login$/); await expect(second).toHaveURL(/\/login$/);
  expect((await context.cookies()).filter(c=>['refresh_token','media_token'].includes(c.name))).toEqual([]);
  expect((await context.request.get('/api/account/profile',{headers:{Authorization:'Bearer '+token}})).status()).toBe(401);
});
~~~

- [ ] **Step 2: Ejecutar el rojo.**

~~~bash
bash scripts/e2e.sh
~~~

Esperado: código 1 porque los dos casos de reloj requieren el fixture aún no provisionado. Este rojo acredita la preparación pendiente, no es evidencia de una vulnerabilidad. Las otras tres pruebas ya deben pasar con 8.4; si fallan, corregir el contrato correspondiente antes de seguir. El script existente no admite filtro: ejecuta todo Chromium y después tras-recrear; no inventar flags para seleccionar este spec.

- [ ] **Step 3: Implementación mínima.** En `.gitignore`, añadir exactamente:

~~~gitignore
e2e/.session-fixtures.json
~~~

En `scripts/e2e.sh`, sustituir el trap de A por:

~~~bash
cleanup() {
  rm -f e2e/.session-fixtures.json
  "${DC[@]}" down -v --remove-orphans
}
trap cleanup EXIT
~~~

Inmediatamente después de `"${DC[@]}" up -d --build --wait`, antes de la función `pw`, insertar el bloque completo siguiente:

~~~bash
umask 077
"${DC[@]}" exec -T backend node <<'JS' > e2e/.session-fixtures.json
const { randomUUID } = require('node:crypto');
const bcrypt = require('bcrypt');
const { pool } = require('./dist/database');
const { createSessionService } = require('./dist/services/sessions');
async function seed(age, rotate) {
  const suffix = randomUUID().replace(/-/g,'').slice(0,16);
  const username = 'b8_' + suffix, email = username + '@example.test';
  const password = 'Solo-e2e-1A';
  await pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3)',[username,email,await bcrypt.hash(password,4)]);
  const now = new Date(Date.now()-age);
  const service = createSessionService(pool,()=>now);
  const initial = await service.login(email,password);
  const current = rotate ? await service.rotate(initial.refresh) : initial;
  return {user:initial.user,refresh:initial.refresh,token:current.token};
}
(async()=>{
  try {
    if(process.env.DB_NAME!=='olympus_e2e') throw new Error('base_no_sintetica');
    const expired=await seed(604801000,false), replay=await seed(6000,true);
    process.stdout.write(JSON.stringify({expired,replay}));
  } catch {
    process.stderr.write('No se pudieron preparar las sesiones sintéticas\n');
    process.exitCode=1;
  } finally { await pool.end(); }
})();
JS
~~~

En `e2e/tests/sesion-coordinada.spec.ts`, **depends on B7 as merged**, sustituir el handler de `context.route('**/api/auth/refresh', ...)` dentro del bucle de modos `red` y `respuesta perdida` por este bloque. Mantener todos los nombres, las dos páginas, el límite de dos peticiones y las aserciones de limpieza de B7. La primera respuesta perdida debe haber rotado realmente; una segunda petición con la cookie anterior puede recibir conflicto o revocación en el servidor nuevo:

~~~ts
await context.route('**/api/auth/refresh', async route => {
  const ordinal = ++refreshes;
  if (mode === 'respuesta perdida') {
    const response = await route.fetch();
    if (ordinal === 1) {
      expect(response.status()).toBe(200);
    } else {
      expect([200,409,401]).toContain(response.status());
    }
  }
  await route.abort('failed');
});
~~~

Las credenciales de este JSON pertenecen exclusivamente a usuarios aleatorios de la base desechable y el trap retira el archivo incluso ante fallo. El reloj no se cambia en la API ni en el navegador. No modificar `e2e/Caddyfile`, `ignoreHTTPSErrors`, Secure, `docker-compose.e2e.yml` ni los helpers existentes. El fixture de replay no se comparte entre tests; cada uno de los dos objetos tiene un único consumidor.

- [ ] **Step 4: Ejecutar el verde.**

~~~bash
bash scripts/e2e.sh
~~~

Esperado: código 0, B7-E Chromium +5 y el mismo caso tras-recrear; ningún caso previo perdido. Se conserva la suite B7 de 401 simultáneos, respuesta perdida, logout tardío y medios. Delta de tarea navegador +5, restantes 0. Acumulado final sobre B7: backend +1 suite/+10 casos, PG +4/+40, frontend +1/+6, Chromium +5, tras-recrear +0. No recalcular una cifra absoluta hasta registrar el resultado real de B7 y cualquier A11 integrado.

- [ ] **Step 5: Formato y tipos.**

~~~bash
(cd backend && npx prettier --write ../e2e/tests/sesiones-persistidas.spec.ts ../e2e/tests/sesion-coordinada.spec.ts)
(cd e2e && npx tsc --noEmit)
bash -n scripts/e2e.sh
git diff --check
~~~

Esperado: código 0 en los cuatro comandos. Bash se comprueba sintácticamente; no añadir un formateador ni dependencias. El formato de backend/frontend y sus typechecks ya están en el gate final.

- [ ] **Step 6: Commit.**

~~~bash
git add e2e/tests/sesiones-persistidas.spec.ts e2e/tests/sesion-coordinada.spec.ts scripts/e2e.sh .gitignore
git -c user.name=Codex -c user.email=codex@localhost commit -m "test(seguridad): verifica sesiones persistidas en dos pestañas sobre HTTPS"
~~~

Esperado: commit de cuatro archivos, sin fixture generado ni informe Playwright. Claude registra el resultado completo de e2e y ejecuta el gate del candidato sobre `git archive` con `scripts/gate.sh`; el runner contiene sus instalaciones y no se ejecuta en este turno documental. Revisión de Claude y OK de Nix antes de integrar, sin push. Si el merge final cambia el árbol, gate y e2e completos una vez sobre ese merge. B8 no da por completados B9, B11 ni el corte final.

## Incremento 9. Reset atómico y revocación conjunta

**Base, rama y aceptación:** `lavado-b/09-reset` desde `lavado` en `27aaf2ef980a7be893741767aa3fb23beaf661d7`. Crear la rama de implementación con `git switch -c lavado-b/09-reset 27aaf2ef980a7be893741767aa3fb23beaf661d7`: esperado código 0 y esa base. Entra en lavado después del gate sobre `git archive`, e2e, revisión de Claude y OK de Nix. No push. Si lavado avanza, incorporarlo mediante merge, sin rebase, y aceptar el commit resultante. Este turno es documental: no ejecutar instalaciones, pruebas ni los comandos de construcción que siguen.

**Goal:** Emitir secretos aleatorios de 256 bits, guardar únicamente SHA-256, caducar a los 3600000 ms y confirmar consumo, contraseña, incremento de `auth_version`, revocación de todas las sesiones e invalidación de hermanos en una transacción. La validación previa no consume. Conservar el fragmento y los POST de B2, las barreras de B7 y las regresiones de logout y refresh de B8 y del hotfix.

**Interfaces disponibles:** A2 entrega `createTestDb`, `openSharingFixture` y runner con lock y ledger; A8 entrega Vitest con `mockReset: true`; A9 entrega límites configurables, `scripts/gate.sh`, `scripts/e2e.sh`, `createUser`, `apiToken`, `loginUI`, `XRW` y `latestMailTo`; A10 entrega el scheduler drenable y A11 la recuperación. La espera de A del resumen ya está satisfecha. `scripts/e2e.sh` no acepta filtros y ejecuta Chromium y después `tras-recrear`, sobre el Caddy HTTPS existente. No cambiar Caddy, puertos, cookies Secure ni el contrato de shutdown.

**Migración y producción:** no crear 007. La 006 ya tiene `digest`, `user_id`, `created_at`, `expires_at`, `used_at` e `invalidated_at` con `timestamptz`, PK, FK e índice por usuario. El volumen de limpieza queda acotado sin otro índice obligatorio; no justificar una migración por renombrar o volver a crear la tabla. Las migraciones 004 a 006 y su manifiesto permanecen inmutables. La tabla antigua, vaciada por 006, queda sin lectores ni escritores de autenticación o limpieza. El preflight conserva su lector de solo recuentos en `preflightMetrics.ts` para ejecutar el inventario de la spec 5.9 con el código final contra la base anterior a 006. Sus fixtures y las migraciones históricas, el manifiesto y las pruebas de ledger son excepciones justificadas a la auditoría. La retirada de ese lector y de la tabla pertenece a B15, conservando el inventario previo al corte único. Conforme a `a5_single_deployment_2026_12_16`, las migraciones de producción solo se ejecutan dentro del único corte al terminar B, con escrituras paradas, API anterior detenida, trabajos drenados y copia consistente. Una necesidad de esquema descubierta al implementar exige explicar qué no cubre 006 y escribir una nueva 007 con lock, ledger y pruebas `test:pg`, sin editar 006.

**Bloqueos, tiempo y retención:** localizar el usuario mediante el digest no lo autoriza. Bloquear usuario, sesiones por id y digests por digest; después consultar el reloj y comprobar de nuevo con UPDATE condicional. Emisión bloquea usuario y sus digests. El cálculo bcrypt se hace dentro del bloqueo para que no haya comprobaciones obsoletas. El correo se envía después de COMMIT. Un envío fallido conserva la misma respuesta genérica; la cola duradera es de C. Un digest usado o invalidado se retiene hasta su `expires_at` original, nunca se elimina por `used_at` o `invalidated_at`. Hasta ese límite permite reconocer reutilización; después cualquier presentación sigue denegada por ausencia o caducidad. La limpieza de reset no toca el linaje de refresh, que B8 retiene hasta el límite absoluto de la sesión.

**Ejecución y recuentos:** Node 24, 3 GiB; un comando de comprobación cada vez. Claude prepara dependencias y PostgreSQL desechable con `DB_*`, `NODE_ENV=test` y `JWT_SECRET` sintéticos como en el gate existente. Los comandos dirigidos de `test:pg` que se enumeran en las tareas usan PostgreSQL real y fallan si falta; nunca doblar BEGIN, COMMIT, ROLLBACK ni sus consultas. Los mocks de correo y de servicios en unitarias solo comprueban transporte. Cada rojo y verde corresponde a un árbol diferente y se registra una vez con el commit; no repetir una ejecución en un commit sin cambios. Los resultados siguientes son expectativas, no pruebas ejecutadas en este turno.

| Al terminar | backend test:ci | test:pg | frontend | Chromium + tras-recrear |
| --- | --- | --- | --- | --- |
| Base | 55/605 | 13/168 | 37/214 | 23 + 1 |
| 9.1 | 55/605 | 14/173 | 37/214 | 23 + 1 |
| 9.2 | 55/609 | 15/183 | 37/214 | 23 + 1 |
| 9.3 | 55/609 | 16/189 | 37/214 | 23 + 1 |
| 9.4 | 55/610 | 16/191 | 37/214 | 23 + 1 |
| 9.5 | 55/610 | 16/191 | 37/224 | 23 + 1 |
| 9.6 | 55/610 | 16/191 | 37/224 | 26 + 1 |

No borrar casos para alcanzar estos números. Los diez casos antiguos del controlador se trasladan al contrato de servicio y cuatro se añaden; los cambios de expectativa se detallan en 9.2. Los logs nuevos son literales de categoría cerrada. `logSinks.test.ts` se conserva sin ampliar `safe`; nunca registrar `error.message`, tokens, cuerpos, cookies o cabeceras, conforme a `b2m_log_clash_closed_category_2026_12_08`.

### Task 9.1: Servicio de reset y revocación compartida con B8

**Files:** crear `backend/src/services/passwordReset.ts` y `backend/src/__tests__/pg/passwordReset.test.ts`; modificar `backend/src/services/sessions.ts` y `backend/src/__tests__/pg/sessions.test.ts`.

**Interfaces:** Consumes: tabla de 006, `opaque`, `digest`, `sessionClock`, `createSessionService` y bloqueo por usuario de B8. Produces: `createPasswordResetService(db, clock)`, singleton `passwordResets`, `issue(email)`, `validate(token)`, `confirm(token, password)` y `revokeUserCredentials(client, userId, now)`. Delta: PG +1 archivo/+5 casos, resto cero; acumulado en la tabla.

- [ ] **Step 1: Escribir la prueba que falla.** Crear `passwordReset.test.ts` completo:

```ts
import bcrypt from 'bcrypt';
import { createTestDb, TestDb } from '../helpers/testDb';
import { createPasswordResetService } from '../../services/passwordReset';
import { createSessionService } from '../../services/sessions';
import { digest, opaque, readAccess } from '../../services/sessionCredentials';
let db: TestDb, now: Date, id: string;
let resets: ReturnType<typeof createPasswordResetService>;
let sessions: ReturnType<typeof createSessionService>;
const email = 'ana@example.test', password = ' Clave123 ';
beforeAll(async () => { db = await createTestDb(); });
beforeEach(async () => {
  await db.pool.query('TRUNCATE users CASCADE');
  now = new Date('2026-12-16T12:00:00Z');
  resets = createPasswordResetService(db.pool, () => now);
  sessions = createSessionService(db.pool, () => now);
  id = (await db.pool.query(
    'INSERT INTO users(username,email,password) VALUES($1,$2,$3) RETURNING id',
    ['Ana', email, await bcrypt.hash(password, 4)]
  )).rows[0].id;
});
afterAll(async () => { await db.drop(); });
it('emite 256 bits, guarda solo digest y caduca en una hora', async () => {
  const a = (await resets.issue(' ANA@example.test '))!;
  expect(a.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(a.email).toBe(email);
  expect(a.expiresAt.getTime() - now.getTime()).toBe(3600000);
  const rows = (await db.pool.query('SELECT * FROM auth_reset_digests')).rows;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ digest: digest(a.token), user_id: id, created_at: now,
    expires_at: a.expiresAt, used_at: null, invalidated_at: null });
  expect(JSON.stringify(rows).includes(a.token)).toBe(false);
  expect(await resets.issue('ausente@example.test')).toBeUndefined();
  expect((await db.pool.query('SELECT count(*)::int n FROM auth_reset_digests')).rows[0].n).toBe(1);
});
it('otra emisión invalida hermanos; validar repetidamente no consume ni cierra sesiones', async () => {
  const login = await sessions.login(email, password);
  const a = (await resets.issue(email))!, b = (await resets.issue(email))!;
  expect(a.token === b.token).toBe(false);
  expect(await resets.validate(a.token)).toBe(false);
  expect(await resets.validate(b.token)).toBe(true);
  expect(await resets.validate(b.token)).toBe(true);
  expect((await db.pool.query('SELECT used_at FROM auth_reset_digests WHERE digest=$1', [digest(b.token)])).rows[0].used_at).toBeNull();
  await expect(sessions.authorize(readAccess(login.token, now))).resolves.toMatchObject({ id });
});
it('vence exactamente a los 3600000 ms con reloj inyectado', async () => {
  const a = (await resets.issue(email))!;
  now = new Date(a.expiresAt.getTime() - 1);
  expect(await resets.validate(a.token)).toBe(true);
  now = a.expiresAt;
  expect(await resets.validate(a.token)).toBe(false);
  await expect(resets.confirm(a.token, 'Nueva123')).rejects.toMatchObject({ code: 'RESET_INVALID' });
});
it('confirma contraseña literal, versión, sesiones y hermanos conjuntamente', async () => {
  const a = await sessions.login(email, password), b = await sessions.login(email, password);
  const reset = (await resets.issue(email))!, sibling = opaque();
  await db.pool.query('INSERT INTO auth_reset_digests(digest,user_id,created_at,expires_at) VALUES($1,$2,$3,$4)',
    [digest(sibling), id, now, reset.expiresAt]);
  await resets.confirm(reset.token, ' Nueva123 ');
  const u = (await db.pool.query('SELECT password,auth_version FROM users WHERE id=$1', [id])).rows[0];
  expect(u.auth_version).toBe(2);
  expect(await bcrypt.compare(' Nueva123 ', u.password)).toBe(true);
  expect(await bcrypt.compare('Nueva123', u.password)).toBe(false);
  for (const grant of [a, b]) {
    await expect(sessions.authorize(readAccess(grant.token, now))).rejects.toMatchObject({ statusCode: 401 });
    await expect(sessions.rotate(grant.refresh)).rejects.toMatchObject({ statusCode: 401 });
  }
  expect(await resets.validate(sibling)).toBe(false);
  await expect(resets.confirm(reset.token, 'Otra123')).rejects.toMatchObject({ code: 'RESET_INVALID' });
  const rows = (await db.pool.query('SELECT * FROM auth_reset_digests ORDER BY digest')).rows;
  expect(rows).toHaveLength(2);
  expect(rows.every(r => r.invalidated_at.getTime() === now.getTime())).toBe(true);
  expect(rows.find(r => r.digest === digest(reset.token)).used_at).toEqual(now);
  await expect(sessions.login(email, ' Nueva123 ')).resolves.toBeDefined();
});
it('acceso, media y refresh no sirven como reset aunque compartan usuario', async () => {
  const a = await sessions.login(email, password);
  for (const token of [a.token, a.media, a.refresh, '', 'a'.repeat(80)]) {
    expect(await resets.validate(token)).toBe(false);
    await expect(resets.confirm(token, 'Nueva123')).rejects.toMatchObject({ code: 'RESET_INVALID' });
  }
});
```

En el caso `it` de `pg/sessions.test.ts`, renombrar `cambiar contraseña revoca sesiones, resets reservados y resets heredados` a `cambiar contraseña revoca sesiones y digests de reset`. Retirar únicamente el INSERT y el SELECT de `password_reset_tokens` y añadir estas aserciones tras las que verifican versión y revocación. Son guardas de regresión: ya pasan sobre el código de `27aaf2e` y se esperan verdes antes de 9.1. El vaciado heredado queda cubierto por la prueba de 006, que se conserva intacta:

```ts
expect((await db.pool.query('SELECT count(*)::int n FROM auth_reset_digests WHERE invalidated_at IS NULL')).rows[0].n).toBe(0);
await expect(svc.rotate(a.refresh)).rejects.toMatchObject({ statusCode: 401 });
await expect(svc.rotate(b.refresh)).rejects.toMatchObject({ statusCode: 401 });
```

Excepción específica de B9 a la regla común de nombres: Claude añade `--allow-missing-tests 'backend: npm run test:pg'` al comparador únicamente para el renombre anterior, con nombre antiguo y nuevo registrados y el mismo archivo y número de casos. No admite pérdidas adicionales; se retira la opción tras aceptar B9. El rojo de esta tarea pertenece al servicio nuevo, no a estas guardas.

- [ ] **Step 2: Ejecutar y observar el rojo.**

```bash
npm --prefix backend run test:pg -- --runTestsByPath src/__tests__/pg/passwordReset.test.ts
```

Esperado: código 1 por módulo `services/passwordReset` inexistente. No atribuir el fallo a conexión, tipos de mocks o dependencias ausentes.

- [ ] **Step 3: Implementación mínima.** En `sessions.ts`, insertar antes de `createSessionService` la función exportada siguiente. En `updateAccount`, conservar el UPDATE de usuario que ya incrementa `auth_version` y sustituir el cuerpo de `if (changed)` por `await revokeUserCredentials(c, u.id, now);`. Así cambio de contraseña y reset usan la misma revocación; no hay DELETE heredado.

```ts
// El llamante tiene usuario y sesiones bloqueados, dentro de su transacción.
export async function revokeUserCredentials(c: PoolClient, userId: string, now: Date): Promise<void> {
  await c.query('SELECT digest FROM auth_reset_digests WHERE user_id=$1 ORDER BY digest FOR UPDATE', [userId]);
  await c.query('UPDATE auth_sessions SET revoked_at=COALESCE(revoked_at,$2) WHERE user_id=$1', [userId, now]);
  await c.query('UPDATE auth_reset_digests SET invalidated_at=COALESCE(invalidated_at,$2) WHERE user_id=$1', [userId, now]);
}
```

Crear `passwordReset.ts` completo:

```ts
import bcrypt from 'bcrypt';
import { Pool, PoolClient } from 'pg';
import { pool } from '../database';
import { AppError, BadRequestError, ServiceUnavailableError } from '../errors/AppError';
import { digest, opaque, sessionClock } from './sessionCredentials';
import { revokeUserCredentials } from './sessions';
const invalid = () => new BadRequestError('Enlace inválido o expirado', 'RESET_INVALID');
const usable = (raw: unknown): raw is string => typeof raw === 'string' && /^[A-Za-z0-9_-]{43}$/.test(raw);
export function createPasswordResetService(db: Pool, clock: () => Date = () => sessionClock.now()) {
  async function database<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); }
    catch (error) {
      if (error instanceof AppError) { throw error; }
      throw new ServiceUnavailableError('Servicio temporalmente no disponible', 'RESET_UNAVAILABLE');
    }
  }
  async function tx<T>(work: (c: PoolClient) => Promise<T>): Promise<T> {
    return database(async () => {
      const c = await db.connect();
      try {
        await c.query('BEGIN');
        const result = await work(c);
        await c.query('COMMIT');
        return result;
      } catch (error) {
        await c.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally { c.release(); }
    });
  }
  return {
    issue: (email: string) => tx(async c => {
      const u = (await c.query<{ id: string; email: string; username: string }>(
        'SELECT id,email_key AS email,username FROM users WHERE email_key = lower(btrim($1)) FOR UPDATE', [email]
      )).rows[0];
      if (!u) { return undefined; }
      await c.query('SELECT digest FROM auth_reset_digests WHERE user_id=$1 ORDER BY digest FOR UPDATE', [u.id]);
      const now = clock(), expiresAt = new Date(now.getTime() + 3600000), token = opaque();
      await c.query('UPDATE auth_reset_digests SET invalidated_at=COALESCE(invalidated_at,$2) WHERE user_id=$1', [u.id, now]);
      await c.query('INSERT INTO auth_reset_digests(digest,user_id,created_at,expires_at) VALUES($1,$2,$3,$4)',
        [digest(token), u.id, now, expiresAt]);
      return { email: u.email, username: u.username, token, expiresAt };
    }),
    validate: (raw: string) => database(async () => {
      if (!usable(raw)) { return false; }
      const r = await db.query('SELECT 1 FROM auth_reset_digests WHERE digest=$1 AND used_at IS NULL AND invalidated_at IS NULL AND expires_at>$2', [digest(raw), clock()]);
      return r.rowCount === 1;
    }),
    confirm: (raw: string, password: string) => tx(async c => {
      if (!usable(raw)) { throw invalid(); }
      const key = digest(raw);
      const found = (await c.query<{ user_id: string }>('SELECT user_id FROM auth_reset_digests WHERE digest=$1', [key])).rows[0];
      if (!found) { throw invalid(); }
      const user = await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [found.user_id]);
      if (!user.rowCount) { throw invalid(); }
      await c.query('SELECT id FROM auth_sessions WHERE user_id=$1 ORDER BY id FOR UPDATE', [found.user_id]);
      await c.query('SELECT digest FROM auth_reset_digests WHERE user_id=$1 ORDER BY digest FOR UPDATE', [found.user_id]);
      const now = clock();
      const consumed = await c.query('UPDATE auth_reset_digests SET used_at=$3 WHERE digest=$1 AND user_id=$2 AND used_at IS NULL AND invalidated_at IS NULL AND expires_at>$3 RETURNING digest', [key, found.user_id, now]);
      if (consumed.rowCount !== 1) { throw invalid(); }
      const hash = await bcrypt.hash(password, 10);
      await c.query('UPDATE users SET password=$2,auth_version=auth_version+1,updated_at=$3 WHERE id=$1', [found.user_id, hash, now]);
      await revokeUserCredentials(c, found.user_id, now);
    }),
  };
}
export const passwordResets = createPasswordResetService(pool);
```

- [ ] **Step 4: Ejecutar y observar el verde.**

```bash
npm --prefix backend run test:pg -- --runTestsByPath src/__tests__/pg/passwordReset.test.ts src/__tests__/pg/sessions.test.ts
```

Esperado: código 0, cinco casos nuevos y todos los casos de sesiones verdes, incluidos rollback, logout frente a rotación y cambio frente a login/refresh. Delta PG +5.

- [ ] **Step 5: Prettier y tipos, secuencialmente.**

```bash
cd backend
npx prettier --write src/services/passwordReset.ts src/services/sessions.ts src/__tests__/pg/passwordReset.test.ts src/__tests__/pg/sessions.test.ts
npm run typecheck
cd ..
```

Esperado: ambos comandos código 0, ningún diagnóstico TypeScript.

- [ ] **Step 6: Commit.**

```bash
git add backend/src/services/passwordReset.ts backend/src/services/sessions.ts backend/src/__tests__/pg/passwordReset.test.ts backend/src/__tests__/pg/sessions.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(auth): hace atómico el reset y comparte la revocación"
```

Esperado: commit creado con los cuatro archivos y resultado dirigido registrado por Claude.

### Task 9.2: Adaptador HTTP, respuesta genérica y carreras reales

**Files:** modificar `backend/src/controllers/passwordController.ts`, `backend/src/__tests__/password.controller.test.ts` y `backend/src/__tests__/resetTransport.test.ts`; crear `backend/src/__tests__/pg/resetHttp.test.ts`. Consumir sin modificar `passwordRoutes.ts`, `emailService.ts`, `urlHelpers.ts` y sus pruebas de privacidad.

**Interfaces:** Consumes: servicio 9.1, rutas POST y validadores existentes, `sendPasswordResetEmail` que devuelve boolean, `clearSessionCookies` y `openSharingFixture`. Produces: solicitud siempre genérica tras entrada válida, validación 200/400, consumo 200/400, fallo temporal 503 y borrado de ambas cookies solo al confirmar. Delta: unitarias +4 casos, PG +1 archivo/+10 casos. No confundir las respuestas de entrada inválida de zod con errores de disponibilidad.

- [ ] **Step 1: Escribir las pruebas que fallan.** Sustituir `password.controller.test.ts` por este archivo completo. Conservar los diez nombres completos y sus grupos para que el gate pueda seguir cada regresión, incluidos los dos títulos históricos que mencionan dos consultas y 500. Las aserciones de esos dos casos pasan a comprobar el servicio y la respuesta 200 genérica exigida por la spec. La atomicidad se acredita en PostgreSQL, no con el antiguo doble de SQL. Añadir cuatro casos sin retirar ninguno:

```ts
import { Request, Response } from 'express';
import { passwordController } from '../controllers/passwordController';
import { passwordResets } from '../services/passwordReset';
import { emailService } from '../services/emailService';
import { BadRequestError } from '../errors/AppError';
import logger from '../config/logger';
jest.mock('../services/passwordReset', () => ({ passwordResets: { issue: jest.fn(), validate: jest.fn(), confirm: jest.fn() } }));
jest.mock('../services/emailService', () => ({ emailService: { sendPasswordResetEmail: jest.fn() } }));
jest.mock('../config/logger', () => ({ __esModule: true, default: { error: jest.fn() } }));
const generic = { message: 'Si tu correo está registrado, recibirás un enlace para restablecer tu contraseña' };
const token = 'a'.repeat(43), email = 'ana@example.test';
const req = (body: object) => ({ body }) as Request;
const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis(), clearCookie: jest.fn().mockReturnThis() });
beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(passwordResets.issue).mockResolvedValue({ token, email, username: 'Ana', expiresAt: new Date() });
  jest.mocked(passwordResets.validate).mockResolvedValue(true);
  jest.mocked(passwordResets.confirm).mockResolvedValue(undefined);
  jest.mocked(emailService.sendPasswordResetEmail).mockResolvedValue(true);
});
describe('passwordController', () => {
describe('requestReset', () => {
it('returns 400 when email is missing', async () => {
  const r = response(); await passwordController.requestReset(req({}), r as unknown as Response);
  expect(r.status).toHaveBeenCalledWith(400);
  expect(passwordResets.issue).not.toHaveBeenCalled();
});
it('returns 200 with generic message when email does not exist in DB', async () => {
  jest.mocked(passwordResets.issue).mockResolvedValue(undefined);
  const r = response(); await passwordController.requestReset(req({ email }), r as unknown as Response);
  expect(r.status).toHaveBeenCalledWith(200); expect(r.json).toHaveBeenCalledWith(generic);
  expect(emailService.sendPasswordResetEmail).not.toHaveBeenCalled();
});
it('generates token, executes 2 queries and sends email when email exists', async () => {
  const r = response(); await passwordController.requestReset(req({ email }), r as unknown as Response);
  expect(passwordResets.issue).toHaveBeenCalledWith(email);
  expect(emailService.sendPasswordResetEmail).toHaveBeenCalledWith(email, token, 'Ana');
  expect(r.json).toHaveBeenCalledWith(generic);
});
it('returns 500 on database error', async () => {
  jest.mocked(passwordResets.issue).mockRejectedValue(new Error(token));
  const r = response(); await passwordController.requestReset(req({ email }), r as unknown as Response);
  expect(r.status).toHaveBeenCalledWith(200); expect(r.json).toHaveBeenCalledWith(generic);
  expect(JSON.stringify(jest.mocked(logger.error).mock.calls).includes(token)).toBe(false);
});
});
describe('validateToken', () => {
it('returns 400 when token param is undefined (query returns empty)', async () => {
  const r = response(); await passwordController.validateToken(req({}), r as unknown as Response);
  expect(r.status).toHaveBeenCalledWith(400); expect(r.json).toHaveBeenCalledWith({ valid: false });
});
it('returns 400 when token is not found or expired', async () => {
  jest.mocked(passwordResets.validate).mockResolvedValue(false);
  const r = response(); await passwordController.validateToken(req({ token }), r as unknown as Response);
  expect(r.status).toHaveBeenCalledWith(400);
});
it('returns 200 with valid: true when token is valid', async () => {
  const r = response(); await passwordController.validateToken(req({ token }), r as unknown as Response);
  expect(r.json).toHaveBeenCalledWith({ valid: true }); expect(passwordResets.confirm).not.toHaveBeenCalled();
});
});
describe('resetPassword', () => {
it('returns 400 when token or newPassword is missing', async () => {
  const r = response(); await passwordController.resetPassword(req({ token }), r as unknown as Response);
  expect(r.status).toHaveBeenCalledWith(400); expect(passwordResets.confirm).not.toHaveBeenCalled();
});
it('returns 400 when token does not exist in DB', async () => {
  jest.mocked(passwordResets.confirm).mockRejectedValue(new BadRequestError('Enlace inválido', 'RESET_INVALID'));
  const r = response(); await passwordController.resetPassword(req({ token, newPassword: 'Nueva123' }), r as unknown as Response);
  expect(r.status).toHaveBeenCalledWith(400); expect(r.clearCookie).not.toHaveBeenCalled();
});
it('returns 200, updates password and marks token as used when valid', async () => {
  const r = response(); await passwordController.resetPassword(req({ token, newPassword: ' Nueva123 ' }), r as unknown as Response);
  expect(passwordResets.confirm).toHaveBeenCalledWith(token, ' Nueva123 ');
  expect(r.json).toHaveBeenCalledWith({ message: 'Contraseña actualizada correctamente', reloginRequired: true });
  for (const [name, path] of [['refresh_token', '/api/auth'], ['media_token', '/api/media']]) {
    expect(r.clearCookie).toHaveBeenCalledWith(name, { path, secure: true, httpOnly: true, sameSite: 'strict' });
  }
});
});
it.each(['false', 'throw'])('fallo de correo %s no revela cuenta ni token', async mode => {
  if (mode === 'false') { jest.mocked(emailService.sendPasswordResetEmail).mockResolvedValue(false); }
  else { jest.mocked(emailService.sendPasswordResetEmail).mockRejectedValue(new Error(token)); }
  const r = response(); await passwordController.requestReset(req({ email }), r as unknown as Response);
  expect(r.status).toHaveBeenCalledWith(200); expect(r.json).toHaveBeenCalledWith(generic);
  expect(logger.error).toHaveBeenCalled();
  expect(JSON.stringify(jest.mocked(logger.error).mock.calls).includes(token)).toBe(false);
});
it('fallo de validación es temporal', async () => {
  jest.mocked(passwordResets.validate).mockRejectedValue(new Error(token));
  const r = response(); await passwordController.validateToken(req({ token }), r as unknown as Response);
  expect(r.status).toHaveBeenCalledWith(503); expect(r.json).toHaveBeenCalledWith({ error: 'Servicio temporalmente no disponible', code: 'RESET_UNAVAILABLE' });
});
it('fallo de confirmación es temporal y no limpia cookies', async () => {
  jest.mocked(passwordResets.confirm).mockRejectedValue(new Error(token));
  const r = response(); await passwordController.resetPassword(req({ token, newPassword: 'Nueva123' }), r as unknown as Response);
  expect(r.status).toHaveBeenCalledWith(503); expect(r.clearCookie).not.toHaveBeenCalled();
});
});
```

Sustituir `resetTransport.test.ts` completo, conservando su único caso y título:

```ts
import express from 'express';
import request from 'supertest';
import passwordRoutes from '../routes/passwordRoutes';
import { passwordResets } from '../services/passwordReset';
import { getPasswordResetUrl } from '../utils/urlHelpers';
import { notFoundHandler, errorHandler } from '../middleware/errorHandler';
jest.mock('../services/passwordReset', () => ({ passwordResets: { issue: jest.fn(), validate: jest.fn(), confirm: jest.fn() } }));
jest.mock('../services/emailService', () => ({ emailService: { sendPasswordResetEmail: jest.fn() } }));
it('enlace y validación no llevan token en path ni query', async () => {
  const token = 'a'.repeat(43), link = new URL(getPasswordResetUrl(token));
  expect(link.pathname).toBe('/reset-password'); expect(link.search).toBe('');
  expect(link.hash).toBe('#token=' + token);
  jest.mocked(passwordResets.validate).mockResolvedValue(true);
  const app = express(); app.use(express.json(), passwordRoutes, notFoundHandler, errorHandler);
  expect((await request(app).post('/validate-token').send({ token })).body).toEqual({ valid: true });
  const old = await request(app).get('/validate-token/' + token);
  expect(old.status).toBe(404); expect(JSON.stringify(old.body).includes(token)).toBe(false);
});
```

Crear `pg/resetHttp.test.ts` completo. Los únicos dobles son reloj y envío; todo SQL y toda transacción pasan por PostgreSQL real. El trigger y `pg_blocking_pids` fijan los dos órdenes de carrera, sin dormir. El plazo de cinco segundos del sondeo solo evita que una prueba rota se cuelgue; no decide el orden:

```ts
import request from 'supertest';
import bcrypt from 'bcrypt';
import { openSharingFixture, SharingFixture } from '../helpers/sharingFixture';
import type { emailService } from '../../services/emailService';
let f: SharingFixture, now: Date, clock: { now(): Date }, id: string;
let mail: jest.SpyInstance, sent: string[];
const H = { 'X-Requested-With': 'XMLHttpRequest' }, email = 'ana@example.test';
const post = (path: string, body: object) => request(f.app).post('/api/password/' + path).set(H).send(body).then(r => r);
const issue = () => post('request-reset', { email });
const confirm = (token: string) => post('reset', { token, newPassword: 'Nueva123' });
const validate = (token: string) => post('validate-token', { token });
beforeAll(async () => {
  f = await openSharingFixture();
  clock = (await import('../../services/sessionCredentials')).sessionClock;
});
beforeEach(async () => {
  await f.db.pool.query('TRUNCATE users CASCADE');
  now = new Date('2026-12-16T12:00:00Z'); sent = [];
  jest.spyOn(clock, 'now').mockImplementation(() => now);
  const emails = (await import('../../services/emailService')).emailService;
  mail = jest.spyOn(emails, 'sendPasswordResetEmail').mockImplementation(async (_email, token) => { sent.push(token); return true; });
  id = (await f.db.pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3) RETURNING id',
    ['Ana', email, await bcrypt.hash('Clave123', 4)])).rows[0].id;
});
afterEach(async () => {
  await f.db.pool.query('DROP TRIGGER IF EXISTS b9_pause ON auth_reset_digests; DROP FUNCTION IF EXISTS b9_pause(); DROP TRIGGER IF EXISTS b9_fail ON auth_sessions; DROP TRIGGER IF EXISTS b9_fail ON auth_reset_digests; DROP FUNCTION IF EXISTS b9_fail()');
  jest.restoreAllMocks();
});
afterAll(async () => { await f.close(); });
async function blockedBy(pid: number): Promise<number> {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const r = await f.db.pool.query('SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))', [pid]);
    if (r.rows.length) { return r.rows[0].pid; }
  }
  throw new Error('bloqueo_no_observado');
}
async function fail(table: 'auth_sessions' | 'auth_reset_digests', event: 'UPDATE' | 'INSERT') {
  await f.db.pool.query(`CREATE FUNCTION b9_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo_sintetico'; END $$;
    CREATE TRIGGER b9_fail BEFORE ${event} ON ${table} FOR EACH ROW EXECUTE FUNCTION b9_fail()`);
}
it('dos confirmaciones HTTP simultáneas tienen exactamente un éxito', async () => {
  await issue(); const token = sent[0];
  const c = await f.db.pool.connect(); let a: Promise<request.Response> | undefined, b: Promise<request.Response> | undefined;
  try {
    await c.query('BEGIN'); await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [id]);
    const pid = (await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    a = confirm(token); const first = await blockedBy(pid);
    b = confirm(token);
    // La segunda espera directamente al dueño de la fila o al primer solicitante.
    const deadline = Date.now() + 5000;
    let queued = false;
    while (Date.now() < deadline) {
      const r = await f.db.pool.query('SELECT count(*)::int n FROM pg_stat_activity WHERE datname=current_database() AND pid<>$1 AND cardinality(pg_blocking_pids(pid))>0', [first]);
      if (r.rows[0].n >= 1) { queued = true; break; }
    }
    expect(queued).toBe(true);
    await c.query('COMMIT');
    const results = await Promise.all([a, b]);
    expect(results.map(r => r.status).sort()).toEqual([200, 400]);
    expect((await f.db.pool.query('SELECT auth_version FROM users WHERE id=$1', [id])).rows[0].auth_version).toBe(2);
    expect((await f.db.pool.query('SELECT count(*)::int n FROM auth_reset_digests WHERE used_at IS NOT NULL')).rows[0].n).toBe(1);
  } finally { await c.query('ROLLBACK'); c.release(); await Promise.allSettled([a, b]); }
});
it.each(['emision', 'confirmacion'])('serializa emisión y confirmación con %s primero', async first => {
  await issue(); const old = sent[0];
  const event = first === 'emision' ? 'INSERT' : 'UPDATE OF used_at';
  await f.db.pool.query(`CREATE FUNCTION b9_pause() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_advisory_xact_lock(9009); RETURN NEW; END $$;
    CREATE TRIGGER b9_pause BEFORE ${event} ON auth_reset_digests FOR EACH ROW EXECUTE FUNCTION b9_pause()`);
  const c = await f.db.pool.connect(); let a: Promise<request.Response> | undefined, b: Promise<request.Response> | undefined;
  try {
    await c.query('SELECT pg_advisory_lock(9009)');
    const pid = (await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    a = first === 'emision' ? issue() : confirm(old);
    const owner = await blockedBy(pid);
    b = first === 'emision' ? confirm(old) : issue();
    await blockedBy(owner);
    await c.query('SELECT pg_advisory_unlock(9009)');
    expect((await a).status).toBe(200);
    expect((await b).status).toBe(first === 'emision' ? 400 : 200);
    expect((await validate(old)).status).toBe(400);
    expect((await validate(sent[1])).status).toBe(200);
    expect((await f.db.pool.query('SELECT auth_version FROM users WHERE id=$1', [id])).rows[0].auth_version).toBe(first === 'emision' ? 1 : 2);
  } finally { await c.query('SELECT pg_advisory_unlock_all()'); c.release(); await Promise.allSettled([a, b]); }
});
it('rollback de confirmación conserva contraseña, versión, token, hermano y sesión', async () => {
  const login = await request(f.app).post('/api/auth/login').set(H).send({ email, password: 'Clave123' });
  await issue(); const old = sent[0];
  const { digest, opaque } = await import('../../services/sessionCredentials');
  const sibling = opaque();
  await f.db.pool.query('INSERT INTO auth_reset_digests(digest,user_id,created_at,expires_at) VALUES($1,$2,$3,$4)', [digest(sibling), id, now, new Date(now.getTime()+3600000)]);
  await fail('auth_sessions', 'UPDATE');
  const r = await confirm(old);
  expect(r.status).toBe(503); expect(r.headers['set-cookie']).toBeUndefined();
  const u = (await f.db.pool.query('SELECT password,auth_version FROM users WHERE id=$1', [id])).rows[0];
  expect(u.auth_version).toBe(1); expect(await bcrypt.compare('Clave123', u.password)).toBe(true);
  expect((await validate(old)).status).toBe(200); expect((await validate(sibling)).status).toBe(200);
  expect((await f.db.pool.query('SELECT count(*)::int n FROM auth_reset_digests WHERE used_at IS NOT NULL OR invalidated_at IS NOT NULL')).rows[0].n).toBe(0);
  expect((await request(f.app).get('/api/account/profile').set('Authorization', 'Bearer ' + login.body.token)).status).toBe(200);
});
it('rollback de emisión conserva el enlace anterior y no envía otro correo', async () => {
  await issue(); await fail('auth_reset_digests', 'INSERT');
  const r = await issue(); expect(r.status).toBe(200); expect(sent).toHaveLength(1);
  expect((await validate(sent[0])).status).toBe(200);
});
it('validación previa HTTP no consume y el path antiguo sigue retirado', async () => {
  await issue(); const token = sent[0];
  expect((await validate(token)).status).toBe(200); expect((await validate(token)).status).toBe(200);
  const old = await request(f.app).get('/api/password/validate-token/' + token);
  expect(old.status).toBe(404); expect(JSON.stringify(old.body).includes(token)).toBe(false);
  expect((await confirm(token)).status).toBe(200);
});
it('invalida hermanos y deniega acceso y refresh de todas las sesiones anteriores', async () => {
  const logins = await Promise.all([1, 2].map(() => request(f.app).post('/api/auth/login').set(H).send({ email, password: 'Clave123' })));
  await issue(); const old = sent[0]; await issue();
  expect((await confirm(old)).status).toBe(400);
  const result = await confirm(sent[1]); expect(result.status).toBe(200);
  expect(result.body.token).toBeUndefined(); expect(result.body.reloginRequired).toBe(true);
  for (const login of logins) {
    expect((await request(f.app).get('/api/account/profile').set('Authorization', 'Bearer ' + login.body.token)).status).toBe(401);
    const cookie = ([] as string[]).concat(login.headers['set-cookie'] || []).find(c => c.startsWith('refresh_token='))!.split(';')[0];
    expect((await request(f.app).post('/api/auth/refresh').set(H).set('Cookie', cookie)).status).toBe(401);
  }
});
it('la caducidad se revalida después de esperar el bloqueo de usuario', async () => {
  await issue(); const c = await f.db.pool.connect(); let pending: Promise<request.Response> | undefined;
  try {
    await c.query('BEGIN'); await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [id]);
    const pid = (await c.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    pending = confirm(sent[0]); await blockedBy(pid);
    now = new Date(now.getTime()+3600000); await c.query('COMMIT');
    expect((await pending).status).toBe(400);
  } finally { await c.query('ROLLBACK'); c.release(); await Promise.allSettled([pending]); }
});
it('caída SQL distingue temporal de enlace inválido sin detalles', async () => {
  await issue(); await f.db.pool.query('ALTER TABLE auth_reset_digests RENAME TO b9_unavailable');
  try {
    for (const r of [await validate(sent[0]), await confirm(sent[0])]) {
      expect(r.status).toBe(503); expect(r.body.code).toBe('RESET_UNAVAILABLE');
      expect(JSON.stringify(r.body)).not.toMatch(/relation|b9_unavailable|SELECT/);
    }
  } finally { await f.db.pool.query('ALTER TABLE b9_unavailable RENAME TO auth_reset_digests'); }
});
it('el correo solo se intenta después del COMMIT visible en otra conexión', async () => {
  const seen: number[] = [];
  mail.mockImplementation(async (...args: Parameters<typeof emailService.sendPasswordResetEmail>) => {
    const { digest } = await import('../../services/sessionCredentials');
    const result = await f.db.pool.query('SELECT count(*)::int n FROM auth_reset_digests WHERE digest=$1', [digest(args[1])]);
    seen.push(result.rows[0].n);
    return false;
  });
  const known = await issue(), absent = await post('request-reset', { email: 'ausente@example.test' });
  expect(known.status).toBe(200); expect(absent.status).toBe(200); expect(known.body).toEqual(absent.body);
  expect(mail).toHaveBeenCalledTimes(1);
  expect(seen).toEqual([1]);
});
```

La aserción de visibilidad se ejecuta después de las peticiones, fuera del mock y del try/catch del controlador. Si se intenta enviar antes de COMMIT, la conexión independiente registra cero y `expect(seen).toEqual([1])` falla aunque la respuesta siga siendo 200; si falla la lectura, el registro queda vacío y también falla. No añadir aserciones dentro del mock de correo.

- [ ] **Step 2: Ejecutar y observar el rojo, un comando cada vez.**

```bash
npm --prefix backend run test:ci -- --runInBand --runTestsByPath src/__tests__/password.controller.test.ts src/__tests__/resetTransport.test.ts
npm --prefix backend run test:pg -- --runTestsByPath src/__tests__/pg/resetHttp.test.ts
```

Esperado: código 1 en ambos: el controlador todavía consulta la tabla antigua, no invoca el servicio, devuelve 500 al fallar la solicitud y no bloquea conforme a los triggers. Los diez casos PG no pueden darse por cubiertos por las unitarias.

- [ ] **Step 3: Implementación mínima.** Sustituir `passwordController.ts` completo:

```ts
import { Response } from 'express';
import { BodyRequest } from '../middleware/validate';
import * as schemas from '../validation/schemas/user.schema';
import { passwordResets } from '../services/passwordReset';
import { emailService } from '../services/emailService';
import { clearSessionCookies } from '../services/sessionCredentials';
import { AppError } from '../errors/AppError';
import logger from '../config/logger';
const generic = { message: 'Si tu correo está registrado, recibirás un enlace para restablecer tu contraseña' };
const unavailable = { error: 'Servicio temporalmente no disponible', code: 'RESET_UNAVAILABLE' };
export const passwordController = {
  async requestReset(req: BodyRequest<typeof schemas.requestResetSchema>, res: Response) {
    if (!req.body.email) { return res.status(400).json({ error: 'El correo electrónico es requerido' }); }
    try {
      const issued = await passwordResets.issue(req.body.email);
      if (issued) {
        try {
          const sent = await emailService.sendPasswordResetEmail(issued.email, issued.token, issued.username);
          if (!sent) { logger.error('reset_correo_no_enviado'); }
        } catch { logger.error('reset_correo_no_enviado'); }
      }
    } catch { logger.error('reset_emision_no_disponible'); }
    return res.status(200).json(generic);
  },
  async validateToken(req: BodyRequest<typeof schemas.validateResetTokenSchema>, res: Response) {
    try {
      const valid = Boolean(req.body.token) && await passwordResets.validate(req.body.token);
      return res.status(valid ? 200 : 400).json({ valid });
    } catch {
      logger.error('reset_validacion_no_disponible');
      return res.status(503).json(unavailable);
    }
  },
  async resetPassword(req: BodyRequest<typeof schemas.resetPasswordSchema>, res: Response) {
    const { token, newPassword } = req.body;
    if (!token || !newPassword) { return res.status(400).json({ error: 'Token y nueva contraseña son requeridos' }); }
    try {
      await passwordResets.confirm(token, newPassword);
      clearSessionCookies(res);
      return res.status(200).json({ message: 'Contraseña actualizada correctamente', reloginRequired: true });
    } catch (error) {
      if (error instanceof AppError && error.code === 'RESET_INVALID') {
        return res.status(400).json({ error: 'Enlace inválido o expirado', code: 'RESET_INVALID' });
      }
      logger.error('reset_confirmacion_no_disponible');
      return res.status(503).json(unavailable);
    }
  },
};
```

`emailService` ya escapa HTML, produce texto plano y usa fragmento. Se conserva, incluido su log literal de fallo SMTP. Los cuatro logs añadidos clasifican etapas fijas, sin datos variables ni ampliación de `safe`. El límite y el CSRF permanecen en las rutas y middleware; B15 separa los cubos y fija su política final.

- [ ] **Step 4: Ejecutar y observar el verde, secuencialmente.**

```bash
npm --prefix backend run test:ci -- --runInBand --runTestsByPath src/__tests__/password.controller.test.ts src/__tests__/resetTransport.test.ts src/__tests__/emailPrivacy.test.ts src/__tests__/logSinks.test.ts
npm --prefix backend run test:pg -- --runTestsByPath src/__tests__/pg/resetHttp.test.ts src/__tests__/pg/sessionHttp.test.ts
```

Esperado: código 0, catorce casos del controlador, uno de transporte, dos de correo, dos de sumideros; diez nuevos HTTP PG y todas las regresiones HTTP de B8 verdes. Acumulado 55/609 y 15/183.

- [ ] **Step 5: Prettier y tipos.**

```bash
cd backend
npx prettier --write src/controllers/passwordController.ts src/__tests__/password.controller.test.ts src/__tests__/resetTransport.test.ts src/__tests__/pg/resetHttp.test.ts
npm run typecheck
cd ..
```

Esperado: código 0 en ambos, cero diagnósticos.

- [ ] **Step 6: Commit.**

```bash
git add backend/src/controllers/passwordController.ts backend/src/__tests__/password.controller.test.ts backend/src/__tests__/resetTransport.test.ts backend/src/__tests__/pg/resetHttp.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(auth): conecta el reset transaccional y oculta fallos de envío"
```

Esperado: commit creado con resultado dirigido registrado.

### Task 9.3: Limpieza de reset por lotes sin perder reutilización

**Files:** modificar `backend/src/services/sessionCleanup.ts` y `backend/src/index.ts`; crear `backend/src/__tests__/pg/resetCleanup.test.ts`.

**Interfaces:** Consumes: driver de lotes de B8, `sessionClock`, pool y tarea diaria registrada en `trackRuns`. Produces: `cleanupResets(db, clock, limit=100, maxBatches=20)`; retiene usados e invalidados hasta su vencimiento y limita cada ejecución a 2000 filas. Delta: PG +1 archivo/+6 casos, resto cero.

- [ ] **Step 1: Escribir la prueba que falla.** Crear `resetCleanup.test.ts` completo:

```ts
import { createTestDb, TestDb } from '../helpers/testDb';
import { cleanupResets } from '../../services/sessionCleanup';
import { createPasswordResetService } from '../../services/passwordReset';
import { digest } from '../../services/sessionCredentials';
let db: TestDb, now: Date, id: string;
beforeAll(async () => { db = await createTestDb(); });
beforeEach(async () => {
  await db.pool.query('TRUNCATE users CASCADE');
  now = new Date('2026-12-16T12:00:00Z');
  id = (await db.pool.query("INSERT INTO users(username,email,password) VALUES('Limpieza','limpieza@example.test','hash') RETURNING id")).rows[0].id;
});
afterAll(async () => { await db.drop(); });
async function expired(n: number) {
  await db.pool.query("INSERT INTO auth_reset_digests(digest,user_id,created_at,expires_at) SELECT lpad(to_hex(n),64,'0'),$1,$2::timestamptz-interval '1 hour',$2 FROM generate_series(1,$3::int) n", [id, now, n]);
}
const count = async () => (await db.pool.query('SELECT count(*)::int n FROM auth_reset_digests')).rows[0].n;
it('retiene activos, usados e invalidados mientras no venza su hora original', async () => {
  const svc = createPasswordResetService(db.pool, () => now);
  const used = (await svc.issue('limpieza@example.test'))!;
  await svc.confirm(used.token, 'Nueva123');
  const invalidated = (await svc.issue('limpieza@example.test'))!;
  const active = (await svc.issue('limpieza@example.test'))!;
  now = new Date(active.expiresAt.getTime()-1);
  expect(await cleanupResets(db.pool, () => now)).toBe(0);
  expect(await count()).toBe(3);
  expect((await db.pool.query('SELECT used_at FROM auth_reset_digests WHERE digest=$1', [digest(used.token)])).rows[0].used_at).not.toBeNull();
  expect(await svc.validate(used.token)).toBe(false);
  expect(await svc.validate(invalidated.token)).toBe(false);
  expect(await svc.validate(active.token)).toBe(true);
});
it('repite lotes llenos con cap y permite continuar en otra ejecución', async () => {
  await expired(5);
  expect(await cleanupResets(db.pool, () => now, 2, 2)).toBe(4);
  expect(await count()).toBe(1);
  expect(await cleanupResets(db.pool, () => now, 2, 2)).toBe(1);
  expect(await cleanupResets(db.pool, () => now, 2, 2)).toBe(0);
});
it('el límite de producción borra como máximo veinte lotes de cien', async () => {
  await expired(2001);
  expect(await cleanupResets(db.pool, () => now)).toBe(2000);
  expect(await count()).toBe(1);
});
it('un fallo del segundo borrado revierte el lote entero', async () => {
  await expired(2);
  await db.pool.query("CREATE FUNCTION fail_reset_cleanup() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.digest=lpad('2',64,'0') THEN RAISE EXCEPTION 'sintetico'; END IF; RETURN OLD; END $$; CREATE TRIGGER fail_reset_cleanup BEFORE DELETE ON auth_reset_digests FOR EACH ROW EXECUTE FUNCTION fail_reset_cleanup()");
  try { await expect(cleanupResets(db.pool, () => now)).rejects.toThrow(); }
  finally { await db.pool.query('DROP TRIGGER fail_reset_cleanup ON auth_reset_digests; DROP FUNCTION fail_reset_cleanup()'); }
  expect(await count()).toBe(2);
});
it('al vencer elimina el digest usado sin volver a habilitar el secreto', async () => {
  const svc = createPasswordResetService(db.pool, () => now);
  const a = (await svc.issue('limpieza@example.test'))!;
  await svc.confirm(a.token, 'Nueva123');
  now = a.expiresAt;
  expect(await cleanupResets(db.pool, () => now)).toBe(1);
  expect(await svc.validate(a.token)).toBe(false);
  await expect(svc.confirm(a.token, 'Otra123')).rejects.toMatchObject({ code: 'RESET_INVALID' });
});
it('rechaza parámetros que anulan el cap o el tamaño permitido', async () => {
  await expired(1);
  for (const [limit, cap] of [[0, 1], [101, 1], [1, 0], [1, 21], [1.5, 1], [1, NaN]]) {
    await expect(cleanupResets(db.pool, () => now, limit, cap)).rejects.toThrow('lote_invalido');
  }
  expect(await count()).toBe(1);
});
```

- [ ] **Step 2: Ejecutar y observar el rojo.**

```bash
npm --prefix backend run test:pg -- --runTestsByPath src/__tests__/pg/resetCleanup.test.ts
```

Esperado: código 1 porque `cleanupResets` no está exportado.

- [ ] **Step 3: Implementación mínima.** En `sessionCleanup.ts`, conservar `cleanupBatch` de sesiones sin cambios. Sustituir desde el comentario de tamaño de lotes hasta el final por este driver compartido y el lote nuevo:

```ts
async function runBatches(work: () => Promise<number>, limit: number, maxBatches: number): Promise<number> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 ||
      !Number.isInteger(maxBatches) || maxBatches < 1 || maxBatches > 20) {
    throw new Error('lote_invalido');
  }
  let total = 0;
  for (let batch = 0; batch < maxBatches; batch += 1) {
    const removed = await work();
    total += removed;
    if (removed < limit) { break; }
  }
  return total;
}
export async function cleanupSessions(db: Pool, clock: () => Date = () => sessionClock.now(), limit = 100, maxBatches = 20): Promise<number> {
  return runBatches(() => cleanupBatch(db, clock, limit), limit, maxBatches);
}
async function cleanupResetBatch(db: Pool, clock: () => Date, limit: number): Promise<number> {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const candidates = (await c.query<{ digest: string; user_id: string }>(
      'SELECT digest,user_id FROM auth_reset_digests WHERE expires_at<=$1 ORDER BY user_id,digest LIMIT $2', [clock(), limit]
    )).rows;
    for (const user of [...new Set(candidates.map(r => r.user_id))].sort()) {
      await c.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
    }
    const now = clock();
    let removed = 0;
    for (const row of candidates) {
      await c.query('SELECT digest FROM auth_reset_digests WHERE digest=$1 FOR UPDATE', [row.digest]);
      const r = await c.query('DELETE FROM auth_reset_digests WHERE digest=$1 AND expires_at<=$2', [row.digest, now]);
      removed += r.rowCount ?? 0;
    }
    await c.query('COMMIT');
    return removed;
  } catch (error) {
    await c.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally { c.release(); }
}
export async function cleanupResets(db: Pool, clock: () => Date = () => sessionClock.now(), limit = 100, maxBatches = 20): Promise<number> {
  return runBatches(() => cleanupResetBatch(db, clock, limit), limit, maxBatches);
}
```

En `index.ts`, sustituir el import dinámico de `cleanupSessions` por:

```ts
const { cleanupSessions, cleanupResets } = await import('./services/sessionCleanup');
```

Sustituir `cleanupExpiredTokens` completo, manteniendo `tokenRuns`, intervalo, `stop` e `inFlight`:

```ts
async function cleanupExpiredTokens() {
  try { await cleanupSessions(pool); }
  catch { logger.error('Error al limpiar sesiones'); }
  try { await cleanupResets(pool); }
  catch { logger.error('Error al limpiar tokens de restablecimiento'); }
}
```

Los try/catch independientes conservan el intento de reset aunque falle sesiones. No añadir scheduler ni log dinámico; `safe` sigue intacto. Los candidatos y bloqueos siguen el orden de B8 y el borrado vuelve a comprobar caducidad.

- [ ] **Step 4: Ejecutar y observar el verde.**

```bash
npm --prefix backend run test:pg -- --runTestsByPath src/__tests__/pg/resetCleanup.test.ts src/__tests__/pg/sessionCleanup.test.ts
npm --prefix backend run test:ci -- --runInBand --runTestsByPath src/__tests__/logSinks.test.ts
```

Esperado: ambos código 0, seis casos nuevos y cuatro de limpieza de sesiones; sumideros sin ampliación de permisos. Acumulado PG 16/189.

- [ ] **Step 5: Prettier y tipos.**

```bash
cd backend
npx prettier --write src/services/sessionCleanup.ts src/index.ts src/__tests__/pg/resetCleanup.test.ts
npm run typecheck
cd ..
```

Esperado: ambos código 0, cero diagnósticos.

- [ ] **Step 6: Commit.**

```bash
git add backend/src/services/sessionCleanup.ts backend/src/index.ts backend/src/__tests__/pg/resetCleanup.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "fix(auth): limpia resets vencidos por lotes acotados"
```

Esperado: commit creado con los resultados dirigidos registrados.

### Task 9.4: Conservar el inventario heredado y separar las métricas de digests

**Ajuste de construcción B9:** la auditoría de consumidores detectó que el SQL de emisión de 9.1 omitía los espacios de `email_key = lower(btrim($1))` que comprueba la regresión existente `reset usa la clave y el destino almacenado`. Se conserva esa forma literal en el servicio y en el bloque de 9.1, sin cambiar la consulta ni el test. La corrección se incluye con 9.4, donde se detectó, y añade `backend/src/services/passwordReset.ts` y este plan a su commit.

**Files:** modificar `backend/src/scripts/preflightMetrics.ts`, `backend/src/scripts/preflightB.ts`, `backend/src/__tests__/preflightB.test.ts` y `backend/src/__tests__/pg/preflightB.test.ts`.

**Interfaces:** Consumes: preflight agregado B5, spec 5.9, esquema B-M2 y decisión `a5_single_deployment_2026_12_16`. Produces: `reset_*` conserva los cinco recuentos heredados y `reset_digests_*` añade seis recuentos independientes del esquema nuevo. El código final ejecuta ambos inventarios en la misma transacción `REPEATABLE READ READ ONLY`; antes de 006 cuenta los resets antiguos, sin seleccionar ni emitir tokens o digests. Una métrica solo puede ser `no_aplicable_tabla_ausente` si su propia tabla no existe, nunca por ser anterior a 006 ni por contener cero filas. Si falta una columna o falla una consulta, sigue siendo error de base, no «no aplicable». La ausencia de una tabla requerida también conserva el contador de objetos ausentes y el resultado incompleto. No se requiere ejecutar un preflight de otro commit. El lector heredado de `preflightMetrics.ts` es una excepción justificada hasta B15; su retirada debe preservar el inventario anterior al corte único. Delta: unitarias +1 caso, PG +2 casos; no archivos de pruebas nuevos. Acumulado 55/610 y 16/191, sin cambios respecto al recuento anterior de B9.

- [ ] **Step 1: Escribir las pruebas que fallan y conservar la guarda histórica.** Añadir a `__tests__/preflightB.test.ts` este único caso:

```ts
it('solo las métricas de reset declaradas admiten tabla ausente', () => {
  const report = emptyReport();
  report.metricas.reset_vigentes = 'no_aplicable_tabla_ausente' as never;
  report.metricas.reset_digests_vigentes = 'no_aplicable_tabla_ausente' as never;
  expect(() => encodeReport(report)).not.toThrow();
  report.metricas.reset_vigentes = 'no_aplicable_antes_006' as never;
  expect(() => encodeReport(report)).toThrow('informe_invalido');
  report.metricas.reset_vigentes = 'no_aplicable_tabla_ausente' as never;
  report.metricas.usuarios = 'no_aplicable_tabla_ausente' as never;
  expect(() => encodeReport(report)).toThrow('informe_invalido');
});
```

En `pg/preflightB.test.ts`, añadir `runMigrations` al import de `../../migrator/runner`. Mantener íntegro el caso `cuenta anomalías de relaciones sin seleccionar contenido ni tokens`, incluido el INSERT del token `SEÑUELO` con usuario y `used` nulos y las aserciones `reset_ambiguos: 1` y `reset_usuario_invalido: 1`. Esa guarda sigue verde en `27aaf2e`; no se sustituye por categorías ni se debilita.

Añadir estos dos casos completos. En el primero se retira la FK solo en la base desechable del test para representar también un usuario inexistente, además del nulo; el preflight debe contabilizar esa anomalía y la restricción ausente sin modificar filas:

```ts
it('antes de 006 cuenta todos los estados heredados y distingue la tabla de digests ausente', async () => {
  await withClient(db.connection, async c => {
    const id = (await c.query("INSERT INTO users(username,email,password) VALUES('Reset','reset@example.test','SEÑUELO') RETURNING id")).rows[0].id;
    await c.query('ALTER TABLE password_reset_tokens DROP CONSTRAINT password_reset_tokens_user_id_fkey');
    await c.query(`INSERT INTO password_reset_tokens(user_id,token,expires_at,used) VALUES
      ($1,'SEÑUELO_vigente',now()+interval '1 hour',false),
      ($1,'SEÑUELO_vencido',now()-interval '1 hour',false),
      ($1,'SEÑUELO_usado',now()+interval '1 hour',true),
      (null,'SEÑUELO_ambiguo',now(),null),
      ('00000000-0000-4000-8000-000000000009','SEÑUELO_huerfano',now()+interval '1 hour',false)`, [id]);
  });
  const r = await inspect();
  expect(r.metricas).toMatchObject({ reset_vigentes: 2, reset_vencidos: 1,
    reset_usados: 1, reset_ambiguos: 1, reset_usuario_invalido: 2, errores_bd: 0 });
  expect(r.metricas.objetos_ausentes).toBeGreaterThan(0);
  for (const key of ['reset_digests_vigentes', 'reset_digests_vencidos', 'reset_digests_usados',
    'reset_digests_invalidados', 'reset_digests_ambiguos', 'reset_digests_usuario_invalido']) {
    expect(r.metricas[key]).toBe('no_aplicable_tabla_ausente');
  }
  expect(encodeReport(r)).not.toContain('SEÑUELO');
  expect((await withClient(db.connection, c => c.query('SELECT count(*)::int n FROM password_reset_tokens'))).rows[0].n).toBe(5);
});
it('después de 006 separa digests y legado y solo marca no aplicable la tabla ausente', async () => {
  await runMigrations({ connection: db.connection, migrationsDir: MIGRATIONS_DIR, manifestPath: MANIFEST_PATH });
  await withClient(db.connection, async c => {
    const id = (await c.query("INSERT INTO users(username,email,password) VALUES('Reset','reset@example.test','SEÑUELO') RETURNING id")).rows[0].id;
    await c.query(`INSERT INTO auth_reset_digests(digest,user_id,created_at,expires_at,used_at,invalidated_at) VALUES
      (repeat('1',64),$1,now(),now()+interval '1 hour',null,null),
      (repeat('2',64),$1,now()-interval '2 hours',now()-interval '1 hour',null,null),
      (repeat('3',64),$1,now(),now()+interval '1 hour',now(),now()),
      (repeat('4',64),$1,now(),now()+interval '1 hour',null,now())`, [id]);
  });
  const r = await inspect();
  expect(r.metricas).toMatchObject({ reset_vigentes: 0, reset_vencidos: 0, reset_usados: 0,
    reset_ambiguos: 0, reset_usuario_invalido: 0, reset_digests_vigentes: 1,
    reset_digests_vencidos: 1, reset_digests_usados: 1, reset_digests_invalidados: 2,
    reset_digests_ambiguos: 0, reset_digests_usuario_invalido: 0, errores_bd: 0 });
  expect(encodeReport(r)).not.toContain('SEÑUELO');
  expect(encodeReport(r)).not.toContain('1'.repeat(64));
  await withClient(db.connection, c => c.query('DROP TABLE password_reset_tokens'));
  const withoutLegacy = await inspect();
  for (const key of ['reset_vigentes', 'reset_vencidos', 'reset_usados', 'reset_ambiguos', 'reset_usuario_invalido']) {
    expect(withoutLegacy.metricas[key]).toBe('no_aplicable_tabla_ausente');
  }
  expect(withoutLegacy.metricas.reset_digests_vigentes).toBe(1);
  expect(withoutLegacy.metricas.errores_bd).toBe(0);
  expect(withoutLegacy.metricas.objetos_ausentes).toBeGreaterThan(0);
  expect(withoutLegacy.resultado).toBe('incompleto');
});
```

- [ ] **Step 2: Ejecutar y observar el rojo.**

```bash
npm --prefix backend run test:ci -- --runInBand --runTestsByPath src/__tests__/preflightB.test.ts
npm --prefix backend run test:pg -- --runTestsByPath src/__tests__/pg/preflightB.test.ts
```

Esperado: código 1 en ambos comandos. El codificador aún rechaza la categoría cerrada y las métricas `reset_digests_*` no existen; el lector heredado y sus aserciones existentes siguen verdes. No esperar que falle el inventario histórico para demostrar el rojo.

- [ ] **Step 3: Implementación mínima.** En `preflightMetrics.ts`, conservar las cuatro propiedades `reset_vigentes`, `reset_vencidos`, `reset_usados` y `reset_ambiguos` del objeto `metricSql`, con sus consultas a `password_reset_tokens`. Conservar también `['reset', 'password_reset_tokens']` en el bucle que ya genera `reset_usuario_invalido`. Añadir estas seis propiedades al objeto, antes de `notas_mas_diez_referencias`:

```ts
reset_digests_vigentes: count('auth_reset_digests', 'used_at IS NULL AND invalidated_at IS NULL AND expires_at>now()'),
reset_digests_vencidos: count('auth_reset_digests', 'used_at IS NULL AND invalidated_at IS NULL AND expires_at<=now()'),
reset_digests_usados: count('auth_reset_digests', 'used_at IS NOT NULL'),
reset_digests_invalidados: count('auth_reset_digests', 'invalidated_at IS NOT NULL'),
reset_digests_ambiguos: count('auth_reset_digests', "expires_at<=created_at OR expires_at>created_at+interval '1 hour'"),
reset_digests_usuario_invalido: count('auth_reset_digests r', 'NOT EXISTS (SELECT 1 FROM users u WHERE u.id=r.user_id)'),
```

Después del bucle de métricas de tokens y antes de `referenceCategories`, insertar el mapa cerrado siguiente. Mantener todos los nombres de tabla de reset en este archivo para que la excepción de producción sea localizada y revisable:

```ts
export const resetMetricTables: Record<string, string> = {
  reset_vigentes: 'password_reset_tokens',
  reset_vencidos: 'password_reset_tokens',
  reset_usados: 'password_reset_tokens',
  reset_ambiguos: 'password_reset_tokens',
  reset_usuario_invalido: 'password_reset_tokens',
  reset_digests_vigentes: 'auth_reset_digests',
  reset_digests_vencidos: 'auth_reset_digests',
  reset_digests_usados: 'auth_reset_digests',
  reset_digests_invalidados: 'auth_reset_digests',
  reset_digests_ambiguos: 'auth_reset_digests',
  reset_digests_usuario_invalido: 'auth_reset_digests',
};
```

`reset_digests_invalidados` incluye los usados invalidados, por lo que estos contadores no forman una partición. `reset_digests_ambiguos` mide límites temporales imposibles en el contrato nuevo. `reset_ambiguos` sigue midiendo el estado heredado, sin reinterpretar su columna `used`. Todas las consultas proyectan exclusivamente `count(*)`, nunca `token` ni `digest`.

En `preflightB.ts`, añadir `resetMetricTables` al import existente de `./preflightMetrics` y sustituir el alias `Value` por:

```ts
type Value = number | 'no_medido' | 'pendiente_incremento_10' | 'no_aplicable_tabla_ausente';
```

En `encodeReport`, sustituir el `else if` que valida las métricas numéricas por:

```ts
} else if (
  value !== 'no_medido' &&
  !(Object.prototype.hasOwnProperty.call(resetMetricTables, key) && value === 'no_aplicable_tabla_ausente') &&
  !(typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
) {
  throw new Error('informe_invalido');
}
```

En `inspectPreflight`, sustituir el bucle que ejecuta `metricSql` completo. `actual.tables` procede de la inspección de esquema dentro de la misma transacción de solo lectura; no se infiere presencia a partir del ledger ni del número de filas:

```ts
for (const [key, sql] of Object.entries(metricSql)) {
  const resetTable = resetMetricTables[key];
  if (resetTable && !actual.tables[resetTable]) {
    report.metricas[key] = 'no_aplicable_tabla_ausente';
    continue;
  }
  if (sql) {
    report.metricas[key] = integer(
      (await q(sql, key === 'correos_invalidos' ? [emailPattern] : [])).rows[0]?.n
    );
  }
}
```

- [ ] **Step 4: Ejecutar y observar el verde y auditar consumidores.**

```bash
npm --prefix backend run test:ci -- --runInBand --runTestsByPath src/__tests__/preflightB.test.ts
npm --prefix backend run test:pg -- --runTestsByPath src/__tests__/pg/preflightB.test.ts
rg -n 'password_reset_tokens' backend/src --glob '!backend/src/scripts/preflightMetrics.ts' --glob '!backend/src/__tests__/pg/preflightB.test.ts' --glob '!backend/src/__tests__/pg/sessionMigration.test.ts'
rg -n 'password_reset_tokens' backend/src/scripts/preflightMetrics.ts backend/src/__tests__/pg/preflightB.test.ts backend/src/__tests__/pg/sessionMigration.test.ts
```

Esperado: ambas pruebas código 0; el primer `rg` código 1 sin coincidencias y el segundo código 0 con las referencias justificadas. Revisarlas: `scripts/preflightMetrics.ts` solo contiene consultas agregadas de lectura y el mapa de sus tablas para el inventario previo exigido por spec 5.9; `pg/preflightB.test.ts` prepara anomalías y comprueba sus recuentos y ausencia de cambios; `pg/sessionMigration.test.ts` verifica el vaciado y ledger de 006. El manifiesto y SQL históricos siguen intactos. Cualquier otro consumidor es un bloqueo, sin ampliar las exclusiones. La excepción de preflight no permite escrituras ni recuperar valores de tokens; su retirada corresponde a B15 y debe respetar el corte único. Acumulado backend 55/610, PG 16/191.

- [ ] **Step 5: Prettier y tipos.**

```bash
cd backend
npx prettier --write src/scripts/preflightMetrics.ts src/scripts/preflightB.ts src/__tests__/preflightB.test.ts src/__tests__/pg/preflightB.test.ts
npm run typecheck
cd ..
```

Esperado: ambos código 0, cero diagnósticos.

- [ ] **Step 6: Commit.**

```bash
git add backend/src/scripts/preflightMetrics.ts backend/src/scripts/preflightB.ts backend/src/__tests__/preflightB.test.ts backend/src/__tests__/pg/preflightB.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(preflight): separa recuentos de resets heredados y digests"
```

Esperado: commit creado con resultados y auditoría registrados.

### Task 9.5: Errores de confirmación y cierre local en la página de reset

**Files:** modificar `frontend/src/pages/ResetPassword.tsx`, `frontend/src/pages/__tests__/ResetPassword.test.tsx` y `frontend/src/services/__tests__/resetToken.test.ts`. Consumir sin modificar `resetToken.ts` y `sessionLifecycle.ts`.

**Interfaces:** Consumes: POST de 9.2, fragmento capturado antes de render y `closeSession` de B7. Produces: distinción entre enlace inválido, 429 y fallo temporal tanto al validar como al confirmar; reintento sin perder el token ante fallo temporal y cierre de la sesión local y pestañas tras éxito. Los 400 de confirmación sin `RESET_INVALID` conservan el token y el formulario con un mensaje fijo de requisitos; el cliente aplica las mismas reglas de contraseña que el servidor. Delta: Vitest +10 casos en archivos existentes, total 37/224, incluidos los dos casos de F1 añadidos sobre `0029282`. Son pruebas JSDOM; los cuatro recorridos de navegador se escriben en 9.6.

- [ ] **Step 1: Escribir las pruebas rojas y las guardas de regresión.** Mantener los tres casos existentes de `ResetPassword.test.tsx`. Añadir `afterEach` a los imports de Vitest; `act` y `fireEvent` a Testing Library; `getResetToken` al import de resetToken. Sustituir la declaración `mockPost` por esta y añadir el mock de cierre. Todos los cuerpos de mocks se instalan en `beforeEach` o en el caso, conforme a PB-21:

```ts
const mockPost = vi.fn<(url: string, body: { token: string; newPassword?: string }) => Promise<{ data: { valid?: boolean; message?: string; reloginRequired?: boolean } }>>();
const mockClose = vi.fn();
vi.mock('../../services/sessionLifecycle', () => ({ closeSession: () => mockClose() }));
```

Añadir al `beforeEach` existente:

```ts
mockClose.mockImplementation(() => undefined);
mockNavigate.mockImplementation(() => undefined);
mockPost.mockResolvedValue({ data: { valid: true } });
```

Añadir este bloque completo de ocho casos y limpieza. `reintentar validación temporal conserva el token y recupera el formulario` es una guarda de regresión que ya pasa en `27aaf2e`; se espera verde desde su primera ejecución. Los otros siete casos comprueban cambios de B9, incluidos los dos de F1:

```tsx
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});
function mount() {
  render(
    <MemoryRouter>
      <ResetPassword />
    </MemoryRouter>
  );
}
function submit(password = 'Nueva123') {
  fireEvent.change(screen.getByPlaceholderText('Ingresa tu nueva contraseña'), {
    target: { value: password },
  });
  fireEvent.change(screen.getByPlaceholderText('Confirma tu nueva contraseña'), {
    target: { value: password },
  });
  fireEvent.submit(screen.getByRole('button', { name: 'Actualizar contraseña' }).closest('form')!);
}
it('validación 400 elimina la credencial y muestra enlace inválido', async () => {
  mockPost.mockRejectedValue({ response: { status: 400, data: { code: 'RESET_INVALID' } } });
  mount();
  await screen.findByText('Enlace inválido');
  expect(getResetToken()).toBe('');
});
it.each<[number, string]>([
  [400, 'Enlace inválido'],
  [429, 'Demasiados intentos. Espera antes de reintentar.'],
  [503, 'No se pudo restablecer la contraseña. Inténtalo de nuevo.'],
])('confirmación %s ofrece su estado específico', async (status, message) => {
  mount();
  await screen.findByText('Crear nueva contraseña');
  mockPost.mockRejectedValue({
    response: {
      status,
      data: { code: status === 400 ? 'RESET_INVALID' : undefined, error: { message: 'objeto' } },
    },
  });
  submit();
  await screen.findByText(message);
  expect(screen.queryByText('[object Object]')).toBeNull();
  expect(mockClose).not.toHaveBeenCalled();
  expect(getResetToken()).toBe(status === 400 ? '' : 'sintetico');
});
it('confirmación 400 sin RESET_INVALID conserva el token y el formulario', async () => {
  mount();
  await screen.findByText('Crear nueva contraseña');
  mockPost.mockRejectedValue({ response: { status: 400, data: { error: 'texto del servidor' } } });
  await act(async () => {
    submit();
  });
  expect(getResetToken()).toBe('sintetico');
  expect(screen.getByText('Crear nueva contraseña')).not.toBeNull();
  expect(
    screen.getByRole('button', { name: 'Actualizar contraseña' }).closest('form')
  ).not.toBeNull();
  expect(
    screen.getByText(
      'La contraseña debe tener al menos 8 caracteres e incluir una mayúscula, una minúscula y un número.'
    )
  ).not.toBeNull();
  expect(screen.queryByText('texto del servidor')).toBeNull();
  expect(mockClose).not.toHaveBeenCalled();
});
it('rechaza una contraseña sin mayúscula ni número antes de enviar el POST', async () => {
  mount();
  await screen.findByText('Crear nueva contraseña');
  mockPost.mockClear();
  vi.useFakeTimers();
  await act(async () => {
    submit('abcdefgh');
  });
  expect(mockPost).not.toHaveBeenCalled();
  expect(
    screen.getByText('La contraseña debe incluir al menos una letra mayúscula')
  ).not.toBeNull();
  expect(getResetToken()).toBe('sintetico');
  expect(mockClose).not.toHaveBeenCalled();
});
it('reintentar validación temporal conserva el token y recupera el formulario', async () => {
  mockPost.mockRejectedValueOnce({ response: { status: 503 } });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
  await screen.findByText('Crear nueva contraseña');
  expect(mockPost).toHaveBeenLastCalledWith('/password/validate-token', { token: 'sintetico' });
});
it('éxito cierra sesión, borra el token y exige login sin emitir otra sesión', async () => {
  mount();
  await screen.findByText('Crear nueva contraseña');
  vi.useFakeTimers();
  mockPost.mockResolvedValue({
    data: { message: 'Contraseña actualizada correctamente', reloginRequired: true },
  });
  await act(async () => {
    submit();
  });
  expect(mockClose).toHaveBeenCalledTimes(1);
  expect(getResetToken()).toBe('');
  expect(mockPost).toHaveBeenLastCalledWith('/password/reset', {
    token: 'sintetico',
    newPassword: 'Nueva123',
  });
  act(() => {
    vi.advanceTimersByTime(3000);
  });
  expect(mockNavigate).toHaveBeenCalledWith('/login', expect.any(Object));
});
```

Añadir los dos casos siguientes de fragmento a `resetToken.test.ts` como guardas de regresión. El código de `27aaf2e` ya rechaza duplicados y más de 256 caracteres, así que ambos deben pasar antes de implementar B9:

```ts
it('rechaza tokens duplicados y elimina todo el fragmento', () => {
  window.history.replaceState(null, '', '/reset-password#token=uno&token=dos');
  captureResetToken(); expect(getResetToken()).toBe(''); expect(window.location.hash).toBe('');
});
it('rechaza fragmento excesivo sin persistir ni dejar query', () => {
  window.history.replaceState(null, '', '/reset-password?origen=correo#token=' + 'a'.repeat(257));
  captureResetToken(); expect(getResetToken()).toBe('');
  expect(window.location.hash).toBe(''); expect(window.location.search).toBe('');
});
```

- [ ] **Step 2: Ejecutar y observar el rojo.**

```bash
cd frontend
npx vitest run src/pages/__tests__/ResetPassword.test.tsx src/services/__tests__/resetToken.test.ts --maxWorkers=1
cd ..
```

Esperado: Vitest código 1 por falta de cierre y limpieza, error objeto en confirmación y mensajes no diferenciados. Los casos existentes y las tres guardas nuevas (duplicado, más de 256 caracteres y reintento de validación temporal) permanecen verdes desde `27aaf2e`; el rojo nunca es un mock borrado por `mockReset`. Las guardas son casos añadidos al archivo, por lo que siguen contando en el delta de diez aunque no necesiten cambiar producción.

- [ ] **Step 3: Implementación mínima.** En `ResetPassword.tsx`, añadir:

```ts
import { closeSession } from '../services/sessionLifecycle';
```

En el efecto de validación, sustituir el `if (status === 400)` y su `else` por:

```ts
if (status === 400) {
  clearResetToken();
  setIsValidToken(false);
} else {
  setValidationFailure(status === 429
    ? 'Demasiados intentos. Espera antes de reintentar.'
    : 'No se pudo comprobar el enlace. Inténtalo de nuevo.');
}
```

Tras el `clearResetToken()` del éxito de `onSubmit`, añadir `closeSession();`. Mantener la navegación al login y su mensaje, sin renovar ni hacer otro login automáticamente. Sustituir el catch de `onSubmit` completo:

```ts
} catch (error: unknown) {
  const response = (error as { response?: { status?: number; data?: { code?: unknown } } })
    .response;
  const status = response?.status;
  if (status === 400 && response?.data?.code === 'RESET_INVALID') {
    clearResetToken();
    setIsValidToken(false);
    setMessage('');
  } else if (status === 400) {
    setMessage(
      'La contraseña debe tener al menos 8 caracteres e incluir una mayúscula, una minúscula y un número.'
    );
  } else {
    setMessage(
      status === 429
        ? 'Demasiados intentos. Espera antes de reintentar.'
        : 'No se pudo restablecer la contraseña. Inténtalo de nuevo.'
    );
  }
  setIsSubmitting(false);
}
```

Sustituir las reglas de `register('newPassword', ...)` por las del servidor, sin recortar ni transformar la contraseña:

```tsx
{...register('newPassword', {
  required: 'La contraseña es requerida',
  minLength: {
    value: 8,
    message: 'La contraseña debe tener al menos 8 caracteres',
  },
  validate: {
    uppercase: value =>
      /[A-Z]/.test(value) ||
      'La contraseña debe incluir al menos una letra mayúscula',
    lowercase: value =>
      /[a-z]/.test(value) ||
      'La contraseña debe incluir al menos una letra minúscula',
    digit: value =>
      /[0-9]/.test(value) || 'La contraseña debe incluir al menos un número',
  },
})}
```

No se registra el error ni se muestra texto del servidor. Solo el 400 de confirmación con `RESET_INVALID` invalida el enlace. El estado de token en memoria se conserva ante otros 400 y para reintentar 429/503; la URL sigue limpia. `closeSession` retira usuario, avanza época y comunica el cierre entre pestañas; la revocación del resto de dispositivos ya la confirma el servidor.

- [ ] **Step 4: Ejecutar y observar el verde.**

```bash
cd frontend
npx vitest run src/pages/__tests__/ResetPassword.test.tsx src/services/__tests__/resetToken.test.ts --maxWorkers=1
cd ..
```

Esperado: código 0, dos archivos y quince casos (once de página y cuatro de fragmento), +10 sobre la base. F1 sobre `0029282` debe dar primero dos casos nuevos rojos y trece verdes: el 400 sin código borra la credencial y la contraseña débil llega al POST. Las pruebas completas del hotfix se conservan para el gate final.

- [ ] **Step 5: Prettier y tipos.**

```bash
cd frontend
npx prettier --write src/pages/ResetPassword.tsx src/pages/__tests__/ResetPassword.test.tsx src/services/__tests__/resetToken.test.ts
npm run typecheck
cd ..
```

Esperado: ambos código 0, cero diagnósticos; se usa el typecheck real de A8.

- [ ] **Step 6: Commit.**

```bash
git add frontend/src/pages/ResetPassword.tsx frontend/src/pages/__tests__/ResetPassword.test.tsx frontend/src/services/__tests__/resetToken.test.ts
git -c user.name=Codex -c user.email=codex@localhost commit -m "fix(auth): distingue fallos de reset y exige nuevo login"
```

Esperado: commit creado con resultados de Vitest registrados.

### Task 9.6: Mailpit, estados de navegador y evidencia sin secretos

**Files:** modificar `e2e/tests/restablecer.spec.ts`, `scripts/e2e.sh` y `.gitignore`; crear `e2e/scan-reset-artifacts.cjs`. Reutilizar `e2e/helpers/users.ts`, `e2e/helpers/mailpit.ts`, `e2e/playwright.config.ts` y `e2e/Caddyfile` sin modificarlos.

**Interfaces:** Consumes: `latestMailTo`, `createUser`, `loginUI`, `apiToken`, `XRW`, HTTPS y provisión en el contenedor backend de B8. Produces: cuatro specs Chromium en el archivo existente (uno ampliado y tres nuevos), correo real en Mailpit, enlace realmente vencido por reloj inyectado, prueba de UI para 429/503 y escaneo bloqueante de logs y artefactos. Delta navegador +3, total 26 Chromium + 1 tras-recrear. No usar helpers imaginarios: las funciones locales nuevas se escriben completas a continuación. La inyección de 429/503 solo demuestra presentación y reintento en Chromium; la caída SQL real está en 9.2 y los cubos finales del limitador quedan en B15.

Los secretos no se ponen en títulos, mensajes de expect, adjuntos ni llamadas `page.goto(link)`. Desactivar trace, screenshot y video exclusivamente en este spec porque la traza de Playwright incluye cuerpos POST y respuestas de Mailpit. Mantener el resto de trazas de A. La navegación con fragmento se inicia dentro del navegador y las aserciones de privacidad solo emiten booleanos. El scanner revisa también los informes HTML comprimidos; desactivar trazas por sí solo no acredita privacidad.

- [ ] **Step 1: Escribir las pruebas que fallan.** Antes del primer rojo, añadir a `.gitignore` esta línea para que el registro creado por el spec quede excluido desde su primera ejecución:

```gitignore
e2e/.reset-digests
```

Sustituir `e2e/tests/restablecer.spec.ts` completo, conservando el título del caso original:

```ts
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { expect, test, Page } from '@playwright/test';
import { latestMailTo } from '../helpers/mailpit';
import { apiToken, createUser, loginUI, XRW } from '../helpers/users';
test.use({ trace: 'off', screenshot: 'off', video: 'off' });
const registry = path.join(__dirname, '../.reset-digests');
async function mailToken(email: string): Promise<string> {
  const mail = await latestMailTo(email);
  const body = mail.Text || mail.HTML.replace(/&amp;/g, '&');
  const found = body.match(/https?:\/\/[^\s"'<>]*\/reset-password#token=([A-Za-z0-9_-]{43})(?=[\s"'<>]|$)/);
  expect(Boolean(found), 'correo con contrato de fragmento').toBe(true);
  const token = found![1];
  fs.appendFileSync(registry, createHash('sha256').update(token).digest('hex') + '\n', { mode: 0o600 });
  return token;
}
function watch(page: Page) {
  const records: string[] = [], consoleText: string[] = [];
  page.on('request', req => {
    // El fragmento puede figurar en la observación de Playwright, pero no viaja por HTTP.
    records.push(req.url().split('#', 1)[0], req.headers().referer || '');
    // Capturar la URL y los headers iniciales no depende de allHeaders ni del cierre de página.
    // Añadir los headers completos cuando estén disponibles, incluso entre comprobaciones.
    void req.allHeaders().then(
      headers => records.push(headers.referer || ''),
      () => undefined
    );
  });
  page.on('console', message => consoleText.push(message.text()));
  return async (token: string) => {
    await page.evaluate(async () => { await fetch('/api/health'); });
    const values = [...records, ...consoleText];
    expect(values.some(v => v.includes(token)), 'sin token en URL, Referer o consola').toBe(false);
    expect(await page.evaluate(() => location.hash === '' && location.search === '')).toBe(true);
    expect(await page.evaluate(secret => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }).includes(secret), token), 'sin token persistido').toBe(false);
  };
}
async function open(page: Page, token: string) {
  // El paso de Playwright no contiene una URL con el secreto.
  await page.evaluate(secret => { location.assign('/reset-password#token=' + secret); }, token);
  await page.waitForURL(/\/reset-password$/);
}
async function fill(page: Page) {
  await page.getByPlaceholder('Ingresa tu nueva contraseña').fill('Nueva-clave-2B');
  await page.getByPlaceholder('Confirma tu nueva contraseña').fill('Nueva-clave-2B');
}
test('restablecer la contraseña con el enlace del correo', async ({ page, context, browser, request }) => {
  const user = await createUser(request), check = watch(page);
  const login = page.waitForResponse(r => r.url().endsWith('/api/auth/login') && r.request().method() === 'POST');
  await loginUI(page, user);
  const oldAccess = (await (await login).json()).token as string;
  const peer = await context.newPage(); await peer.goto('/notes');
  await expect(peer.getByPlaceholder('Añade una nota...')).toBeVisible();
  const other = await browser.newContext({ baseURL: process.env.E2E_BASE_URL || 'https://localhost:18443', ignoreHTTPSErrors: true });
  try {
    const otherAccess = await apiToken(other.request, user);
    await page.goto('/forgot-password');
    await page.getByPlaceholder('Ingresa tu correo electrónico').fill(user.email);
    const requested = page.waitForResponse(r => r.url().endsWith('/api/password/request-reset'));
    await page.locator('.recovery-button').click(); expect((await requested).status()).toBe(200);
    const token = await mailToken(user.email);
    await open(page, token); await fill(page);
    await check(token);
    const reset = page.waitForResponse(r => r.url().endsWith('/api/password/reset'));
    await page.locator('.recovery-button').click(); expect((await reset).status()).toBe(200);
    await expect(page).toHaveURL(/\/login$/); await expect(peer).toHaveURL(/\/login$/);
    expect((await context.cookies()).some(c => ['refresh_token', 'media_token'].includes(c.name))).toBe(false);
    for (const [client, access] of [[context.request, oldAccess], [other.request, otherAccess]] as const) {
      expect((await client.get('/api/account/profile', { headers: { Authorization: 'Bearer ' + access } })).status()).toBe(401);
      expect((await client.post('/api/auth/refresh', { headers: XRW })).status()).toBe(401);
    }
    expect(Boolean(await apiToken(request, { ...user, password: 'Nueva-clave-2B' }))).toBe(true);
    await check(token);
    await open(page, token); await expect(page.getByText('Enlace inválido', { exact: true })).toBeVisible();
    await check(token);
  } finally { await other.close(); }
});
test('el enlace vencido de Mailpit muestra inválido y no un fallo temporal', async ({ page }) => {
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, '../.session-fixtures.json'), 'utf8')) as { expiredReset?: { email: string } };
  expect(Boolean(seed.expiredReset), 'fixture vencido disponible').toBe(true);
  const token = await mailToken(seed.expiredReset!.email), check = watch(page);
  await page.goto('/login'); await open(page, token);
  await expect(page.getByText('Enlace inválido', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Solicitar nuevo enlace' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reintentar' })).toHaveCount(0);
  await check(token);
});
for (const status of [429, 503]) {
  test(`el navegador distingue ${status} al validar y confirmar y permite reintentar`, async ({ page, request }) => {
    const user = await createUser(request), check = watch(page);
    expect((await request.post('/api/password/request-reset', { data: { email: user.email }, headers: XRW })).status()).toBe(200);
    const token = await mailToken(user.email);
    const validation = '**/api/password/validate-token', confirmation = '**/api/password/reset';
    await page.route(validation, route => route.fulfill({ status, headers: status === 429 ? { 'Retry-After': '1' } : {}, contentType: 'application/json', body: JSON.stringify({ error: 'Respuesta sintética temporal' }) }));
    await page.goto('/login'); await open(page, token);
    await expect(page.getByRole('alert')).toHaveText(status === 429
      ? 'Demasiados intentos. Espera antes de reintentar.'
      : 'No se pudo comprobar el enlace. Inténtalo de nuevo.');
    await expect(page.getByText('Enlace inválido', { exact: true })).toHaveCount(0);
    await page.unroute(validation); await page.getByRole('button', { name: 'Reintentar' }).click();
    await fill(page);
    await page.route(confirmation, route => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ error: { message: 'Respuesta sintética temporal' } }) }));
    await page.locator('.recovery-button').click();
    await expect(page.locator('.alert.alert-error')).toContainText(
      status === 429
        ? 'Demasiados intentos. Espera antes de reintentar.'
        : 'No se pudo restablecer la contraseña. Inténtalo de nuevo.'
    );
    await check(token);
    await page.unroute(confirmation);
    await page.locator('.recovery-button').click(); await expect(page).toHaveURL(/\/login$/);
    await check(token);
  });
}
```

No se compara `expires` exactamente entre respuestas. El nuevo spec solo comprueba presencia y retirada de cookies; los atributos y tolerancia de caducidad siguen en `sesiones-persistidas.spec.ts`. Si se añade una comparación de caducidad durante la construcción, tolerar el ajuste de Chromium con `Math.abs(after.expires - before.expires) <= 2`, como B8, y comprobar aparte el límite absoluto en SQL.

- [ ] **Step 2: Ejecutar y observar el rojo.**

```bash
scripts/e2e.sh
```

Esperado: código 1 por falta de `expiredReset` en el fixture existente. El caso nuevo debe fallar con la categoría fija `fixture vencido disponible`, sin imprimir enlaces ni cuerpos. La ausencia del scanner y del correo vencido impide aceptar el incremento aunque otros casos pasen. El script no admite pasarle nombres de specs como argumentos.

- [ ] **Step 3: Implementación mínima de provisión y protección de evidencia.** En el heredoc Node de `scripts/e2e.sh`, añadir junto a los requires actuales:

```js
const { createPasswordResetService } = require('./dist/services/passwordReset');
const { emailService } = require('./dist/services/emailService');
```

Añadir después de `seed` esta función, con reloj inyectado y sin esperar una hora:

```js
async function expiredResetMail() {
  const suffix = randomUUID().replace(/-/g, '').slice(0, 16);
  const username = 'b9_' + suffix, email = username + '@example.test';
  await pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3)',
    [username, email, await bcrypt.hash('Solo-e2e-1A', 4)]);
  const resets = createPasswordResetService(pool, () => new Date(Date.now() - 3601000));
  const issued = await resets.issue(email);
  if (!issued || !await emailService.sendPasswordResetEmail(issued.email, issued.token, issued.username))
    throw new Error('correo_sintetico_no_enviado');
  return { email };
}
```

Sustituir la escritura del fixture por:

```js
const expiredReset = await expiredResetMail();
process.stdout.write(JSON.stringify({ expired, replay, expiredReset }));
```

Se conserva la guarda `DB_NAME==='olympus_e2e'` y el catch con categoría fija. El token vencido queda solo en el buzón sintético y en memoria durante el envío, no en el JSON de provisión.

Crear `e2e/scan-reset-artifacts.cjs` completo. Lee hashes de señuelos, escanea logs por stdin y todos los archivos de los dos directorios de resultados. Inspecciona ZIP de trazas y ZIP embebido en HTML; trata errores de lectura, compresión desconocida o exceso de tamaño como fallo. Ante fuga retira ambos directorios de artefactos y solo emite la categoría fija, nunca el contenido encontrado:

```js
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { inflateRawSync, deflateRawSync, gunzipSync, gzipSync } = require('node:zlib');
const sha = value => createHash('sha256').update(value).digest('hex');
const MAX = 64 * 1024 * 1024;
function checker(digests) {
  let bytes = 0;
  function scan(buffer, depth = 0) {
    bytes += buffer.length;
    if (depth > 8 || buffer.length > MAX || bytes > 4 * MAX) throw new Error('limite');
    if (buffer[0] === 0x1f && buffer[1] === 0x8b)
      return scan(gunzipSync(buffer, { maxOutputLength: MAX }), depth + 1);
    if (buffer.length >= 4 && buffer.readUInt32LE(0) === 0x04034b50) {
      let end = -1;
      for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--)
        if (buffer.readUInt32LE(i) === 0x06054b50) {
          end = i;
          break;
        }
      if (end < 0) throw new Error('zip_invalido');
      const entries = buffer.readUInt16LE(end + 10);
      let offset = buffer.readUInt32LE(end + 16);
      for (let i = 0; i < entries; i++) {
        if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('zip_invalido');
        const flags = buffer.readUInt16LE(offset + 8),
          method = buffer.readUInt16LE(offset + 10);
        const size = buffer.readUInt32LE(offset + 20),
          plainSize = buffer.readUInt32LE(offset + 24);
        const name = buffer.readUInt16LE(offset + 28),
          extra = buffer.readUInt16LE(offset + 30),
          comment = buffer.readUInt16LE(offset + 32);
        const local = buffer.readUInt32LE(offset + 42);
        if (flags & 1 || plainSize > MAX || size > MAX || buffer.readUInt32LE(local) !== 0x04034b50)
          throw new Error('zip_invalido');
        const start =
          local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
        if (start + size > buffer.length) throw new Error('zip_invalido');
        scan(buffer.subarray(offset + 46, offset + 46 + name), depth + 1);
        const packed = buffer.subarray(start, start + size);
        if (method === 0) scan(packed, depth + 1);
        else if (method === 8) scan(inflateRawSync(packed, { maxOutputLength: MAX }), depth + 1);
        else throw new Error('zip_no_admitido');
        offset += 46 + name + extra + comment;
      }
      return;
    }
    let text = buffer.toString('utf8');
    text = text.replace(/data:application\/zip;base64,([A-Za-z0-9+/=]+)/g, (_all, encoded) => {
      scan(Buffer.from(encoded, 'base64'), depth + 1);
      return '';
    });
    for (const match of text.matchAll(/[A-Za-z0-9_-]{43,}/g)) {
      const word = match[0];
      for (let i = 0; i <= word.length - 43; i++)
        if (digests.has(sha(word.slice(i, i + 43)))) throw new Error('secreto');
    }
  }
  return scan;
}
function files(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new Error('enlace_no_admitido');
    return entry.isDirectory() ? files(file) : [file];
  });
}
const roots = [path.join(__dirname, 'test-results'), path.join(__dirname, 'playwright-report')];
try {
  if (process.argv.includes('--self-test')) {
    const secret = 'a'.repeat(43),
      digests = new Set([sha(secret)]);
    checker(digests)(Buffer.from('resultado_sin_secretos'));
    const packed = deflateRawSync(Buffer.from(secret));
    const local = Buffer.alloc(30),
      central = Buffer.alloc(46),
      end = Buffer.alloc(22);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(43, 22);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(43, 24);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(1, 8);
    end.writeUInt16LE(1, 10);
    end.writeUInt32LE(46, 12);
    end.writeUInt32LE(local.length + packed.length, 16);
    const zip = Buffer.concat([local, packed, central, end]);
    const embedded = Buffer.from('data:application/zip;base64,' + zip.toString('base64'));
    for (const buffer of [
      Buffer.from('prefijo' + secret + 'sufijo'),
      gzipSync(secret),
      zip,
      embedded,
    ]) {
      let rejected = false;
      try {
        checker(digests)(buffer);
      } catch {
        rejected = true;
      }
      if (!rejected) throw new Error('detector_inoperante');
    }
    process.stdout.write('reset_scanner_autoprueba_ok\n');
  } else {
    const runnerLog = process.argv.includes('--runner-log');
    const runnerOutput = runnerLog ? fs.readFileSync(0) : undefined;
    const hashes = fs
      .readFileSync(path.join(__dirname, '.reset-digests'), 'utf8')
      .trim()
      .split('\n');
    if (hashes.length < (runnerLog ? 1 : 4) || hashes.some(h => !/^[0-9a-f]{64}$/.test(h)))
      throw new Error('registro_incompleto');
    const scan = checker(new Set(hashes)),
      input = runnerOutput ?? fs.readFileSync(0);
    scan(input);
    if (runnerLog) {
      process.stdout.write(input);
    } else {
      const artifacts = roots.flatMap(files);
      if (!artifacts.length) throw new Error('sin_artefactos');
      for (const file of artifacts) {
        scan(Buffer.from(path.basename(file)));
        scan(fs.readFileSync(file));
      }
      process.stdout.write('reset_privacidad_verificada\n');
    }
  }
} catch (error) {
  const reason =
    error instanceof Error &&
    [
      'registro_incompleto',
      'limite',
      'zip_invalido',
      'sin_artefactos',
      'detector_inoperante',
      'zip_no_admitido',
      'secreto',
      'enlace_no_admitido',
    ].includes(error.message)
      ? error.message
      : 'lectura';
  if (!process.argv.includes('--self-test'))
    for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
  process.stderr.write('reset_privacidad_fallo ' + reason + '\n');
  process.exitCode = 1;
}
```

En `scripts/e2e.sh`, sustituir `cleanup` completo por este bloque. Tanto cleanup como `scan_pw_output` reutilizan Node de `mcr.microsoft.com/playwright:v1.66.0-noble`, la misma imagen ya usada por `pw`, sin añadir otra descarga de imagen. Se ejecuta también cuando Playwright falla, antes de destruir la pila y después de escribir sus informes; los logs solo entran por stdin al scanner. No mostrar `docker compose logs` en terminal ni guardarlos antes de escanearlos:

```bash
cleanup() {
  local result=$? scan_result
  trap - EXIT
  set +e
  "${DC[@]}" logs --no-color 2>&1 | docker run --rm -i --network none --user "$(id -u):$(id -g)" \
    -v "$PWD/e2e":/e2e -w /e2e mcr.microsoft.com/playwright:v1.66.0-noble node scan-reset-artifacts.cjs
  scan_result=$?
  if [ "$scan_result" -ne 0 ]; then result=1; fi
  rm -f e2e/.session-fixtures.json e2e/.reset-digests
  "${DC[@]}" down -v --remove-orphans
  if [ "$?" -ne 0 ]; then result=1; fi
  exit "$result"
}
```

Después de `trap cleanup EXIT`, añadir `rm -f e2e/.reset-digests` para que cuatro registros correspondan a esta ejecución. Sustituir desde `pw npm ci` hasta el final del script por este bloque. Se conservan los dos proyectos y la recreación; el scanner retiene la salida de Playwright en memoria y solo la muestra después de comprobarla. `pipefail` conserva el fallo original de Playwright aunque la salida sea limpia:

```bash
# El escáner no necesita red; el bridge alteraría la red del host durante las pruebas.
scan_pw_output() {
  docker run --rm -i --network none --user "$(id -u):$(id -g)" \
    -v "$PWD/e2e":/e2e -w /e2e mcr.microsoft.com/playwright:v1.66.0-noble node scan-reset-artifacts.cjs --runner-log
}
pw npm ci
pw node scan-reset-artifacts.cjs --self-test
pw npx playwright test --project=chromium 2>&1 | scan_pw_output
"${DC[@]}" up -d --force-recreate --wait backend frontend
REPORT=tras-recrear pw npx playwright test --project=tras-recrear 2>&1 | scan_pw_output
```

 El trap no publica secretos si detecta un fallo; falla el gate, elimina los informes afectados y deja una categoría que permite reconstruir la ejecución tras corregirla. El registro contiene únicamente hashes SHA-256 y también se elimina. El scanner no declara que haya logs de acceso de Caddy si este no los emite: comprueba los logs reales disponibles y el observador del navegador comprueba todas las URL y referencias enviadas.

- [ ] **Step 4: Ejecutar y observar el verde.**

```bash
scripts/e2e.sh
```

Esperado: código 0, `reset_scanner_autoprueba_ok`, 26 casos Chromium y un caso tras-recrear verdes, `reset_privacidad_verificada` y retirada de volúmenes y fixtures. Mailpit recibe el correo normal y el vencido. No aceptar una ejecución que haya omitido el scanner, ocultado un fallo o dejado artefactos con secretos. Este verde de la tarea cuenta como la ejecución e2e del candidato; no repetirla sin cambios.

- [ ] **Step 5: Prettier, tipos y comprobación de scripts, secuencialmente.** Usar Prettier ya instalado en backend, porque e2e no declara esa dependencia:

```bash
backend/node_modules/.bin/prettier --write e2e/tests/restablecer.spec.ts e2e/scan-reset-artifacts.cjs
cd e2e
npx tsc --noEmit
cd ..
node --check e2e/scan-reset-artifacts.cjs
bash -n scripts/e2e.sh
npm --prefix backend run typecheck
npm --prefix frontend run typecheck
```

Esperado: cada comando código 0, cero diagnósticos. El formateo no altera la semántica comprobada; si se necesita una corrección real, ejecutar solo las comprobaciones afectadas y registrar el nuevo resultado.

- [ ] **Step 6: Commit y aceptación del incremento.**

```bash
git add e2e/tests/restablecer.spec.ts e2e/scan-reset-artifacts.cjs scripts/e2e.sh .gitignore
git -c user.name=Codex -c user.email=codex@localhost commit -m "test(auth): verifica reset en HTTPS y protege sus artefactos"
```

Esperado: commit creado con los resultados de Chromium, tras-recrear y scanner registrados. Para el candidato final, Claude usa `git archive` del commit y ejecuta los comandos siguientes por separado, esperando a que termine cada uno. No lanzar backend, frontend y e2e en paralelo dentro de 3 GiB:

```bash
scripts/gate.sh backend
scripts/gate.sh frontend
```

Esperado: ambos código 0; backend `test:ci` 55 suites/610 casos, PG 16/191, frontend 37 archivos/224 casos; lint, tipos, build, Prettier y manifiesto verdes. La ejecución e2e de Step 4 aporta 26 + 1 y su evidencia se vincula al mismo contenido del commit. Claude conserva los resultados completos del hotfix y las regresiones de B8, revisa el cambio y solicita el OK de Nix para integrarlo. Si hubo cambios posteriores, el resultado anterior no acredita ese árbol. En el commit final de merge se ejecutan una vez ambos comandos de gate y, después, una vez `scripts/e2e.sh`, con idénticos recuentos mínimos. No hacer push ni tocar producción.

B9 queda bloqueado por cualquier consumo doble, resurrección de sesión, ausencia de rollback, lector o escritor antiguo fuera del preflight de solo recuentos, sus fixtures y el ledger, pérdida anticipada de digests, fallo confundido con enlace inválido o secreto en URL, referencia, logs o artefactos. No queda una espera técnica de A ni una decisión nueva de esquema para Nix; permanecen su OK de integración y el único corte de producción al cerrar B.

## Incremento 10. Inventario, registro y relleno de adjuntos

**Base, rama y aceptación:** `lavado-b/10-adjuntos` desde `lavado` en `de979925403fd61164c18ce0d3495fa04f3789a9`. En construcción: `git switch -c lavado-b/10-adjuntos de979925403fd61164c18ce0d3495fa04f3789a9`; esperado código 0. Entra en lavado después del gate sobre `git archive`, `scripts/e2e.sh`, el job `adjuntos-arm64`, revisión de Claude y OK de Nix. El coordinador hace push y registra el enlace y resultado del job ARM. Si avanza lavado, integrar mediante merge, nunca rebase. Este turno únicamente escribe y confirma el plan; no instala ni ejecuta pruebas.

**Goal:** Completar B-M6 en su parte de registro, asociaciones, estados, contabilidad e inventario físico y entregar un relleno reanudable. Ningún objeto queda publicable por ejecutar B10. Resolver además los seguimientos de B8 y B9 aprobados por Nix en `b8_b9_followups_into_b10_2026_12_17`.

**Interfaces disponibles y alcance:** A2 ya entrega `backend/src/config/uploads.ts`, volumen, runner con bloqueo asesor, transacción por migración, ledger, manifiesto y `testDb`; A6 y A10 entregan Node 24 y Alpine; A8 entrega Vitest con `mockReset: true`; A9 entrega gate y e2e HTTPS; A11 entrega CHECK y recuperación. El nombre real del preflight es `backend/src/scripts/preflightB.ts`, con lectores en `preflightMetrics.ts`. B10 construye de 3.6 UUID y clave física inmutable, ámbitos, FKs, orden, estados, consumo por objeto, inventario, clasificación y prueba acotada de decodificación. B11 implementa autorización HTTP, descriptores, cookies de medios y retirada de estáticos. B12 implementa recodificación persistente, reserva antes de multipart, activación, pendientes de 24 horas, cola y worker de borrado y UI. B10 ensaya recodificar para validar biblioteca y medir bytes, pero descarta la salida: no crea una ruta ni activa un adjunto. Las reservas de upload y `file_deletion_jobs` tendrán migración complementaria en B12; B10 usa solo 007, no 008.

**Producción:** decisión `a5_single_deployment_2026_12_16`: migraciones y relleno únicamente en el corte único al terminar B, escrituras detenidas, API anterior detenida, trabajos drenados y copia consistente previa. El volumen entonces es privado porque B11 retira todos los estáticos antes de reabrir. B10 no se despliega solo. Los originales permanecen en el volumen, sin renombrar, sobrescribir ni borrar; las filas en cuarentena no autorizan acceso. Los tres campos históricos permanecen como entrada del inventario, nunca como autorización del nuevo registro. Ningún controlador nuevo los consume. No hacer preflight productivo en esta construcción.

**Política histórica cerrada:** `note/NoteCrudController.uploadNoteImage` escribe `/uploads/note-images/<archivo>`; `getNoteImageUrl` conserva el alias `/note-images/<archivo>`; `GroupNoteController` y `getGroupNoteImageUrl` escriben el origen `APP_URL_2` más `/uploads/group-note-images/<archivo>`; `accountController` guarda `/uploads/profile-images/<archivo>`. `imageHelpers.getFullImageUrl`, `accountService` y los helpers de notas conservan esas formas y pueden reconstruir el nombre de perfil. Se admite también un nombre de perfil aislado, únicamente en `users.profile_image`, con la gramática del writer `profile-<milisegundos>-<aleatorio>.<extensión>`. Los writers actuales producen `.jpg`, `.png`, `.gif`, `.webp`; no se amplía esa lista a extensiones que estos writers no producían. Se detecta el contenido y no se confía en la extensión. Los alias no amplían raíces de disco: solo `note-images`, `group-note-images`, `profile-images`. No aceptar `/api/uploads`, rutas arbitrarias del helper permisivo, `data:`, `blob:`, query, fragmento, credenciales, escapes ni orígenes inferidos. Los orígenes exactos se toman de `API_URL`, `APP_URL`, `APP_URL_2`, sin DNS ni HTTP; Nix confirma localmente cualquier origen antiguo adicional antes del corte. Ausente de esa lista equivale a cuarentena, no a descargar.

**Presupuesto:** 250 MiB por cuenta y 1 GiB por grupo; papelera, pendientes y borrado pendiente cuentan. Los objetos de grupo no cargan al autor. El presupuesto físico y el margen son `ATTACHMENTS_BUDGET_BYTES` y `ATTACHMENTS_FREE_RESERVE_BYTES`, sin valor por defecto. `ATTACHMENTS_BACKUP_SAME_DEVICE` y, si vale `true`, `ATTACHMENTS_BACKUP_DB_BYTES` completan el coste de la copia en el mismo dispositivo. Ninguna ausencia se convierte en cero. Nix los fija con originales, canónicos previstos, temporales, duplicados, cuarentena y espacio libre del preflight. Tamaño de dump, duración, memoria máxima, espacio real y rendimiento: **se mide en el build**. Las cuotas lógicas no sustituyen ese presupuesto. Superar cuota no borra datos ni impide texto, lectura o borrado; B12 deniega nuevas subidas.

**Ejecución:** comandos desde la raíz, Node 24, PostgreSQL desechable del gate, variables sintéticas y 3 GiB. Un comando de comprobación cada vez. Rojo y verde una vez por árbol; registrar resultado con el commit; no repetir sobre un commit inalterado. El gate completo corre sobre el candidato y una vez sobre el merge final. Todo resultado siguiente es esperado, no ejecutado en este turno. Los bloques «crear» son archivos completos; las sustituciones nombran el símbolo y el texto preciso. Los mocks de Vitest se configuran dentro de `beforeEach` o del caso. Las transacciones, carreras y reanudaciones usan PostgreSQL real. El reloj se inyecta. No añadir logs dinámicos ni ampliar `safe` en `logSinks.test.ts`: solo literales. No emitir errores crudos ni nombres, paths, ids, hashes o contenido en stdout/stderr. Los fixtures son sintéticos.

| Al terminar | backend test:ci | test:pg | frontend Vitest | Chromium + tras-recrear |
| --- | --- | --- | --- | --- |
| Base | 55/610 | 16/191 | 37/224 | 26 + 1 |
| 10.0 | 55/610 | 16/191 | 37/226 | 27 + 1 |
| 10.1 | 55/610 | 17/196 | 37/226 | 27 + 1 |
| 10.2 | 56/620 | 17/196 | 37/226 | 27 + 1 |
| 10.3 | 57/631 | 17/196 | 37/226 | 27 + 1 |
| 10.4 | 58/635 | 18/212 | 37/226 | 27 + 1 |
| 10.5 | 59/639 | 19/220 | 37/226 | 27 + 1 |

Tras la revisión de Claude se añaden una prueba de entorno, cuatro de decisiones, una de referencias ausentes, cinco PG de relleno y cinco PG de preflight. Se conservan todos los nombres anteriores, incluido «archivo cambiado o desaparecido invalida asociaciones sin liberar los originales»: ahora comprueba invalidación del avance con `inventario_cambiado`, enlaces pendientes no publicables intactos y ningún consumo liberado. No se necesita `--allow-missing-tests`. Los deltas corresponden a los `it` e `it.each` de abajo; no reducir pruebas anteriores para cuadrarlos. Los tests existentes cuyo contrato cambia conservan su nombre y caso. Los comandos dirigidos no acreditan el total de la tabla: lo acredita el gate.

### Task 10.0: Cierre inmediato después de cambiar contraseña y PostgreSQL homogéneo

**Files:** modificar `frontend/src/services/accountService.ts`, `frontend/src/pages/settings.tsx`, `frontend/src/pages/ResetPassword.tsx`, `frontend/src/pages/__tests__/settingsAccountSync.test.tsx`, `frontend/src/pages/__tests__/ResetPassword.test.tsx`, `.github/workflows/ci.yml`, `docs/architecture.md`; crear `e2e/tests/cambio-clave.spec.ts`.

**Interfaces:** Consumes: `reloginRequired` de ambos controladores, `closeSession`, épocas de tokenStore y `sessionVersion`, Login con `state.message`, helpers e2e y la imagen de Compose. Produces: cierre local sin POST de logout y navegación inmediata. Delta: Vitest +2 casos, e2e +1; resto cero.

- [ ] **Step 1: Pruebas.** Dentro del describe existente de `settingsAccountSync.test.tsx`, añadir estos dos casos; usan sus helpers y su `beforeEach` real:

```tsx
it.each([false, true])('obedece reloginRequired=%s de la respuesta', async required => {
  mockUpdateUser.mockResolvedValue({ user: storedUser, reloginRequired: required });
  const user = userEvent.setup();
  renderApp();
  await user.click(await screen.findByRole('button', { name: 'Editar datos' }));
  await user.type(passwordField('currentPassword'), 'Actual123');
  await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
  await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledTimes(1));
  if (required) {
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/login', {
      replace: true, state: { message: 'Contraseña actualizada. Inicia sesión de nuevo.' },
    }));
    expect(tokenStore.get()).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();
  } else {
    expect(tokenStore.get()).toBe('access-token');
    expect(mockNavigate).not.toHaveBeenCalledWith('/login', expect.anything());
  }
  expect((api.post as Mock).mock.calls.filter(([url]) => url === '/auth/logout')).toHaveLength(0);
});
```

Corrección de construcción 10.0: en `beforeEach`, el mock de `refreshAccessToken` debe guardar `access-token` en `tokenStore` antes de devolverlo, como hace el servicio real. `mockResolvedValue` solo actualiza el estado de AuthContext y deja falsa la guarda del caso `false`.

En el caso existente de ResetPassword «éxito cierra sesión…», quitar únicamente `vi.useFakeTimers()` y el bloque `act` que adelanta 3000 ms; conservar todas las aserciones y sustituir la última por:

```tsx
expect(mockNavigate).toHaveBeenCalledWith('/login', {
  replace: true, state: { message: 'Contraseña actualizada. Inicia sesión de nuevo.' },
});
expect(mockPost.mock.calls.filter(([url]) => url === '/auth/logout')).toHaveLength(0);
```

Crear el e2e:

```ts
import { expect, test } from '@playwright/test';
import { createUser, loginUI } from '../helpers/users';
test('cambiar clave cierra localmente y presenta login sin otro logout', async ({ page, request }) => {
  const user = await createUser(request);
  await loginUI(page, user);
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Editar datos' }).click();
  await page.locator('form input[name="currentPassword"]:visible').fill(user.password);
  await page.locator('input[name="newPassword"]').fill('Nueva-e2e-2B');
  await page.locator('input[name="confirmNewPassword"]').fill('Nueva-e2e-2B');
  let logouts = 0;
  page.on('request', r => { if (new URL(r.url()).pathname === '/api/auth/logout') logouts++; });
  const saved = page.waitForResponse(r => r.url().endsWith('/api/account/update') && r.request().method() === 'PUT');
  await page.getByRole('button', { name: 'Guardar cambios' }).click();
  expect((await saved).status()).toBe(200);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByText('Contraseña actualizada. Inicia sesión de nuevo.')).toBeVisible();
  expect(logouts).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem('user'))).toBeNull();
  await loginUI(page, { ...user, password: 'Nueva-e2e-2B' });
});
```

- [ ] **Step 2: Rojo.** `(cd frontend && npx vitest run src/pages/__tests__/settingsAccountSync.test.tsx src/pages/__tests__/ResetPassword.test.tsx)`; esperado fallo en navegación inmediata del reset y caso `true` de Ajustes. El caso `false`, las barreras de respuesta tardía, la limpieza del reset y las regresiones de B7 ya están verdes en la base. No ejecutar e2e dos veces: el nuevo comportamiento se demuestra rojo con Vitest y verde en el gate e2e final.

- [ ] **Step 3: Implementación mínima.** Añadir `reloginRequired?: boolean;` a `UpdateResponse`. En settings importar `closeSession` junto a `sessionVersion`. En settings y ResetPassword importar `startTransition` de React. En `handleSubmit`, el ancla anterior es `if (!currentSave()) return;` y la posterior es `if (response.user) {`. Insertar exclusivamente entre esas dos líneas:

```tsx
if (response.reloginRequired === true) {
  // El cierre local es síncrono; React publica sesión y ruta en la misma transición.
  startTransition(() => {
    closeSession();
    navigate('/login', {
      replace: true, state: { message: 'Contraseña actualizada. Inicia sesión de nuevo.' },
    });
  });
  return;
}
```

Conservar el flujo histórico de cambio de email y las barreras de respuesta tardía. El nuevo bloque sale antes de ese flujo, por lo que no invoca `authLogout` cuando el servidor ya revocó. `closeSession` de B7 invalida la época, emite el cierre privado y propaga el cambio entre pestañas; AuthContext, medios e impresión consumen esa misma señal. En ResetPassword sustituir `const response = await api.post('/password/reset', {` por `await api.post('/password/reset', {` y sustituir solo el tramo del `try` de `onSubmit` situado entre el cierre de `await api.post('/password/reset', { token, newPassword: data.newPassword });` y `} catch (error: unknown) {`. Ese tramo empieza por `clearResetToken();` y acaba en `}, 3000);`; el reemplazo completo entre ambas anclas es:

```tsx
clearResetToken();
// El cierre local es síncrono; React publica sesión y ruta en la misma transición.
startTransition(() => {
  closeSession();
  navigate('/login', {
    replace: true, state: { message: 'Contraseña actualizada. Inicia sesión de nuevo.' },
  });
});
```

Corrección B10f: React Router 7 actualiza la ubicación dentro de `startTransition`; el cierre privado urgente podía renderizar PrivateRoute con la ruta anterior y reemplazar el login con mensaje por otro sin estado. Agrupar ambos cambios conserva la limpieza síncrona de usuario y token antes de montar Login, sin POST de logout. Crear `frontend/src/__tests__/reloginRoutes.test.tsx` con AuthProvider, PrivateRoute, Login, settings y ResetPassword reales bajo MemoryRouter: dos recorridos desde una ruta privada, comprobando mensaje, usuario y token borrados ya al renderizar Login y ausencia de revocación adicional. El rojo de B10f falla en settings por mensaje ausente; reset pasa. Estos dos casos se añaden a los totales anteriores. Retirar de ResetPassword el estado muerto `isSuccess`, su setter y «Redireccionando al inicio de sesión...»: el aviso de error usa `alert alert-error` con su icono y el formulario se renderiza sin condición de éxito.

La respuesta exitosa del endpoint siempre exige relogin; no se conserva una sesión si un servidor omitiera accidentalmente el flag. Se conserva la validación y todo el manejo de errores de B9. Sustituir `image: postgres:16-alpine` por `image: postgres:16.16-alpine3.25` en el servicio postgres de CI y en el ejemplo de architecture; Compose ya usa esa imagen.

- [ ] **Step 4: Verde.** Repetir el comando Vitest del paso 2, esperado todos los casos verdes y +2 casos frente a la base; el reset no necesita avanzar el reloj. El nuevo e2e se ejecuta con el conjunto completo en 10.5: 27 Chromium y 1 tras-recrear.

- [ ] **Step 5: Formato y tipos.** Ejecutar, secuencialmente:

```sh
(cd frontend && npx prettier --write src/services/accountService.ts src/pages/settings.tsx src/pages/ResetPassword.tsx src/pages/__tests__/settingsAccountSync.test.tsx src/pages/__tests__/ResetPassword.test.tsx)
(cd frontend && npm run typecheck)
./backend/node_modules/.bin/prettier --config .prettierrc --write .github/workflows/ci.yml e2e/tests/cambio-clave.spec.ts
(cd backend && npm run typecheck)
```

Esperado código 0 en los cuatro; Markdown sigue excluido. No usar el typecheck provisional de los primeros incrementos.

- [ ] **Step 6: Commit.** `git add frontend/src/services/accountService.ts frontend/src/pages/settings.tsx frontend/src/pages/ResetPassword.tsx frontend/src/pages/__tests__/settingsAccountSync.test.tsx frontend/src/pages/__tests__/ResetPassword.test.tsx .github/workflows/ci.yml docs/architecture.md e2e/tests/cambio-clave.spec.ts` y `git -c user.name=Codex -c user.email=codex@localhost commit -m "fix(auth): cierra la sesión al confirmar el cambio de contraseña"`. Esperado commit con esos ocho archivos y resultado dirigido registrado.

### Task 10.1: B-M6, registro relacional y contabilidad sin cascadas destructivas

**Files:** crear `backend/migrations/007_registro_adjuntos.sql`, `backend/src/__tests__/pg/attachmentMigration.test.ts`; modificar las expectativas de versiones de `backend/src/__tests__/pg/sessionMigration.test.ts` y `sharingMigration.test.ts`.

**Interfaces:** Consumes: runner, lock, ledger y manifiesto 000 a 003 inmutable; FKs de usuarios, grupos y notas. Produces: registro, ámbitos técnicos persistentes, asociaciones, estados, inventario y progreso. Delta: test:pg +1 archivo/+5 casos.

- [ ] **Step 1: Prueba.** Crear:

```ts
import fs from 'fs';
import path from 'path';
import { Pool } from 'pg';
import { createEmptyDb, applyHistorically, migrationsWith, withClient, EmptyDb, MIGRATIONS_DIR, MANIFEST_PATH } from '../helpers/testDb';
import { runMigrations } from '../../migrator/runner';
import { readManifest, diffManifests } from '../../migrator/manifest';
let db: EmptyDb, pool: Pool, dir: string;
const options = () => ({ connection: db.connection, migrationsDir: MIGRATIONS_DIR, manifestPath: MANIFEST_PATH });
beforeEach(async () => { db = await createEmptyDb(); pool = new Pool(db.connection); dir = migrationsWith({}); });
afterEach(async () => { await pool.end(); await db.drop(); fs.rmSync(dir, { recursive: true, force: true }); });
it('007 converge desde vacío e histórico, con el mismo manifiesto', async () => {
  await runMigrations(options());
  const fresh = await withClient(db.connection,readManifest);
  const old = await createEmptyDb();
  const p = new Pool(old.connection);
  try {
    await applyHistorically(old.connection);
    await runMigrations({ ...options(), connection: old.connection });
    expect(diffManifests(fresh, await withClient(old.connection,readManifest))).toEqual([]);
    expect((await p.query("SELECT to_regclass('attachments') t")).rows[0].t).toBe('attachments');
  } finally { await p.end(); await old.drop(); }
});
it('dos runners y repetición anotan 007 una vez', async () => {
  await Promise.all([runMigrations(options()), runMigrations(options())]);
  await runMigrations(options());
  expect((await pool.query("SELECT count(*)::int n FROM schema_migrations WHERE version='007'")).rows[0].n).toBe(1);
});
it('rollback de 007 no deja tablas ni ledger parcial', async () => {
  await expect(runMigrations({ ...options(), beforeCommit: async (_step, c) => {
    if ((await c.query("SELECT to_regclass('attachments') t")).rows[0].t) throw new Error('corte_sintetico');
  } })).rejects.toThrow();
  expect((await pool.query("SELECT to_regclass('attachments') t")).rows[0].t).toBeNull();
  expect((await pool.query("SELECT count(*)::int n FROM schema_migrations WHERE version='007'")).rows[0].n).toBe(0);
  await runMigrations(options());
});
it('checksum alterado bloquea el runner', async () => {
  await runMigrations(options());
  fs.appendFileSync(path.join(dir, '007_registro_adjuntos.sql'), '\nSELECT 1;\n');
  await expect(runMigrations({ ...options(), migrationsDir: dir })).rejects.toThrow();
});
it('las claves y los estados no permiten resucitar ni publicar originales', async () => {
  await runMigrations(options());
  const { rows: [a] } = await pool.query("INSERT INTO attachments(state,created_at,updated_at) VALUES('quarantine',$1,$1) RETURNING id,object_key", [new Date(0)]);
  await expect(pool.query("UPDATE attachments SET state='active' WHERE id=$1", [a.id])).rejects.toMatchObject({ code: '23514' });
  await expect(pool.query("UPDATE attachments SET object_key=gen_random_uuid() WHERE id=$1", [a.id])).rejects.toMatchObject({ code: '23514' });
  await pool.query("UPDATE attachments SET state='deletion_pending' WHERE id=$1", [a.id]);
  await pool.query("UPDATE attachments SET state='deleted' WHERE id=$1", [a.id]);
  await expect(pool.query("UPDATE attachments SET state='pending' WHERE id=$1", [a.id])).rejects.toMatchObject({ code: '23514' });
  await expect(pool.query('DELETE FROM attachments WHERE id=$1',[a.id])).rejects.toMatchObject({code:'23514'});
  expect((await pool.query('SELECT max_bytes,reserve_bytes FROM attachment_budget')).rows).toEqual([{ max_bytes: null, reserve_bytes: null }]);
});
```

- [ ] **Step 2: Rojo.** `(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/attachmentMigration.test.ts)`; esperado fallo por tabla/007 ausentes; convergencia sin comprobar `attachments` sería una guarda ya verde, por eso se comprueba la tabla. No sustituir PostgreSQL por mocks.

- [ ] **Step 3: Implementación.** Crear 007 completa. El runner pone su bloqueo y transacción; no incluir BEGIN/COMMIT propios ni alterar el manifiesto histórico. La clave canónica se reserva incluso cuando todavía no existe ese archivo. La fila terminal se conserva como tombstone y el trigger impide borrarla, por lo que UNIQUE sigue impidiendo reutilizar una clave después del borrado físico. Una FK restrictiva evita perder asociaciones por cascada antes de que B12 las enumere y encole.

```sql
LOCK TABLE users, user_groups, notes, group_notes IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE IF NOT EXISTS attachment_scopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('personal','group')),
  user_id uuid UNIQUE REFERENCES users(id) ON DELETE SET NULL,
  group_id uuid UNIQUE REFERENCES user_groups(id) ON DELETE SET NULL,
  CHECK ((kind='personal' AND group_id IS NULL) OR (kind='group' AND user_id IS NULL))
);
CREATE TABLE IF NOT EXISTS attachment_budget (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  max_bytes bigint CHECK (max_bytes > 0),
  reserve_bytes bigint CHECK (reserve_bytes >= 0),
  CHECK ((max_bytes IS NULL) = (reserve_bytes IS NULL))
);
INSERT INTO attachment_budget(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS attachment_inventory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  physical_id text UNIQUE NOT NULL,
  paths text[] NOT NULL,
  bytes bigint NOT NULL CHECK (bytes >= 0),
  fingerprint text CHECK(fingerprint IS NULL OR fingerprint ~ '^[0-9a-f]{64}$'),
  category text NOT NULL CHECK (category IN ('regular','symlink','nonregular','unreadable','missing','unsafe')),
  inspection jsonb,
  phase text NOT NULL DEFAULT 'discovered' CHECK (phase IN ('discovered','inspected','registered','associated','quarantined')),
  reason text CHECK(reason IN ('decision_operador','decision_parcial','datos_no_admitidos')),
  skip_reason text CHECK(skip_reason='borrado_en_curso'),
  updated_at timestamptz NOT NULL,
  CHECK (cardinality(paths)>0)
);
CREATE TABLE IF NOT EXISTS attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  object_key uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  inventory_id uuid UNIQUE REFERENCES attachment_inventory(id) ON DELETE RESTRICT,
  scope_id uuid REFERENCES attachment_scopes(id) ON DELETE RESTRICT,
  uploader_id uuid REFERENCES users(id) ON DELETE SET NULL,
  bytes bigint NOT NULL DEFAULT 0 CHECK (bytes>=0),
  format text CHECK (format IN ('jpeg','png','webp','gif')),
  width integer CHECK (width>0), height integer CHECK (height>0),
  state text NOT NULL CHECK (state IN ('reserved','pending','active','quarantine','deletion_pending','deleted')),
  canonical_ready boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
  CHECK (state NOT IN ('pending','active') OR scope_id IS NOT NULL),
  CHECK (state<>'active' OR (canonical_ready AND format IN ('jpeg','png','webp') AND width IS NOT NULL AND height IS NOT NULL)),
  CHECK (NOT canonical_ready OR bytes<=10485760),
  UNIQUE(id,scope_id)
);
CREATE TABLE IF NOT EXISTS note_attachments (
  note_id uuid NOT NULL REFERENCES notes(id) ON DELETE RESTRICT,
  attachment_id uuid NOT NULL REFERENCES attachments(id) ON DELETE RESTRICT,
  position integer NOT NULL CHECK(position BETWEEN 0 AND 9),
  PRIMARY KEY(note_id,attachment_id), UNIQUE(note_id,position)
);
CREATE TABLE IF NOT EXISTS group_note_attachments (
  note_id uuid NOT NULL REFERENCES group_notes(id) ON DELETE RESTRICT,
  attachment_id uuid NOT NULL REFERENCES attachments(id) ON DELETE RESTRICT,
  position integer NOT NULL CHECK(position BETWEEN 0 AND 9),
  PRIMARY KEY(note_id,attachment_id), UNIQUE(note_id,position)
);
CREATE TABLE IF NOT EXISTS profile_attachments (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  attachment_id uuid NOT NULL REFERENCES attachments(id) ON DELETE RESTRICT,
  position integer NOT NULL DEFAULT 0 CHECK(position=0)
);
CREATE TABLE IF NOT EXISTS attachment_legacy_refs (
  source text NOT NULL CHECK(source IN ('notas','grupos','perfiles')),
  target_id uuid NOT NULL,
  position integer NOT NULL CHECK(position>=0),
  owner_id uuid,
  raw_ref text,
  inventory_id uuid REFERENCES attachment_inventory(id) ON DELETE RESTRICT,
  category text NOT NULL CHECK(category IN ('relativa_admitida','absoluta_admitida','absoluta_no_admitida','esquema_no_http','path_inseguro','formato_no_reconocido')),
  PRIMARY KEY(source,target_id,position)
);
CREATE TABLE IF NOT EXISTS attachment_quarantine_decisions (
  target_kind text NOT NULL CHECK(target_kind IN ('referencia','objeto')),
  target_key text NOT NULL,
  inventory_id uuid NOT NULL REFERENCES attachment_inventory(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK(action='cuarentena'),
  reason text NOT NULL DEFAULT 'decision_operador' CHECK(reason='decision_operador'),
  applied_at timestamptz NOT NULL,
  PRIMARY KEY(target_kind,target_key)
);
CREATE INDEX IF NOT EXISTS attachment_refs_inventory ON attachment_legacy_refs(inventory_id);
CREATE INDEX IF NOT EXISTS attachments_scope ON attachments(scope_id,id);
CREATE INDEX IF NOT EXISTS attachment_inventory_phase ON attachment_inventory(phase,id);
CREATE FUNCTION guard_attachment_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.object_key<>OLD.object_key OR NEW.inventory_id IS DISTINCT FROM OLD.inventory_id
     OR NEW.scope_id IS DISTINCT FROM OLD.scope_id THEN
    RAISE EXCEPTION 'adjunto_inmutable' USING ERRCODE='23514';
  END IF;
  IF NEW.state<>OLD.state AND NOT (
    (OLD.state='reserved' AND NEW.state IN ('pending','quarantine','deletion_pending')) OR
    (OLD.state='pending' AND NEW.state IN ('active','quarantine','deletion_pending')) OR
    (OLD.state='active' AND NEW.state IN ('quarantine','deletion_pending')) OR
    (OLD.state='quarantine' AND NEW.state='deletion_pending') OR
    (OLD.state='deletion_pending' AND NEW.state='deleted')
  ) THEN RAISE EXCEPTION 'transicion_invalida' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER attachment_state BEFORE UPDATE ON attachments FOR EACH ROW EXECUTE FUNCTION guard_attachment_state();
CREATE FUNCTION retain_attachment_key() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'conservar_clave' USING ERRCODE='23514';
END $$;
CREATE TRIGGER attachment_tombstone BEFORE DELETE ON attachments FOR EACH ROW EXECUTE FUNCTION retain_attachment_key();
CREATE FUNCTION guard_attachment_link() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner uuid; wanted text; s attachment_scopes; a attachments;
BEGIN
  PERFORM singleton FROM attachment_budget WHERE singleton FOR UPDATE;
  IF TG_TABLE_NAME='note_attachments' THEN
    SELECT user_id INTO owner FROM notes WHERE id=NEW.note_id FOR UPDATE;
    wanted:='personal';
  ELSIF TG_TABLE_NAME='group_note_attachments' THEN
    SELECT group_id INTO owner FROM group_notes WHERE id=NEW.note_id FOR UPDATE;
    wanted:='group';
  ELSE
    SELECT id INTO owner FROM users WHERE id=NEW.user_id FOR UPDATE;
    wanted:='personal';
  END IF;
  SELECT * INTO a FROM attachments WHERE id=NEW.attachment_id FOR UPDATE;
  SELECT * INTO s FROM attachment_scopes WHERE id=a.scope_id FOR UPDATE;
  IF owner IS NULL OR a.id IS NULL OR a.state NOT IN ('pending','active') OR s.kind IS DISTINCT FROM wanted
     OR (wanted='personal' AND s.user_id IS DISTINCT FROM owner)
     OR (wanted='group' AND s.group_id IS DISTINCT FROM owner) THEN
    RAISE EXCEPTION 'ambito_invalido' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER note_attachment_scope BEFORE INSERT OR UPDATE ON note_attachments FOR EACH ROW EXECUTE FUNCTION guard_attachment_link();
CREATE TRIGGER group_attachment_scope BEFORE INSERT OR UPDATE ON group_note_attachments FOR EACH ROW EXECUTE FUNCTION guard_attachment_link();
CREATE TRIGGER profile_attachment_scope BEFORE INSERT OR UPDATE ON profile_attachments FOR EACH ROW EXECUTE FUNCTION guard_attachment_link();
CREATE FUNCTION guard_attachment_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='notes' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id AND EXISTS(SELECT 1 FROM note_attachments WHERE note_id=OLD.id) THEN
      RAISE EXCEPTION 'ambito_inmutable' USING ERRCODE='23514';
    END IF;
  ELSIF TG_TABLE_NAME='group_notes' THEN
    IF NEW.group_id IS DISTINCT FROM OLD.group_id AND EXISTS(SELECT 1 FROM group_note_attachments WHERE note_id=OLD.id) THEN
      RAISE EXCEPTION 'ambito_inmutable' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER note_attachment_owner BEFORE UPDATE OF user_id ON notes FOR EACH ROW EXECUTE FUNCTION guard_attachment_owner();
CREATE TRIGGER group_attachment_owner BEFORE UPDATE OF group_id ON group_notes FOR EACH ROW EXECUTE FUNCTION guard_attachment_owner();
CREATE FUNCTION guard_attachment_scope_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind<>OLD.kind OR
     (NEW.user_id IS NOT NULL AND NEW.user_id IS DISTINCT FROM OLD.user_id) OR
     (NEW.group_id IS NOT NULL AND NEW.group_id IS DISTINCT FROM OLD.group_id) THEN
    RAISE EXCEPTION 'ambito_inmutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER attachment_scope_owner BEFORE UPDATE ON attachment_scopes FOR EACH ROW EXECUTE FUNCTION guard_attachment_scope_owner();
CREATE VIEW attachment_scope_usage AS
 SELECT s.id,s.kind,s.user_id,s.group_id,
 coalesce(sum(a.bytes) FILTER(WHERE a.state<>'deleted'),0)::bigint AS bytes,
 CASE WHEN s.kind='personal' THEN 262144000 ELSE 1073741824 END::bigint AS quota
 FROM attachment_scopes s LEFT JOIN attachments a ON a.scope_id=s.id GROUP BY s.id;
CREATE VIEW attachment_physical_usage AS
 SELECT coalesce(sum(bytes),0)::bigint AS original_bytes FROM attachment_inventory;
```

La vista cuenta una fila de adjunto, nunca el producto de enlaces; la vista física cuenta una identidad `(dev,ino)` una vez. Copias de igual contenido con distinto inode permanecen como dos objetos físicos y dos consumos. Los propietarios técnicos pueden quedar nulos al borrar cuentas/grupos sin eliminar bytes ni trabajos futuros. `uploader_id` queda nulo para originales sin atribución fiable; no se infiere que el autor de una nota sea quien subió un archivo de grupo. B12 ampliará el consumo con reservas y liberación física; B13 sustituirá los borrados históricos. El orden común de las operaciones de B10 es presupuesto global, destinos ordenados por tipo e id, adjuntos por id y ámbitos por id. El trigger reproduce el orden de una asociación individual; el repositorio bloquea el conjunto antes de insertar. Se serializa globalmente en el corte, sin esperar throughput de uploads.

En los dos tests existentes de ledger sustituir únicamente la lista esperada `['000', '001', '002', '003', '004', '005', '006']` por `['000', '001', '002', '003', '004', '005', '006', '007']`. Conservar todos los casos. El manifiesto de adopción sigue siendo 000 a 003; `readManifest` demuestra igualdad del esquema final.

- [ ] **Step 4: Verde.** `(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/attachmentMigration.test.ts src/__tests__/pg/sessionMigration.test.ts src/__tests__/pg/sharingMigration.test.ts)`; esperado todas verdes, cinco casos nuevos. `(cd backend && npm run migrate:manifest:check)`; esperado código 0 sin diff del manifiesto.

- [ ] **Step 5: Formato y tipos.** `(cd backend && npx prettier --write src/__tests__/pg/attachmentMigration.test.ts src/__tests__/pg/sessionMigration.test.ts src/__tests__/pg/sharingMigration.test.ts)` y después `(cd backend && npm run typecheck)`; ambos código 0. SQL se revisa con el parser del runner y PostgreSQL, no con un plugin de Prettier inexistente.

- [ ] **Step 6: Commit.** `git add backend/migrations/007_registro_adjuntos.sql backend/src/__tests__/pg/attachmentMigration.test.ts backend/src/__tests__/pg/sessionMigration.test.ts backend/src/__tests__/pg/sharingMigration.test.ts` y `git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(adjuntos): crea registro y asociaciones con ámbito"`; esperado un commit y el resultado PG registrado.

### Task 10.2: Decodificador de inspección acotado y prueba nativa ARM

**Files:** crear `backend/src/attachments/imageInspection.ts`, `backend/src/__tests__/attachmentImage.test.ts`, `backend/src/__tests__/helpers/syntheticImages.ts`, `backend/Dockerfile.image-check`; modificar `backend/package.json`, `backend/package-lock.json`, `.github/workflows/ci.yml`.

**Interfaces:** Consumes: buffers sintéticos o lecturas verificadas del volumen; Node 24, Alpine y sharp fijado en lock. Produces: categoría cerrada, dimensiones, bytes canónicos previstos y flags agregables; nunca guarda ni sirve la salida. Delta: test:ci +1 archivo/+10 casos. La misma suite corre en x86_64 y aarch64.

- [ ] **Step 1: Fixtures y prueba.** Crear `syntheticImages.ts`:

```ts
import sharp from 'sharp';
export const gif = (frames = 1): Buffer => Buffer.from(
  '47494638396101000100800000000000ffffff' +
  '21f90401000000002c0000000001000100000202440100'.repeat(frames) + '3b', 'hex');
export async function synthetic(format: 'jpeg' | 'png' | 'webp' | 'gif'): Promise<Buffer> {
  if (format === 'gif') return gif();
  const pixels = Buffer.from([255,0,0,255, 0,255,0,0, 0,0,255,255, 255,255,0,128, 0,0,0,255, 255,255,255,255]);
  const encoded=await sharp(pixels, { raw: { width: 3, height: 2, channels: 4 } })
    .toFormat(format).withMetadata({ orientation: 6 }).toBuffer();
  if(format!=='jpeg')return encoded;
  const marker=Buffer.from('B10_METADATA_MARKER');
  const comment=Buffer.alloc(4);comment[0]=255;comment[1]=254;comment.writeUInt16BE(marker.length+2,2);
  return Buffer.concat([encoded.subarray(0,2),comment,marker,encoded.subarray(2)]);
}
```

Crear `attachmentImage.test.ts`:

```ts
import sharp from 'sharp';
import { inspectImage, decoderEnvironment } from '../attachments/imageInspection';
import { spawnSync } from 'child_process';
import { gif, synthetic } from './helpers/syntheticImages';
it.each(['jpeg','png','webp','gif'] as const)('recodifica %s sin metadatos', async format => {
  const result = await inspectImage(await synthetic(format));
  expect(result.category).toBe(format);
  expect(result.outputBytes).toBeGreaterThan(0);
  expect(result.outputMetadata).toBe(false);
  expect(result.outputFormat).toBe(format === 'gif' ? 'png' : format);
  if (format === 'png' || format === 'webp' || format === 'gif') expect(result.transparent).toBe(true);
});
it('el hijo no recibe secretos del entorno del padre',()=>{
  const previous=process.env.B10_SMTP_SECRET;
  process.env.B10_SMTP_SECRET='SEÑUELO_NO_HEREDAR';
  try{
    const child=spawnSync(process.execPath,['-e',"process.stdout.write(JSON.stringify({present:Object.hasOwn(process.env,'B10_SMTP_SECRET'),keys:Object.keys(process.env).sort(),path:process.env.PATH}))"],{env:decoderEnvironment(),encoding:'utf8'});
    expect(child.status).toBe(0);
    expect(JSON.parse(child.stdout)).toEqual({present:false,keys:['MALLOC_ARENA_MAX','PATH','VIPS_CONCURRENCY'],path:'/usr/local/bin:/usr/bin:/bin'});
    expect(child.stderr).toBe('');
  }finally{if(previous===undefined)delete process.env.B10_SMTP_SECRET;else process.env.B10_SMTP_SECRET=previous;}
});
it('aplica orientación 6 antes de medir la salida', async () => {
  const result = await inspectImage(await synthetic('jpeg'));
  expect(result).toMatchObject({ width: 2, height: 3, metadata: true, outputMetadata: false });
});
it.each([Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), Buffer.from([255,216,255,0])])(
  'rechaza contenido ajeno o truncado', async input => {
    expect(['no_admitido','corrupto']).toContain((await inspectImage(input)).category);
  });
it('rechaza GIF animado y cabeceras de animación PNG y WebP', async () => {
  expect((await inspectImage(gif(2))).category).toBe('animacion');
  const png = await synthetic('png');
  const actl = Buffer.alloc(20); actl.writeUInt32BE(8); actl.write('acTL',4);
  expect((await inspectImage(Buffer.concat([png.subarray(0,33),actl,png.subarray(33)]))).category).toBe('animacion');
  const webp = Buffer.concat([Buffer.from('RIFF'),Buffer.alloc(4),Buffer.from('WEBPANIM'),Buffer.alloc(10)]);
  webp.writeUInt32LE(webp.length-8,4);
  expect((await inspectImage(webp)).category).toBe('animacion');
});
it('limita entrada, píxeles, dimensiones y tiempo sin propagar errores', async () => {
  expect((await inspectImage(Buffer.alloc(25*1024*1024+1))).category).toBe('limite_recursos');
  const wide = await sharp({ create: { width: 8193, height: 1, channels: 3, background: 'white' } }).png().toBuffer();
  expect((await inspectImage(wide)).overDimension).toBe(true);
  const large = await sharp({ create: { width: 5000, height: 5000, channels: 3, background: 'white' } }).png().toBuffer();
  expect((await inspectImage(large)).overPixels).toBe(true);
  expect((await inspectImage(await synthetic('png'), 1)).category).toBe('limite_recursos');
});
```

- [ ] **Step 2: Rojo.** `(cd backend && npx jest --runInBand --runTestsByPath src/__tests__/attachmentImage.test.ts)`; esperado módulo nuevo ausente. Preparar la dependencia solo al construir: copiar los archivos `package.json` y `package-lock.json` de la evidencia `06-impl-b/b10-prep/` sobre los del backend, con sharp 0.35.6; las dependencias ya están instaladas y este sandbox no permite red ni ejecuta npm install; esperado package y lock con versión exacta e integridades, sin `--ignore-scripts`, sin `--omit=optional` y sin editar lock a mano. La instalación no es evidencia ARM.

- [ ] **Step 3: Implementación.** Crear `imageInspection.ts`. El hijo no recibe paths: solo stdin binario. Su entorno contiene únicamente PATH, VIPS_CONCURRENCY y MALLOC_ARENA_MAX; sharp se resuelve desde las dependencias locales del cwd, sin NODE_PATH ni credenciales heredadas. Una imagen sana que supera píxeles o dimensión conserva su categoría de formato y los flags; `limite_recursos` queda para plazo, cola llena, más de 25 MiB de entrada o caída del hijo. Tiene un trabajo, un hilo vips, caché desactivada, tiempo límite y salida acotada; el padre mata y espera el cierre. La cola máxima es ocho, con concurrencia uno. No se usa un simple Promise.race que deje vips trabajando.

En la corrección B10f, PATH es constante y no se lee del entorno del padre ni se añade a `.env.example`. Añadir a `backend/.env.example` estas dos variables operativas, con el corte vacío:

```dotenv
# Corte de adjuntos: indicar writes-stopped solo tras detener todos los escritores.
B_ATTACHMENTS_CUTOVER=
# Plazo máximo del censo de adjuntos en milisegundos.
B_PREFLIGHT_SCAN_TIMEOUT_MS=30000
```

```ts
import { spawn } from 'child_process';
export function decoderEnvironment():NodeJS.ProcessEnv {
  return { PATH:'/usr/local/bin:/usr/bin:/bin', VIPS_CONCURRENCY:'1', MALLOC_ARENA_MAX:'2' };
}
export type ImageCategory = 'jpeg'|'png'|'webp'|'gif'|'animacion'|'no_admitido'|'corrupto'|'limite_recursos';
export interface Inspection {
  category: ImageCategory; inputBytes: number; outputBytes: number;
  width: number; height: number; metadata: boolean; outputMetadata: boolean;
  outputFormat: string; transparent: boolean; overInput: boolean; overPixels: boolean;
  overDimension: boolean; overOutput: boolean;
}
const empty = (bytes: number, category: ImageCategory): Inspection => ({ category, inputBytes: bytes,
  outputBytes: 0,width: 0,height: 0,metadata: false,outputMetadata: false,outputFormat: '',
  transparent: false,overInput: bytes>10485760,overPixels: false,overDimension: false,overOutput: false });
const childCode = String.raw`
const sharp = require('sharp');
sharp.cache(false); sharp.concurrency(1);
const chunks=[]; let bytes=0;
process.stdin.on('data', b=>{ bytes+=b.length; if(bytes>26214400) process.exit(2); chunks.push(b); });
process.stdin.on('end', async()=>{
 const b=Buffer.concat(chunks);
 const r={category:'corrupto',inputBytes:b.length,outputBytes:0,width:0,height:0,metadata:false,
 outputMetadata:false,outputFormat:'',transparent:false,overInput:b.length>10485760,
 overPixels:false,overDimension:false,overOutput:false};
 try {
  let sig='';
  if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255) sig='jpeg';
  else if(b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) sig='png';
  else if(b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP') sig='webp';
  else if(['GIF87a','GIF89a'].includes(b.toString('ascii',0,6))) sig='gif';
  if(!sig){ r.category='no_admitido'; process.stdout.write(JSON.stringify(r)); return; }
  let animated=false;
  if(sig==='png') for(let p=8;p+12<=b.length;){
    const n=b.readUInt32BE(p); if(b.toString('ascii',p+4,p+8)==='acTL') animated=true;
    if(n>b.length-p-12) break; p+=n+12;
  }
  if(sig==='webp') for(let p=12;p+8<=b.length;){
    const n=b.readUInt32LE(p+4),kind=b.toString('ascii',p,p+4);
    if(kind==='ANIM'||kind==='ANMF'||(kind==='VP8X'&&(b[p+8]&2))) animated=true;
    if(n>b.length-p-8) break; p+=8+n+(n%2);
  }
  if(animated){r.category='animacion';process.stdout.write(JSON.stringify(r));return;}
  const m=await sharp(b,{limitInputPixels:false,animated:true,failOn:'warning'}).metadata();
  if(m.format!==sig) throw Error();
  r.width=m.width||0;r.height=m.pageHeight||m.height||0;
  r.metadata=!!(m.exif||m.icc||m.iptc||m.xmp||m.orientation);
  r.overPixels=r.width*r.height>24000000;
  r.overDimension=r.width>8192||r.height>8192;
  if((m.pages||1)>1){r.category='animacion';process.stdout.write(JSON.stringify(r));return;}
  if(r.overPixels||r.overDimension){r.category=sig;process.stdout.write(JSON.stringify(r));return;}
  const target=sig==='gif'?'png':sig;
  const {data,info}=await sharp(b,{limitInputPixels:24000000,failOn:'warning',sequentialRead:true})
    .rotate().toFormat(target).toBuffer({resolveWithObject:true});
  const out=await sharp(data).metadata();
  r.category=sig;r.width=info.width;r.height=info.height;r.outputFormat=target;
  r.outputBytes=data.length;r.overOutput=data.length>10485760;
  r.outputMetadata=!!(out.exif||out.icc||out.iptc||out.xmp||out.orientation)||data.includes(Buffer.from('B10_METADATA_MARKER'));
  if(out.hasAlpha){const stats=await sharp(data).stats();r.transparent=stats.channels[stats.channels.length-1].min<255;}
 } catch { r.category='corrupto'; }
 process.stdout.write(JSON.stringify(r));
});`;
let active = false;
const waiting: Array<() => void> = [];
export async function inspectImage(input: Buffer, timeoutMs = 5000): Promise<Inspection> {
  if (input.length>26214400 || waiting.length>=8) return empty(input.length,'limite_recursos');
  if (active) await new Promise<void>(resolve => waiting.push(resolve));
  active=true;
  try {
    return await new Promise<Inspection>(resolve => {
      const child=spawn(process.execPath,['--max-old-space-size=128','-e',childCode], {
        stdio:['pipe','pipe','pipe'], env:decoderEnvironment(),
      });
      let text='',failed=false;
      const timer=setTimeout(()=>{failed=true;child.kill('SIGKILL');},timeoutMs);
      child.stdout.on('data',(b:Buffer)=>{text+=b.toString();if(text.length>4096){failed=true;child.kill('SIGKILL');}});
      child.stderr.resume();
      child.stdin.on('error',()=>{failed=true;});
      child.on('error',()=>{failed=true;});
      child.on('close',code=>{
        clearTimeout(timer);
        if(failed||code!==0){resolve(empty(input.length,'limite_recursos'));return;}
        try { resolve(JSON.parse(text) as Inspection); } catch { resolve(empty(input.length,'corrupto')); }
      });
      child.stdin.end(input);
    });
  } finally {
    const next=waiting.shift(); if(next) next(); else active=false;
  }
}
```

Crear `backend/Dockerfile.image-check`; se construye tanto para verificar instalación musl como para ejecutar la prueba con un límite del contenedor que también acota memoria nativa:

```dockerfile
FROM node:24.24.0-alpine3.25
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig*.json jest*.js ./
COPY src ./src
USER node
ENV NODE_ENV=test
ENV JWT_SECRET=test-jwt-secret-key-for-ci-pipeline-only-32chars
CMD ["npx","jest","--runInBand","--runTestsByPath","src/__tests__/attachmentImage.test.ts"]
```

Añadir este job completo al mapping `jobs` de CI, sin tocar los otros jobs salvo postgres de 10.0:

```yaml
  adjuntos-arm64:
    name: Adjuntos Node 24 Alpine aarch64
    runs-on: ubuntu-24.04-arm
    steps:
      - uses: actions/checkout@v7
      - name: Arquitectura nativa
        run: test "$(uname -m)" = aarch64
      - name: Misma base que producción
        shell: bash
        run: |
          mapfile -t production < <(awk 'toupper($1)=="FROM" {print $2}' backend/Dockerfile)
          mapfile -t check < <(awk 'toupper($1)=="FROM" {print $2}' backend/Dockerfile.image-check)
          test "${#production[@]}" -eq 3
          test "${#check[@]}" -eq 1
          for base in "${production[@]}"; do test "$base" = "${check[0]}" || exit 1; done
          test "${check[0]}" = node:24.24.0-alpine3.25
      - name: Instalar sharp del lock en Alpine
        run: docker build --platform linux/arm64 -f backend/Dockerfile.image-check -t olympus-adjuntos-arm64 backend
      - name: Recodificar fixtures sintéticos sin red
        run: docker run --rm --network none --memory 1536m --cpus 2 --pids-limit 96 olympus-adjuntos-arm64
```

Esperado: comparación de las cuatro bases código 0, sin salida; cambiar cualquiera de las etiquetas provoca código 1 antes del build. Instalación código 0, `PASS src/__tests__/attachmentImage.test.ts`, `Tests: 10 passed, 10 total`, salida 0. No usar emulación de esta máquina como sustituto. La disponibilidad del runner la cubre `b10_aarch64_github_arm_2026_12_17`. Si sharp no pasa instalación, orientación, alfa, eliminación de metadatos o límites en musl ARM, bloquear integración y evaluar ImageMagick 7 en un proceso aislado con policy que permita solo JPEG/PNG/WebP/GIF; exigir los mismos diez tests, límites y job antes de sustituirlo. No afirmar que esa alternativa está validada ni rebajar el contrato. La prueba local forma parte de test:ci sin opt-out.

- [ ] **Step 4: Verde.** `(cd backend && npx jest --runInBand --runTestsByPath src/__tests__/attachmentImage.test.ts)`; esperado 10/10. El coordinador registra además URL, hash y resultado del job ARM, no solo el log del build. Los números de memoria y tiempo son techos técnicos del inspector, no medidas de producción.

- [ ] **Step 5: Formato y tipos.** `(cd backend && npx prettier --write src/attachments/imageInspection.ts src/__tests__/attachmentImage.test.ts src/__tests__/helpers/syntheticImages.ts package.json)` y `./backend/node_modules/.bin/prettier --config .prettierrc --write .github/workflows/ci.yml` y `(cd backend && npm run typecheck)`; esperado código 0, secuencialmente. Conservar el lock generado por npm.

- [ ] **Step 6: Commit.** `git add backend/src/attachments/imageInspection.ts backend/src/__tests__/attachmentImage.test.ts backend/src/__tests__/helpers/syntheticImages.ts backend/Dockerfile.image-check backend/package.json backend/package-lock.json .github/workflows/ci.yml` y `git -c user.name=Codex -c user.email=codex@localhost commit -m "test(adjuntos): verifica sharp acotado en Alpine y ARM"`; esperado commit con suite local verde y ARM pendiente de ejecución del coordinador, requisito antes de integrar.

### Task 10.3: Inventario seguro de disco y referencias históricas

**Files:** crear `backend/src/attachments/inventory.ts`, `backend/src/__tests__/attachmentInventory.test.ts`; modificar `backend/src/scripts/preflightB.ts` y sustituir el clasificador exportado de `backend/src/scripts/preflightMetrics.ts` por el adaptador indicado.

**Interfaces:** Consumes: `UPLOADS_DIR`, cursor PostgreSQL, lista cerrada de orígenes y `inspectImage`. Produces: inventario privado en memoria con identidad física, huella, referencias y categorías; no escribe volumen ni publica rutas. Delta: test:ci +1 archivo/+11 casos. Cada test tiene un directorio temporal propio, incluido su fichero exterior.

- [ ] **Step 1: Pruebas.** Crear:

```ts
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { scanInventory, resolveLegacy, readRegular, LegacyRef } from '../attachments/inventory';
import { synthetic } from './helpers/syntheticImages';
let parent: string, root: string;
const ref = (raw: string, owner='cuenta-a', source: LegacyRef['source']='notas', position=0): LegacyRef =>
  ({ source,target:'nota-a',owner,position,raw });
beforeEach(async()=>{ parent=await fs.mkdtemp(path.join(os.tmpdir(),'b10-'));root=path.join(parent,'volume');await fs.mkdir(root);await fs.mkdir(path.join(root,'note-images')); });
afterEach(async()=>{ await fs.rm(parent,{recursive:true,force:true}); });
it.each(['../outside.png','/etc/passwd','/uploads/note-images/../outside.png','/uploads/note-images/%2e%2e/a.png'])(
  'rechaza %s sin salir del volumen', async raw=>{
    await fs.writeFile(path.join(parent,'outside.png'),'señuelo');
    const r=resolveLegacy(raw,[], 'notas');
    expect(r.relative).toBeUndefined();
    await expect(readRegular(root,raw)).rejects.toThrow();
  });
it('rechaza symlinks de archivo y de directorio',async()=>{
  await fs.writeFile(path.join(parent,'outside.png'),await synthetic('png'));
  await fs.symlink(path.join(parent,'outside.png'),path.join(root,'note-images','a.png'));
  await fs.symlink(parent,path.join(root,'alias'));
  const i=await scanInventory(root,[ref('/uploads/note-images/a.png')],[]);
  expect(i.objects.filter(o=>o.category==='symlink')).toHaveLength(2);
  expect(i.refs[0].resolution).toBe('symlink_escape');
  await expect(readRegular(root,'alias/outside.png')).rejects.toThrow();
});
it('mapea alias y origen exacto sin DNS y conserva posición',async()=>{
  await fs.writeFile(path.join(root,'note-images','a.png'),await synthetic('png'));
  const i=await scanInventory(root,[ref('/note-images/a.png'),ref('https://local.invalid/uploads/note-images/a.png','cuenta-a','notas',1)],['https://local.invalid']);
  expect(i.objects).toHaveLength(1);
  expect(i.refs.map(r=>r.position)).toEqual([0,1]);
  expect(i.refs.every(r=>r.resolution==='present')).toBe(true);
  expect(resolveLegacy('https://local.invalid.evil/uploads/note-images/a.png',['https://local.invalid'],'notas').category).toBe('absoluta_no_admitida');
});
it('un hardlink cuenta una vez y una copia igual conserva dos consumos físicos',async()=>{
  const a=path.join(root,'note-images','a.png');await fs.writeFile(a,await synthetic('png'));
  await fs.link(a,path.join(root,'note-images','b.png'));
  await fs.copyFile(a,path.join(root,'note-images','c.png'));
  const i=await scanInventory(root,[],[]);
  expect(i.objects).toHaveLength(2);
  expect(i.objects.map(o=>o.paths.length).sort()).toEqual([1,2]);
  expect(new Set(i.objects.map(o=>o.fingerprint)).size).toBe(1);
});
it('huérfano y ausente quedan identificados sin inventar propietario',async()=>{
  await fs.writeFile(path.join(root,'note-images','a.png'),await synthetic('png'));
  const i=await scanInventory(root,[ref('/note-images/ausente.png')],[]);
  expect(i.objects.some(o=>o.category==='missing')).toBe(true);
  expect(i.objects.find(o=>o.category==='regular')?.references).toEqual([]);
});
it('mismo archivo entre cuentas o ámbitos no concede lectura',async()=>{
  await fs.writeFile(path.join(root,'note-images','a.png'),await synthetic('png'));
  const i=await scanInventory(root,[ref('/note-images/a.png'),{...ref('/note-images/a.png','cuenta-b'),target:'nota-b'},ref('/note-images/a.png','grupo-a','grupos',2)],[]);
  expect(i.objects[0].ambiguous).toBe(true);
});
it('detecta modificación por huella entre inventarios',async()=>{
  const p=path.join(root,'note-images','a.png');await fs.writeFile(p,await synthetic('png'));
  const a=await scanInventory(root,[],[]);
  await fs.writeFile(p,await synthetic('jpeg'));
  const b=await scanInventory(root,[],[]);
  expect(a.objects[0].fingerprint).not.toBe(b.objects[0].fingerprint);
});
it('perfil aislado exige nombre del writer y null no se normaliza a una ruta',()=>{
  expect(resolveLegacy('profile-123-456.png',[],'perfiles').relative).toBe('profile-images/profile-123-456.png');
  expect(resolveLegacy(null,[],'perfiles').relative).toBeUndefined();
  expect(resolveLegacy('a.png',[],'perfiles').relative).toBeUndefined();
});
```

- [ ] **Step 2: Rojo.** `(cd backend && npx jest --runInBand --runTestsByPath src/__tests__/attachmentInventory.test.ts)`; esperado módulo ausente. Los tests del clasificador previo siguen siendo guardas; conservar sus seis categorías y casos.

- [ ] **Step 3: Implementación.** Crear `inventory.ts`. `/proc/self/fd` se usa solo para anclar descriptores propios en Linux: cada componente se abre con `O_NOFOLLOW`; no es una ruta suministrada por usuario ni una resolución del symlink del volumen. Abrir simplemente el path tras `realpath` dejaría una carrera entre la comprobación y el open.

```ts
import fs from 'fs/promises';
import { constants } from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { ClientBase } from 'pg';
import { inspectImage, Inspection } from './imageInspection';
export type Source='notas'|'grupos'|'perfiles';
export interface LegacyRef { source:Source;target:string;owner:string|null;position:number;raw:string|null; }
export const categories=['relativa_admitida','absoluta_admitida','absoluta_no_admitida','esquema_no_http','path_inseguro','formato_no_reconocido'] as const;
export type ReferenceCategory=typeof categories[number];
export function resolveLegacy(raw:string|null,origins:string[],source:Source):{category:ReferenceCategory;relative?:string} {
  if(raw===null||raw==='') return {category:'formato_no_reconocido'};
  // eslint-disable-next-line no-control-regex -- Rechaza controles antes de que URL los normalice.
  if(/[\\%\s\x00-\x1f]/.test(raw)||raw.includes('..')||raw.startsWith('//')) return {category:'path_inseguro'};
  if(source==='perfiles'&&/^profile-[0-9]+-[0-9]+\.(jpg|png|gif|webp)$/.test(raw))
    return {category:'relativa_admitida',relative:'profile-images/'+raw};
  const relative=raw.startsWith('/');let url:URL;
  try {url=new URL(raw,relative?'https://relative.invalid':undefined);}catch{return {category:'formato_no_reconocido'};}
  if(!['http:','https:'].includes(url.protocol)) return {category:'esquema_no_http'};
  if(url.username||url.password||url.search||url.hash) return {category:'path_inseguro'};
  if(!relative&&!origins.includes(url.origin)) return {category:'absoluta_no_admitida'};
  const m=/^\/(?:uploads\/)?(note-images|group-note-images|profile-images)\/([A-Za-z0-9_-][A-Za-z0-9_.-]*\.(?:jpg|png|gif|webp))$/.exec(url.pathname);
  if(!m||(!url.pathname.startsWith('/uploads/')&&m[1]!=='note-images')) return {category:'formato_no_reconocido'};
  return {category:relative?'relativa_admitida':'absoluta_admitida',relative:m[1]+'/'+m[2]};
}
function parts(relative:string):string[] {
  if(path.isAbsolute(relative)||relative.includes('\\')||relative.includes('\0')) throw new Error('path_inseguro');
  const p=relative.split('/');if(p.some(x=>!x||x==='.'||x==='..')) throw new Error('path_inseguro');return p;
}
async function directory(root:string) {
  if(!path.isAbsolute(root)) throw new Error('raiz_invalida');
  let handle=await fs.open('/',constants.O_RDONLY|constants.O_DIRECTORY);
  try {
    for(const part of parts(root.slice(1))) {
      const next=await fs.open('/proc/self/fd/'+handle.fd+'/'+part,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
      await handle.close();handle=next;
    }
    return handle;
  }catch(error){await handle.close();throw error;}
}
async function openRelative(root:string,relative:string) {
  const p=parts(relative);let dir=await directory(root);
  try {
    for(const part of p.slice(0,-1)) {
      const next=await fs.open('/proc/self/fd/'+dir.fd+'/'+part,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);
      await dir.close();dir=next;
    }
    return await fs.open('/proc/self/fd/'+dir.fd+'/'+p[p.length-1],constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  }finally{await dir.close();}
}
export async function readRegular(root:string,relative:string):Promise<{buffer:Buffer;fingerprint:string;bytes:number;physicalId:string;changed:boolean}> {
  const h=await openRelative(root,relative);
  try {
    const before=await h.stat({bigint:true});if(!before.isFile())throw new Error('no_regular');
    if(before.size>26214400n)throw new Error('limite_recursos');
    const bounded=Buffer.alloc(26214401);let used=0;
    while(used<bounded.length){const read=await h.read(bounded,used,bounded.length-used,used);if(!read.bytesRead)break;used+=read.bytesRead;}
    if(used>26214400)throw new Error('limite_recursos');
    const buffer=Buffer.from(bounded.subarray(0,used));const after=await h.stat({bigint:true});
    return {buffer,fingerprint:createHash('sha256').update(buffer).digest('hex'),bytes:buffer.length,
      physicalId:before.dev+':'+before.ino,changed:before.size!==after.size||before.mtimeNs!==after.mtimeNs||before.ctimeNs!==after.ctimeNs};
  }finally{await h.close();}
}
export interface ResolvedRef extends LegacyRef {
  category:ReferenceCategory;relative?:string;physicalId:string;resolution:'present'|'missing'|'unreadable'|'symlink_escape'|'unsafe';
}
export interface DiskObject {
  physicalId:string;paths:string[];bytes:number;fingerprint:string|null;
  category:'regular'|'symlink'|'nonregular'|'unreadable'|'missing'|'unsafe';
  inspection:Inspection|null;references:ResolvedRef[];ambiguous:boolean;changed:boolean;
}
export interface Inventory {objects:DiskObject[];refs:ResolvedRef[];totalBytes:number;freeBytes:number;}
export async function scanInventory(root:string,refs:LegacyRef[],origins:string[],stopped:()=>boolean=()=>false):Promise<Inventory> {
  const objects=new Map<string,DiskObject>();const byPath=new Map<string,DiskObject>();
  const rootHandle=await directory(root);let entries=0;
  const add=(id:string,relative:string,bytes:number,category:DiskObject['category'])=>{
    let o=objects.get(id);
    if(!o){o={physicalId:id,paths:[],bytes,fingerprint:null,category,inspection:null,references:[],ambiguous:false,changed:false};objects.set(id,o);}
    o.paths.push(relative);byPath.set(relative,o);return o;
  };
  const walk=async(fd:number,prefix:string):Promise<void>=>{
    const names=await fs.readdir('/proc/self/fd/'+fd);
    for(const name of names.sort()){
      if(stopped()||++entries>100000)throw new Error('limite_recursos');
      const relative=prefix+name,anchored='/proc/self/fd/'+fd+'/'+name;
      let stat;try{stat=await fs.lstat(anchored,{bigint:true});}catch{add('unreadable:'+relative,relative,0,'unreadable');continue;}
      if(stat.isSymbolicLink()){add('symlink:'+relative,relative,Number(stat.size),'symlink');continue;}
      if(stat.isDirectory()){
        let child;try{child=await fs.open(anchored,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);await walk(child.fd,relative+'/');}
        finally{await child?.close();}continue;
      }
      if(!stat.isFile()){add('nonregular:'+relative,relative,0,'nonregular');continue;}
      const id=stat.dev+':'+stat.ino,known=objects.has(id);
      const o=add(id,relative,Number(stat.size),'regular');if(known)continue;
      if(o.bytes>26214400){o.inspection={category:'limite_recursos',inputBytes:o.bytes,outputBytes:0,width:0,height:0,metadata:false,outputMetadata:false,outputFormat:'',transparent:false,overInput:true,overPixels:false,overDimension:false,overOutput:false};continue;}
      try{
        const read=await readRegular(root,relative);o.fingerprint=read.fingerprint;o.changed=read.changed||read.physicalId!==id||read.bytes!==o.bytes;
        o.inspection=await inspectImage(read.buffer);
      }catch{o.category='unreadable';}
    }
  };
  let stat;
  try{await walk(rootHandle.fd,'');stat=await fs.statfs('/proc/self/fd/'+rootHandle.fd,{bigint:true});}
  finally{await rootHandle.close();}
  const resolved:ResolvedRef[]=refs.map(r=>{
    const parsed=resolveLegacy(r.raw,origins,r.source);
    let object=parsed.relative?byPath.get(parsed.relative):undefined;
    if(!object&&parsed.relative){object=[...objects.values()].find(o=>o.category==='symlink'&&o.paths.some(p=>parsed.relative!.startsWith(p+'/')));}
    if(!object){
      const id=(parsed.relative?'missing:':'unsafe:')+(parsed.relative||r.source+':'+r.target+':'+r.position);
      object=objects.get(id)||add(id,parsed.relative||'',0,parsed.relative?'missing':'unsafe');
    }
    const expected=r.source==='notas'?'note-images/':r.source==='grupos'?'group-note-images/':'profile-images/';
    const wrongRoot=Boolean(parsed.relative&&!parsed.relative.startsWith(expected));
    const resolution:ResolvedRef['resolution']=wrongRoot?'unsafe':object.category==='regular'?'present':object.category==='symlink'?'symlink_escape':object.category==='missing'?'missing':object.category==='unreadable'?'unreadable':'unsafe';
    const result={...r,...parsed,physicalId:object.physicalId,resolution};object.references.push(result);return result;
  });
  for(const o of objects.values()){
    const scopes=new Set(o.references.map(r=>(r.source==='grupos'?'g:':'u:')+r.owner));
    o.ambiguous=scopes.size>1||o.references.some(r=>!r.owner||r.resolution!=='present');
  }
  return {objects:[...objects.values()],refs:resolved,totalBytes:Number(stat.blocks*stat.bsize),freeBytes:Number(stat.bavail*stat.bsize)};
}
export async function readLegacyRefs(client:ClientBase):Promise<LegacyRef[]> {
  await client.query(`DECLARE b10_refs NO SCROLL CURSOR FOR
    SELECT 'notas' AS source,n.id::text AS target,n.user_id::text AS owner,(x.ord-1)::int AS position,x.raw
    FROM notes n CROSS JOIN LATERAL unnest(n.images) WITH ORDINALITY AS x(raw,ord)
    UNION ALL SELECT 'grupos',n.id::text,n.group_id::text,(x.ord-1)::int,x.raw
    FROM group_notes n CROSS JOIN LATERAL unnest(n.images) WITH ORDINALITY AS x(raw,ord)
    UNION ALL SELECT 'perfiles',id::text,id::text,0,profile_image FROM users WHERE profile_image IS NOT NULL`);
  const refs:LegacyRef[]=[];
  try{for(;;){const {rows}=await client.query('FETCH FORWARD 500 FROM b10_refs');if(!rows.length)break;
    refs.push(...rows);if(refs.length>100000||rows.some(r=>r.raw!==null&&r.raw.length>500))throw new Error('limite_recursos');}}
  finally{await client.query('CLOSE b10_refs');}
  return refs;
}
```

En `preflightMetrics.ts` importar `resolveLegacy` y sustituir únicamente `classifyReference` por:

```ts
export function classifyReference(value:string,origins:string[],source:'notas'|'grupos'|'perfiles'='notas'):(typeof referenceCategories)[number] {
  return resolveLegacy(value,origins,source).category;
}
```

En el bucle de referencias de `preflightB.ts`, sustituir `classifyReference(row.ref, origins)` por `classifyReference(row.ref, origins, source as 'notas'|'grupos'|'perfiles')`. El preflight usa así el source real para perfiles. El código de disco no usa `fetch`, DNS, Axios, `http`, `https`, `realpath` seguido de open, ni callbacks de descarga. Un symlink de raíz también falla al abrir cada componente. Las entradas no regulares nunca se abren como archivos, y `O_NONBLOCK` evita quedar bloqueado por un FIFO cambiado durante el inventario. Los límites de filas y entradas hacen incompleto el informe, nunca un censo parcial presentado como correcto.

- [ ] **Step 4: Verde.** `(cd backend && npx jest --runInBand --runTestsByPath src/__tests__/attachmentInventory.test.ts)`; esperado 11/11. El gate conserva las pruebas anteriores del clasificador y del preflight; no repetir la suite de imagen sin cambios.

- [ ] **Step 5: Formato y tipos.** `(cd backend && npx prettier --write src/attachments/inventory.ts src/__tests__/attachmentInventory.test.ts src/scripts/preflightMetrics.ts src/scripts/preflightB.ts)` y `(cd backend && npm run typecheck)`; código 0, un comando cada vez.

- [ ] **Step 6: Commit.** `git add backend/src/attachments/inventory.ts backend/src/__tests__/attachmentInventory.test.ts backend/src/scripts/preflightMetrics.ts backend/src/scripts/preflightB.ts` y `git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(adjuntos): inventaría referencias y disco sin seguir enlaces"`; esperado commit con 11 casos nuevos verdes.

### Task 10.4: Relleno transaccional reanudable, asociaciones y presupuesto

**Files:** crear `backend/src/attachments/decisions.ts`, `backend/src/__tests__/attachmentDecisions.test.ts`, `backend/src/attachments/budget.ts`, `backend/src/attachments/backfill.ts`, `backend/src/scripts/backfillAttachments.ts`, `backend/src/__tests__/helpers/backfillChild.ts`, `backend/src/__tests__/pg/attachmentBackfill.test.ts`.

**Interfaces:** Consumes: 007, inventario seguro, `Pool`, reloj y hook posterior a COMMIT. Produces: programa independiente, fases persistidas `discovered`, `inspected`, `registered`, `associated` o `quarantined`, asociaciones pendientes no publicables y consumo deduplicado. Delta: test:ci +1 archivo/+4 casos y test:pg +1 archivo/+16 casos. Sin cron ni import desde app/index; las escrituras HTTP continúan fuera del nuevo registro hasta B11/B12.

**Decisiones de cuarentena:** el relleno admite `--decisiones <file>`; el preflight admite la misma opción de solo lectura. El JSON vive fuera del repositorio y contiene exclusivamente `{ "version": 1, "decisiones": [{ "tipo": "referencia", "id": "notas:00000000-0000-4000-8000-000000000001:0", "accion": "cuarentena" }] }` (ejemplo sintético). Esa forma descriptiva se concreta en el esquema cerrado de abajo: un id de referencia es `origen:uuid:posición`, y un id de objeto es la huella SHA-256 del inventario privado calculada por `objectDecisionId`. No son rutas ni se imprimen en informes. Los ids se consultan localmente por el operador, no se adjuntan a revisión. Una decisión de objeto abarca todas sus referencias; una decisión de referencia no aprueba las demás. Si solo se decide parte de un objeto compartido, todo el objeto permanece privado y el preflight sigue bloqueado por la parte sin decidir. El preflight distingue la proyección `cuarentena_decidida_*` de `adjuntos_decisiones_aplicadas`, que cuenta únicamente el ledger confirmado. Las decisiones aplicadas quedan en PostgreSQL con razón `decision_operador`, reloj inyectado y unicidad; repetirlas no duplica transiciones. Se conservan todos los bytes y contadores físicos, incluso los aprobados para cuarentena. Una decisión desconocida, duplicada, con campos adicionales o acción distinta falla cerrada antes de mutar el registro.

(decidido por Nix el 2026-12-17)

- [ ] **Step 1: Pruebas.** Crear el helper de proceso, usado únicamente por las pruebas:

```ts
import { Pool } from 'pg';
import { buildClientConfig } from '../../config/dbConfig';
import { runBackfill } from '../../attachments/backfill';
import { readBudget } from '../../attachments/budget';
import { decisionsArgument, readDecisions } from '../../attachments/decisions';
const pool=new Pool(buildClientConfig());
void (async()=>runBackfill(pool,process.env.UPLOADS_DIR!,[],readBudget(process.env),()=>new Date(1000),async phase=>{
  if(phase===process.env.B10_STOP){process.send?.({phase});process.kill(process.pid,'SIGSTOP');}
},await readDecisions(decisionsArgument(process.argv.slice(2)))))().then(()=>pool.end()).catch(async()=>{await pool.end();process.exitCode=2;});
```

Crear además `attachmentDecisions.test.ts` (cuatro casos, directorio propio por caso):

```ts
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { parseDecisions, readDecisions, selectDecisions, decisionsArgument } from '../attachments/decisions';
let root:string;
beforeEach(async()=>{root=await fs.mkdtemp(path.join(os.tmpdir(),'b10-decisions-'));});
afterEach(async()=>{await fs.rm(root,{recursive:true,force:true});});
const id='notas:00000000-0000-4000-8000-000000000001:0';
it('admite solo el contrato cerrado de referencia u objeto y la opción exacta',()=>{
  const decisiones=[{tipo:'referencia',id,accion:'cuarentena'},{tipo:'objeto',id:'a'.repeat(64),accion:'cuarentena'}];
  expect(parseDecisions({version:1,decisiones})).toEqual(decisiones);
  expect(decisionsArgument([])).toBeUndefined();
  expect(decisionsArgument(['--decisiones','/operacion/decisiones.json'])).toBe('/operacion/decisiones.json');
  expect(()=>decisionsArgument(['--decisiones'])).toThrow('decisiones_invalidas');
});
it('rechaza duplicados, acciones, nombres de disco y claves no previstas',()=>{
  const d={tipo:'referencia',id,accion:'cuarentena'};
  for(const value of [
    {version:1,decisiones:[d,d]}, {version:1,decisiones:[{...d,accion:'publicar'}]},
    {version:1,decisiones:[{...d,path:'/uploads/SEÑUELO.png'}]},
    {version:1,decisiones:[{tipo:'objeto',id:'a.png',accion:'cuarentena'}]},
  ])expect(()=>parseDecisions(value)).toThrow('decisiones_invalidas');
});
it('lee JSON externo regular y rechaza fichero interior, enlace o JSON inválido',async()=>{
  const repo=path.join(root,'repo');await fs.mkdir(repo);
  const file=path.join(root,'decisiones.json');await fs.writeFile(file,JSON.stringify({version:1,decisiones:[]}));
  expect(await readDecisions(file,repo)).toEqual([]);
  const inside=path.join(repo,'decisiones.json');await fs.copyFile(file,inside);
  await expect(readDecisions(inside,repo)).rejects.toThrow('decisiones_invalidas');
  const link=path.join(root,'enlace');await fs.symlink(file,link);
  await expect(readDecisions(link,repo)).rejects.toThrow('decisiones_invalidas');
  await fs.writeFile(file,'SEÑUELO');await expect(readDecisions(file,repo)).rejects.toThrow('decisiones_invalidas');
});
it('una decisión de un id no inventariado falla cerrada',()=>{
  expect(()=>selectDecisions({objects:[],refs:[],totalBytes:0,freeBytes:0},
    parseDecisions({version:1,decisiones:[{tipo:'referencia',id,accion:'cuarentena'}]}))).toThrow('decisiones_invalidas');
});
```

Crear `attachmentBackfill.test.ts`:

```ts
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { fork } from 'child_process';
import { once } from 'events';
import { createTestDb, TestDb } from '../helpers/testDb';
import { runBackfill, linkAttachment } from '../../attachments/backfill';
import { synthetic } from '../helpers/syntheticImages';
import { Decision, objectDecisionId } from '../../attachments/decisions';
let db:TestDb,root:string,user:string,note:string;
const policy={maxBytes:1000000000,reserveBytes:0,backupSameDevice:false,backupDbBytes:0};
const clock=()=>new Date(1000);
const run=()=>runBackfill(db.pool,root,[],policy,clock);
beforeEach(async()=>{
  db=await createTestDb();root=await fs.mkdtemp(path.join(os.tmpdir(),'b10-pg-'));
  await fs.mkdir(path.join(root,'note-images'));
  await fs.writeFile(path.join(root,'note-images','a.png'),await synthetic('png'));
  user=(await db.pool.query("INSERT INTO users(username,email,password) VALUES('Ana','ana@example.test','hash') RETURNING id")).rows[0].id;
  note=(await db.pool.query("INSERT INTO notes(user_id,title,images) VALUES($1,'sintética',ARRAY['/note-images/a.png']) RETURNING id",[user])).rows[0].id;
});
afterEach(async()=>{await db.drop();await fs.rm(root,{recursive:true,force:true});await fs.rm(root+'.decisiones.json',{force:true});});
it.each(['discovered','inspected','registered','associated','quarantined'])(
  'mata el programa después de %s y lo reanuda',async phase=>{
    const args:string[]=[];
    if(phase==='quarantined'){
      await fs.writeFile(path.join(root,'note-images','a.png'),'corrupto');
      await fs.writeFile(root+'.decisiones.json',JSON.stringify({version:1,decisiones:[{tipo:'referencia',id:'notas:'+note+':0',accion:'cuarentena'}]}));
      args.push('--decisiones',root+'.decisiones.json');
    }
    const child=fork(path.resolve('src/__tests__/helpers/backfillChild.ts'),args,{
      execArgv:['-r','ts-node/register'],silent:true,env:{...process.env,
        DB_NAME:db.name,UPLOADS_DIR:root,B10_STOP:phase,
        ATTACHMENTS_BUDGET_BYTES:'1000000000',ATTACHMENTS_FREE_RESERVE_BYTES:'0',ATTACHMENTS_BACKUP_SAME_DEVICE:'false'},
    });
    child.stdout?.resume();child.stderr?.resume();
    const exited=once(child,'exit');
    const timer=setTimeout(()=>child.kill('SIGKILL'),15000);
    try{
      const message=await Promise.race([once(child,'message'),exited.then(()=>{throw new Error('proceso_terminado');})]);
      expect(message[0]).toEqual({phase});child.kill('SIGKILL');await exited;
      expect((await db.pool.query('SELECT phase FROM attachment_inventory')).rows[0].phase).toBe(phase);
      await run();await run();
      if(phase==='quarantined')expect((await db.pool.query('SELECT reason FROM attachment_quarantine_decisions')).rows).toEqual([{reason:'decision_operador'}]);
      const a=(await db.pool.query('SELECT * FROM attachments')).rows;
      expect(a).toHaveLength(1);expect(a[0].canonical_ready).toBe(false);
      expect(a[0].state).toBe(phase==='quarantined'?'quarantine':'pending');
      expect((await db.pool.query('SELECT count(*)::int n FROM note_attachments')).rows[0].n).toBe(phase==='quarantined'?0:1);
    }finally{clearTimeout(timer);child.kill('SIGKILL');}
  });
it('dos programas serializan y cuentan el objeto una sola vez',async()=>{
  await Promise.all([run(),run()]);
  expect((await db.pool.query('SELECT * FROM attachments')).rowCount).toBe(1);
  expect((await db.pool.query('SELECT bytes FROM attachment_scope_usage')).rows[0].bytes)
    .toBe((await db.pool.query('SELECT bytes FROM attachments')).rows[0].bytes);
});
it('deduplica referencias y conserva el orden entre objetos y notas',async()=>{
  await fs.writeFile(path.join(root,'note-images','b.png'),await synthetic('png'));
  await db.pool.query("UPDATE notes SET images=ARRAY['/note-images/b.png','/note-images/a.png','/note-images/b.png'] WHERE id=$1",[note]);
  await db.pool.query("INSERT INTO notes(user_id,title,images) VALUES($1,'otra',ARRAY['/note-images/a.png'])",[user]);
  await run();
  expect((await db.pool.query('SELECT * FROM attachments')).rowCount).toBe(2);
  expect((await db.pool.query('SELECT * FROM note_attachments')).rowCount).toBe(3);
  const rows=(await db.pool.query('SELECT i.paths,l.position FROM note_attachments l JOIN attachments a ON a.id=l.attachment_id JOIN attachment_inventory i ON i.id=a.inventory_id WHERE note_id=$1 ORDER BY l.position',[note])).rows;
  expect(rows.map(r=>r.paths[0])).toEqual(['note-images/b.png','note-images/a.png']);
  const a=(await db.pool.query('SELECT id FROM attachments LIMIT 1')).rows[0].id;
  const group=(await db.pool.query("INSERT INTO user_groups(name,owner_id) VALUES('grupo',$1) RETURNING id",[user])).rows[0].id;
  const groupNote=(await db.pool.query("INSERT INTO group_notes(group_id,user_id,title) VALUES($1,$2,'grupo') RETURNING id",[group,user])).rows[0].id;
  await expect(linkAttachment(db.pool,'grupos',groupNote,a,0)).rejects.toMatchObject({code:'23514'});
  await linkAttachment(db.pool,'perfiles',user,a,0);
  expect((await db.pool.query('SELECT * FROM profile_attachments')).rowCount).toBe(1);
  const groupScope=(await db.pool.query("INSERT INTO attachment_scopes(kind,group_id) VALUES('group',$1) RETURNING id",[group])).rows[0].id;
  const groupAttachment=(await db.pool.query("INSERT INTO attachments(scope_id,uploader_id,bytes,state,created_at,updated_at) VALUES($1,$2,123,'pending',$3,$3) RETURNING id",[groupScope,user,clock()])).rows[0].id;
  const personalBefore=(await db.pool.query("SELECT bytes FROM attachment_scope_usage WHERE kind='personal'")).rows[0].bytes;
  await linkAttachment(db.pool,'grupos',groupNote,groupAttachment,0);
  expect((await db.pool.query("SELECT bytes FROM attachment_scope_usage WHERE kind='group'")).rows[0].bytes).toBe('123');
  expect((await db.pool.query("SELECT bytes FROM attachment_scope_usage WHERE kind='personal'")).rows[0].bytes).toBe(personalBefore);
  await expect(linkAttachment(db.pool,'notas',note,a,10)).rejects.toMatchObject({code:'23514'});
});
it('cruce de cuenta y asociación ajena no se autorizan',async()=>{
  const other=(await db.pool.query("INSERT INTO users(username,email,password) VALUES('Otra','otra@example.test','x') RETURNING id")).rows[0].id;
  await db.pool.query("INSERT INTO notes(user_id,title,images) VALUES($1,'otra',ARRAY['/note-images/a.png'])",[other]);
  await run();
  expect((await db.pool.query('SELECT state FROM attachments')).rows).toEqual([{state:'quarantine'}]);
  expect((await db.pool.query('SELECT * FROM note_attachments')).rowCount).toBe(0);
  const scope=(await db.pool.query("INSERT INTO attachment_scopes(kind,user_id) VALUES('personal',$1) RETURNING id",[user])).rows[0].id;
  const a=(await db.pool.query("INSERT INTO attachments(scope_id,state,created_at,updated_at) VALUES($1,'pending',$2,$2) RETURNING id",[scope,clock()])).rows[0].id;
  const otherNote=(await db.pool.query('SELECT id FROM notes WHERE user_id=$1',[other])).rows[0].id;
  await expect(linkAttachment(db.pool,'notas',otherNote,a,0)).rejects.toMatchObject({code:'23514'});
  await linkAttachment(db.pool,'notas',note,a,0);
  await expect(db.pool.query('UPDATE notes SET user_id=$1 WHERE id=$2',[other,note])).rejects.toMatchObject({code:'23514'});
});
it('asociar frente a borrado pendiente nunca resucita un objeto',async()=>{
  await run();const id=(await db.pool.query('SELECT id FROM attachments')).rows[0].id;
  const other=(await db.pool.query("INSERT INTO notes(user_id,title) VALUES($1,'otra') RETURNING id",[user])).rows[0].id;
  const c=await db.pool.connect();await c.query('BEGIN');await c.query('SELECT * FROM attachment_budget FOR UPDATE');
  await c.query("UPDATE attachments SET state='deletion_pending' WHERE id=$1",[id]);
  const pending=linkAttachment(db.pool,'notas',other,id,0);
  await c.query('COMMIT');c.release();
  await expect(pending).rejects.toMatchObject({code:'23514'});
  expect((await db.pool.query('SELECT state FROM attachments')).rows[0].state).toBe('deletion_pending');
});
it('capacidad insuficiente bloquea sin filas y cuotas no multiplican papelera',async()=>{
  await expect(runBackfill(db.pool,root,[],{...policy,maxBytes:1},clock)).rejects.toThrow('capacidad');
  expect((await db.pool.query('SELECT * FROM attachment_inventory')).rowCount).toBe(0);
  await db.pool.query('UPDATE notes SET is_deleted=true,deleted_at=$1 WHERE id=$2',[clock(),note]);await run();
  expect(Number((await db.pool.query('SELECT bytes FROM attachment_scope_usage')).rows[0].bytes)).toBeGreaterThan(0);
  expect((await db.pool.query('SELECT updated_at FROM attachments')).rows[0].updated_at).toEqual(clock());
  await db.pool.query('UPDATE attachments SET bytes=262144001');
  expect(Number((await db.pool.query('SELECT bytes FROM attachment_scope_usage')).rows[0].bytes)).toBe(262144001);
  await db.pool.query("UPDATE attachments SET state='deletion_pending'");
  expect(Number((await db.pool.query('SELECT bytes FROM attachment_scope_usage')).rows[0].bytes)).toBe(262144001);
});
it('archivo cambiado o desaparecido invalida asociaciones sin liberar los originales',async()=>{
  await run();const before=(await db.pool.query('SELECT * FROM attachment_inventory')).rows;
  await fs.writeFile(path.join(root,'note-images','a.png'),'cambiado');
  await expect(run()).rejects.toThrow('inventario_cambiado');
  expect((await db.pool.query('SELECT * FROM attachment_inventory')).rows).toEqual(before);
  expect((await db.pool.query('SELECT state,canonical_ready FROM attachments')).rows[0]).toMatchObject({state:'pending',canonical_ready:false});
  expect((await db.pool.query('SELECT * FROM note_attachments')).rowCount).toBe(1);
  await fs.unlink(path.join(root,'note-images','a.png'));
  await expect(run()).rejects.toThrow('inventario_cambiado');
  expect(Number((await db.pool.query('SELECT original_bytes FROM attachment_physical_usage')).rows[0].original_bytes)).toBeGreaterThan(0);
});
it('un cambio de identidad física falla antes de modificar ninguna fila',async()=>{
  await run();const before=(await db.pool.query('SELECT * FROM attachment_inventory ORDER BY id')).rows;
  const alternate=path.join(root,'alternate');await fs.mkdir(alternate);await fs.mkdir(path.join(alternate,'note-images'));
  await fs.copyFile(path.join(root,'note-images','a.png'),path.join(alternate,'note-images','a.png'));
  await expect(runBackfill(db.pool,alternate,[],policy,clock)).rejects.toThrow('inventario_cambiado');
  expect((await db.pool.query('SELECT * FROM attachment_inventory ORDER BY id')).rows).toEqual(before);
  expect((await db.pool.query('SELECT state FROM attachments')).rows).toEqual([{state:'pending'}]);
});
it('omite borrado pendiente con razón contada y no atasca la siguiente ejecución',async()=>{
  await fs.writeFile(path.join(root,'note-images','a.png'),'corrupto');await run();
  await db.pool.query("UPDATE attachments SET state='deletion_pending'");
  expect(await run()).toMatchObject({omitidos_borrado_en_curso:1});
  expect(await run()).toMatchObject({omitidos_borrado_en_curso:1});
  expect((await db.pool.query('SELECT skip_reason FROM attachment_inventory')).rows).toEqual([{skip_reason:'borrado_en_curso'}]);
  expect((await db.pool.query('SELECT state FROM attachments')).rows).toEqual([{state:'deletion_pending'}]);
});
it.each(['referencia','objeto'] as const)('aplica cuarentena explícita por %s una sola vez',async tipo=>{
  await fs.writeFile(path.join(root,'note-images','a.png'),'corrupto');await run();
  const row=(await db.pool.query('SELECT * FROM attachment_inventory')).rows[0];
  const id=tipo==='referencia'?'notas:'+note+':0':objectDecisionId({physicalId:row.physical_id,paths:row.paths,bytes:Number(row.bytes),fingerprint:row.fingerprint,category:row.category});
  const decisions:Decision[]=[{tipo,id,accion:'cuarentena'}];
  const result=await runBackfill(db.pool,root,[],policy,clock,async()=>{},decisions);
  expect(result.transiciones_decision_operador).toBe(1);
  expect((await db.pool.query('SELECT reason FROM attachment_inventory')).rows).toEqual([{reason:'decision_operador'}]);
  expect((await db.pool.query('SELECT state,canonical_ready FROM attachments')).rows).toEqual([{state:'quarantine',canonical_ready:false}]);
  expect((await db.pool.query('SELECT applied_at FROM attachment_quarantine_decisions')).rows).toEqual([{applied_at:clock()}]);
  expect((await run()).transiciones_decision_operador).toBe(0);
  expect((await db.pool.query('SELECT * FROM attachment_quarantine_decisions')).rowCount).toBe(1);
  expect((await db.pool.query('SELECT * FROM note_attachments')).rowCount).toBe(0);
});
it('una referencia decidida no aprueba las otras del mismo objeto',async()=>{
  const second=(await db.pool.query("INSERT INTO notes(user_id,title,images) VALUES($1,'otra',ARRAY['/note-images/a.png']) RETURNING id",[user])).rows[0].id;
  const first:Decision={tipo:'referencia',id:'notas:'+note+':0',accion:'cuarentena'};
  await runBackfill(db.pool,root,[],policy,clock,async()=>{},[first]);
  expect((await db.pool.query('SELECT reason FROM attachment_inventory')).rows).toEqual([{reason:'decision_parcial'}]);
  expect((await db.pool.query('SELECT * FROM note_attachments')).rowCount).toBe(0);
  const result=await runBackfill(db.pool,root,[],policy,clock,async()=>{},[{tipo:'referencia',id:'notas:'+second+':0',accion:'cuarentena'}]);
  expect(result.transiciones_decision_operador).toBe(1);
  expect((await db.pool.query('SELECT reason FROM attachment_inventory')).rows).toEqual([{reason:'decision_operador'}]);
  expect((await db.pool.query('SELECT * FROM attachment_quarantine_decisions')).rowCount).toBe(2);
});

```

- [ ] **Step 2: Rojo.** Primero `(cd backend && npx jest --runInBand --runTestsByPath src/__tests__/attachmentDecisions.test.ts)`; después `(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/attachmentBackfill.test.ts)`; esperado imports ausentes. Las nuevas guardas deben fallar si un cambio de identidad modifica filas o si un borrado pendiente vuelve a entrar en cuarentena. Los cinco cortes son procesos reales que se detienen después de COMMIT y mueren; no un mock de transacción ni una excepción que haga rollback del mismo paso.

- [ ] **Step 3: Implementación.** Crear primero `decisions.ts`:

```ts
import fs from 'fs/promises';
import { constants, existsSync } from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import { ClientBase } from 'pg';
import { z } from 'zod';
import { DiskObject, Inventory, LegacyRef } from './inventory';
const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const schema=z.object({version:z.literal(1),decisiones:z.array(z.discriminatedUnion('tipo',[
  z.object({tipo:z.literal('referencia'),id:z.string().regex(new RegExp('^(notas|grupos|perfiles):'+uuid+':(0|[1-9][0-9]{0,8})$')),accion:z.literal('cuarentena')}).strict(),
  z.object({tipo:z.literal('objeto'),id:z.string().regex(/^[0-9a-f]{64}$/),accion:z.literal('cuarentena')}).strict(),
])).max(100000)}).strict();
export type Decision=z.infer<typeof schema>['decisiones'][number];
export const decisionKey=(d:Decision)=>d.tipo+':'+d.id;
export const referenceDecisionId=(r:LegacyRef)=>r.source+':'+r.target+':'+r.position;
export function objectDecisionId(o:Pick<DiskObject,'physicalId'|'paths'|'bytes'|'fingerprint'|'category'>):string {
  return createHash('sha256').update(JSON.stringify([o.physicalId,[...o.paths].sort(),o.bytes,o.fingerprint,o.category])).digest('hex');
}
export function parseDecisions(value:unknown):Decision[]{
  const result=schema.safeParse(value);
  if(!result.success)throw new Error('decisiones_invalidas');
  const rows=result.data.decisiones;
  if(new Set(rows.map(decisionKey)).size!==rows.length)throw new Error('decisiones_invalidas');
  return rows;
}
export function decisionsArgument(args:string[]):string|undefined {
  if(!args.length)return undefined;
  if(args.length!==2||args[0]!=='--decisiones'||!path.isAbsolute(args[1]))throw new Error('decisiones_invalidas');
  return args[1];
}
export async function readDecisions(file?:string,repositoryRoot=existsSync(path.resolve(__dirname,'../../../docker-compose.yml'))?path.resolve(__dirname,'../../..'):path.resolve(__dirname,'../..')):Promise<Decision[]> {
  if(file===undefined)return [];
  let handle:Awaited<ReturnType<typeof fs.open>>|undefined;
  try{
    const canonical=path.join(await fs.realpath(path.dirname(file)),path.basename(file));
    const relative=path.relative(await fs.realpath(repositoryRoot),canonical);
    if(!relative||(!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative)))throw new Error();
    handle=await fs.open(canonical,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const stat=await handle.stat();if(!stat.isFile()||stat.size>1048576)throw new Error();
    const buffer=Buffer.alloc(1048577);let size=0;
    for(;;){const r=await handle.read(buffer,size,buffer.length-size,size);if(!r.bytesRead)break;size+=r.bytesRead;if(size>1048576)throw new Error();}
    return parseDecisions(JSON.parse(buffer.subarray(0,size).toString('utf8')));
  }catch{throw new Error('decisiones_invalidas');}finally{await handle?.close();}
}
export async function persistedDecisions(c:ClientBase):Promise<Decision[]>{
  if(!(await c.query("SELECT to_regclass('attachment_quarantine_decisions') t")).rows[0].t)return [];
  const rows=(await c.query('SELECT target_kind AS tipo,target_key AS id,action AS accion FROM attachment_quarantine_decisions ORDER BY target_kind,target_key LIMIT 100001')).rows;
  return parseDecisions({version:1,decisiones:rows});
}
export const mergeDecisions=(stored:Decision[],supplied:Decision[]):Decision[]=>
  [...new Map([...stored,...supplied].map(d=>[decisionKey(d),d])).values()];
export function selectDecisions(i:Inventory,decisions:Decision[]) {
  const objects=new Map(i.objects.map(o=>[objectDecisionId(o),o]));
  const refs=new Map(i.refs.map(r=>[referenceDecisionId(r),r]));
  const approved=new Set<string>(),touched=new Set<string>(),references=new Set<string>();
  const targets=new Map<string,string>();
  for(const d of decisions){
    const physical=d.tipo==='objeto'?objects.get(d.id)?.physicalId:refs.get(d.id)?.physicalId;
    if(!physical)throw new Error('decisiones_invalidas');
    targets.set(decisionKey(d),physical);touched.add(physical);
    if(d.tipo==='objeto')approved.add(physical);else references.add(d.id);
  }
  for(const o of i.objects){
    if(o.references.length&&o.references.every(r=>references.has(referenceDecisionId(r))))approved.add(o.physicalId);
    if(approved.has(o.physicalId))for(const r of o.references)references.add(referenceDecisionId(r));
  }
  return {approved,touched,references,targets};
}
export type DecisionSelection=ReturnType<typeof selectDecisions>;
```

Crear `budget.ts`:

```ts
import { Inventory } from './inventory';
export interface Budget {maxBytes:number;reserveBytes:number;backupSameDevice:boolean;backupDbBytes:number;}
export function readBudget(env:NodeJS.ProcessEnv):Budget {
  const integer=(name:string,positive=false)=>{
    const raw=env[name];if(!raw||!/^\d+$/.test(raw))throw new Error('presupuesto_sin_configurar');
    const value=Number(raw);if(!Number.isSafeInteger(value)||value<(positive?1:0))throw new Error('presupuesto_invalido');return value;
  };
  const same=env.ATTACHMENTS_BACKUP_SAME_DEVICE;
  if(same!=='true'&&same!=='false')throw new Error('presupuesto_sin_configurar');
  return {maxBytes:integer('ATTACHMENTS_BUDGET_BYTES',true),reserveBytes:integer('ATTACHMENTS_FREE_RESERVE_BYTES'),
    backupSameDevice:same==='true',backupDbBytes:same==='true'?integer('ATTACHMENTS_BACKUP_DB_BYTES'):0};
}
export function capacity(i:Inventory,b:Budget,quarantined:ReadonlySet<string>=new Set()) {
  const originals=i.objects.reduce((n,o)=>n+o.bytes,0);
  const canonical=i.objects.reduce((n,o)=>n+(quarantined.has(o.physicalId)?0:o.inspection?.outputBytes||0),0);
  const temporary=20971520;
  const backup=b.backupSameDevice?originals+b.backupDbBytes:0;
  const additions=canonical+temporary+backup;
  return {originals,canonical,temporary,backup,required:originals+additions,
    fits:originals+additions<=b.maxBytes&&i.freeBytes-additions>=b.reserveBytes};
}
```

Crear `backfill.ts` completo. Ningún fallo SQL se traga: la transacción revierte y la fase previa queda reanudable. Una ejecución tiene un lock asesor de sesión hasta terminar; dos programas no duplican el censo ni sus enlaces. Los datos grandes se leen con el cursor acotado y se persisten; la unidad posterior es un objeto por transacción.

```ts
import { Pool, PoolClient } from 'pg';
import { readLegacyRefs, scanInventory, readRegular, DiskObject, Source } from './inventory';
import { Budget, capacity } from './budget';
import { Decision, decisionKey, objectDecisionId, persistedDecisions, mergeDecisions, selectDecisions } from './decisions';
export type Phase='discovered'|'inspected'|'registered'|'associated'|'quarantined';
type Clock=()=>Date;
async function tx<T>(c:PoolClient,work:()=>Promise<T>):Promise<T>{
  for(let attempt=0;;attempt++){
    await c.query('BEGIN');try{const result=await work();await c.query('COMMIT');return result;}
    catch(error){await c.query('ROLLBACK');
      const code=(error as {code?:string}).code;
      if(attempt>=2||!['40001','40P01'].includes(code||''))throw error;
    }
  }
}
const links={notas:['note_attachments','note_id'],grupos:['group_note_attachments','note_id'],perfiles:['profile_attachments','user_id']} as const;
async function insertLink(c:PoolClient,source:Source,target:string,attachment:string,position:number){
  const [table,column]=links[source];
  await c.query(`INSERT INTO ${table}(${column},attachment_id,position) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[target,attachment,position]);
}
export async function linkAttachment(pool:Pool,source:Source,target:string,attachment:string,position:number){
  const c=await pool.connect();try{await tx(c,async()=>{
    await c.query('SELECT singleton FROM attachment_budget FOR UPDATE');
    await insertLink(c,source,target,attachment,position);
  });}finally{c.release();}
}
export async function runBackfill(pool:Pool,root:string,origins:string[],budget:Budget,clock:Clock=()=>new Date(),after: (phase:Phase)=>Promise<void>=async()=>{},decisions:Decision[]=[]):Promise<{transiciones_decision_operador:number;omitidos_borrado_en_curso:number}>{
  const c=await pool.connect();
  const summary={transiciones_decision_operador:0,omitidos_borrado_en_curso:0};
  try{
    await c.query('SELECT pg_advisory_lock(10010,1)');
    const refs=await tx(c,()=>readLegacyRefs(c));
    const inventory=await scanInventory(root,refs,origins);
    const snapshot=(await c.query('SELECT * FROM attachment_inventory ORDER BY physical_id')).rows;
    const seeded=snapshot.length>0;
    if(inventory.objects.some(o=>o.changed))throw new Error('inventario_cambiado');
    if(seeded){
      const stored=snapshot.map(r=>objectDecisionId({physicalId:r.physical_id,paths:r.paths,bytes:Number(r.bytes),fingerprint:r.fingerprint,category:r.category})).sort();
      const current=inventory.objects.map(objectDecisionId).sort();
      if(JSON.stringify(stored)!==JSON.stringify(current))throw new Error('inventario_cambiado');
    }
    const recorded=await persistedDecisions(c);
    const selected=mergeDecisions(recorded,decisions);
    const selection=selectDecisions(inventory,selected);
    if(!capacity(inventory,budget,selection.approved).fits)throw new Error('capacidad');
    const already=new Set(recorded.map(decisionKey));
    await tx(c,async()=>{
      await c.query('SELECT singleton FROM attachment_budget FOR UPDATE');
      await c.query('UPDATE attachment_budget SET max_bytes=$1,reserve_bytes=$2',[budget.maxBytes,budget.reserveBytes]);
      if(!seeded){
        for(const o of inventory.objects){
          await c.query(`INSERT INTO attachment_inventory(physical_id,paths,bytes,fingerprint,category,inspection,updated_at)
            VALUES($1,$2,$3,$4,$5,$6,$7)`,[o.physicalId,o.paths,o.bytes,o.fingerprint,o.category,o.inspection,clock()]);
        }
        for(const r of inventory.refs){
          await c.query(`INSERT INTO attachment_legacy_refs(source,target_id,position,owner_id,raw_ref,inventory_id,category)
            SELECT $1,$2,$3,$4,$5,id,$7 FROM attachment_inventory WHERE physical_id=$6`,
            [r.source,r.target,r.position,r.owner,r.raw,r.physicalId,r.category]);
        }
      }else{
        const stored=(await c.query('SELECT source,target_id::text AS target,owner_id::text AS owner,position,raw_ref AS raw FROM attachment_legacy_refs ORDER BY source,target_id,position')).rows;
        const order=(a:{source:string;target:string;position:number},b:{source:string;target:string;position:number})=>a.source.localeCompare(b.source)||a.target.localeCompare(b.target)||a.position-b.position;
        const normalized=(rows:typeof refs)=>rows.sort(order).map(r=>[r.source,r.target,r.owner,r.position,r.raw]);
        if(JSON.stringify(normalized(stored))!==JSON.stringify(normalized(refs)))throw new Error('referencias_cambiadas');
      }
    });
    if(!seeded)await after('discovered');
    const rows=(await c.query('SELECT * FROM attachment_inventory ORDER BY id')).rows;
    for(const row of rows){
      const current=inventory.objects.find(o=>o.physicalId===row.physical_id);
      const original:DiskObject=current||{physicalId:row.physical_id,paths:row.paths,bytes:Number(row.bytes),fingerprint:row.fingerprint,category:'missing',inspection:null,references:[],ambiguous:true,changed:true};
      const pending=(await c.query('SELECT state FROM attachments WHERE inventory_id=$1',[row.id])).rows[0];
      if(pending&&['deletion_pending','deleted'].includes(pending.state)){
        await tx(c,async()=>{
          await c.query('SELECT singleton FROM attachment_budget FOR UPDATE');
          await c.query("UPDATE attachment_inventory SET skip_reason='borrado_en_curso' WHERE id=$1",[row.id]);
        });
        summary.omitidos_borrado_en_curso++;continue;
      }
      let changed=original.changed||original.fingerprint!==row.fingerprint;
      if(row.category==='regular'&&row.fingerprint){
        try{const read=await readRegular(root,row.paths[0]);changed ||= read.changed||read.fingerprint!==row.fingerprint||read.physicalId!==row.physical_id;}
        catch{changed=true;}
      }
      if(changed)throw new Error('inventario_cambiado');
      const refsFor=original.references;
      const overNote=refsFor.some(r=>{
        const related=inventory.refs.filter(x=>x.source===r.source&&x.target===r.target);
        return new Set(related.map(x=>x.physicalId)).size>(r.source==='perfiles'?1:10);
      });
      const image=original.inspection;
      const valid=!selection.touched.has(original.physicalId)&&!changed&&!original.ambiguous&&original.category==='regular'&&refsFor.length>0&&!overNote&&image&&
        ['jpeg','png','webp','gif'].includes(image.category)&&!image.overInput&&!image.overPixels&&!image.overDimension&&!image.overOutput;
      let phase:Phase=row.phase;
      const persist=async(next:Phase,work:()=>Promise<void|boolean>)=>{
        if(row.category==='regular'&&row.fingerprint){
          try{
            const fresh=await readRegular(root,row.paths[0]);
            if(fresh.changed||fresh.physicalId!==row.physical_id||fresh.fingerprint!==row.fingerprint)throw new Error();
          }catch{throw new Error('inventario_cambiado');}
        }
        const advanced=await tx(c,async()=>{
          await c.query('SELECT singleton FROM attachment_budget FOR UPDATE');
          if(await work()===false)return false;
          await c.query('UPDATE attachment_inventory SET phase=$1,updated_at=$2 WHERE id=$3',[next,clock(),row.id]);
          return true;
        });
        if(advanced){phase=next;await after(next);}
      };
      if(!valid){
        const reason=selection.approved.has(original.physicalId)?'decision_operador':selection.touched.has(original.physicalId)?'decision_parcial':'datos_no_admitidos';
        const pendingDecisions=selected.filter(d=>selection.targets.get(decisionKey(d))===original.physicalId&&!already.has(decisionKey(d)));
        let applied=0,skipped=false;
        if(phase!=='quarantined'||row.reason!==reason||pendingDecisions.length)await persist('quarantined',async()=>{
          applied=0;skipped=false;
          const state=(await c.query('SELECT state FROM attachments WHERE inventory_id=$1 FOR UPDATE',[row.id])).rows[0]?.state;
          if(state&&['deletion_pending','deleted'].includes(state)){
            await c.query("UPDATE attachment_inventory SET skip_reason='borrado_en_curso' WHERE id=$1",[row.id]);
            skipped=true;return false;
          }
          for(const [table] of Object.values(links))await c.query(`DELETE FROM ${table} WHERE attachment_id IN (SELECT id FROM attachments WHERE inventory_id=$1)`,[row.id]);
          await c.query(`INSERT INTO attachments(inventory_id,state,created_at,updated_at) VALUES($1,'quarantine',$2,$2)
            ON CONFLICT(inventory_id) DO UPDATE SET state='quarantine',updated_at=$2`,[row.id,clock()]);
          await c.query('UPDATE attachment_inventory SET reason=$1,skip_reason=NULL WHERE id=$2',[reason,row.id]);
          for(const d of pendingDecisions){
            const r=await c.query(`INSERT INTO attachment_quarantine_decisions(target_kind,target_key,inventory_id,action,applied_at)
              VALUES($1,$2,$3,'cuarentena',$4) ON CONFLICT DO NOTHING`,[d.tipo,d.id,row.id,clock()]);
            applied+=r.rowCount||0;
          }
        });
        if(skipped)summary.omitidos_borrado_en_curso++;
        summary.transiciones_decision_operador+=applied;
        continue;
      }
      if(phase==='quarantined')continue;
      if(phase==='discovered')await persist('inspected',async()=>{
        await c.query('UPDATE attachment_inventory SET inspection=$1 WHERE id=$2',[image,row.id]);
      });
      if(phase==='inspected')await persist('registered',async()=>{
        const ref=refsFor[0],group=ref.source==='grupos',column=group?'group_id':'user_id';
        const scope=(await c.query(`INSERT INTO attachment_scopes(kind,${column}) VALUES($1,$2)
          ON CONFLICT(${column}) DO UPDATE SET ${column}=EXCLUDED.${column} RETURNING id`,[group?'group':'personal',ref.owner])).rows[0].id;
        await c.query(`INSERT INTO attachments(inventory_id,scope_id,bytes,format,width,height,state,created_at,updated_at)
          VALUES($1,$2,$3,$4,$5,$6,'pending',$7,$7) ON CONFLICT(inventory_id) DO NOTHING`,
          [row.id,scope,image!.outputBytes,image!.category,image!.width,image!.height,clock()]);
      });
      if(phase==='registered')await persist('associated',async()=>{
        const attachment=(await c.query('SELECT id FROM attachments WHERE inventory_id=$1',[row.id])).rows[0].id;
        const targets=[...new Map(refsFor.map(r=>[r.source+':'+r.target,r])).values()].sort((a,b)=>a.source.localeCompare(b.source)||a.target.localeCompare(b.target));
        for(const r of targets){
          const order=(await c.query(`SELECT inventory_id FROM attachment_legacy_refs WHERE source=$1 AND target_id=$2
            GROUP BY inventory_id ORDER BY min(position),inventory_id`,[r.source,r.target])).rows;
          const position=order.findIndex(x=>x.inventory_id===row.id);
          await insertLink(c,r.source,r.target,attachment,position);
        }
      });
    }
    return summary;
  }finally{
    await c.query('SELECT pg_advisory_unlock(10010,1)').catch(()=>undefined);c.release();
  }
}
```

Crear `scripts/backfillAttachments.ts`:

```ts
import { Pool } from 'pg';
import { buildClientConfig } from '../config/dbConfig';
import { getUploadsDir } from '../config/uploads';
import { readBudget } from '../attachments/budget';
import { runBackfill } from '../attachments/backfill';
import { decisionsArgument, readDecisions } from '../attachments/decisions';
export function historicalOrigins(env:NodeJS.ProcessEnv):string[]{
  return [...new Set([env.API_URL,env.APP_URL,env.APP_URL_2].filter((v):v is string=>Boolean(v)).map(v=>{
    const u=new URL(v);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw new Error('configuracion');return u.origin;
  }))];
}
if(require.main===module){
  void (async()=>{
    let pool:Pool|undefined;let failed=false;
    try{
      pool=new Pool(buildClientConfig());
      pool.on('error',()=>{failed=true;});
      if(process.env.B_ATTACHMENTS_CUTOVER!=='writes-stopped')throw new Error('corte_no_confirmado');
      const decisions=await readDecisions(decisionsArgument(process.argv.slice(2)));
      await runBackfill(pool,getUploadsDir(),historicalOrigins(process.env),readBudget(process.env),()=>new Date(),async()=>{},decisions);
      if(failed)throw new Error('base_no_disponible');
      console.info('relleno_completado');
    }catch{console.error('relleno_bloqueado');process.exitCode=2;}
    finally{await pool?.end();}
  })();
}
```

El flag no sustituye detener API y escritores: es una guarda de operador, dentro del procedimiento de corte de A. Ejecución futura en el contenedor candidato: `B_ATTACHMENTS_CUTOVER=writes-stopped node dist/scripts/backfillAttachments.js`, con configuración aprobada ya presente; la variante con decisiones es `B_ATTACHMENTS_CUTOVER=writes-stopped node dist/scripts/backfillAttachments.js --decisiones /run/operacion/decisiones-adjuntos.json`, fichero externo montado solo para lectura; esperado `relleno_completado`, código 0, o `relleno_bloqueado`, código 2 sin detalles privados. Antes de cualquier transición se compara la huella completa del inventario, incluidos dev:ino, paths internos, bytes y SHA-256; si cambia, se falla con `inventario_cambiado` sin tocar filas. También se relee cada objeto antes de su transición; una variación posterior al censo detiene la ejecución. Nunca se convierte un cambio de dispositivo en una cuarentena masiva. Los adjuntos en `deletion_pending` o `deleted` se omiten, se conservan intactos y se cuentan con razón `borrado_en_curso`. Un archivo nuevo o referencias cambiadas produce bloqueo explícito, para repetir inventario y resolver localmente; B10 no prepara copias antes de la pausa. El delta de recodificación previo al corte pertenece a B12 y deberá reconciliar el mismo registro. Las tablas privadas conservan paths y huellas porque hacen falta para reanudar, pero ningún descriptor ni log los exporta.

- [ ] **Step 4: Verde.** Primero `(cd backend && npx jest --runInBand --runTestsByPath src/__tests__/attachmentDecisions.test.ts)`, esperado 4/4; después `(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/attachmentBackfill.test.ts)`, esperado 16/16, incluidos cinco procesos matados y reanudados. El corte en `quarantined` incluye una decisión de operador confirmada y demuestra que reanudar no la duplica. Las carreras usan dos conexiones reales; el reloj devuelve 1000 ms, no hay sleeps de expiración. `tx` reintenta como máximo tres transacciones completas solo ante 40001 o 40P01, sin efectos de disco ni hooks antes del COMMIT.

- [ ] **Step 5: Formato y tipos.** `(cd backend && npx prettier --write src/attachments/decisions.ts src/__tests__/attachmentDecisions.test.ts src/attachments/budget.ts src/attachments/backfill.ts src/scripts/backfillAttachments.ts src/__tests__/helpers/backfillChild.ts src/__tests__/pg/attachmentBackfill.test.ts)` y `(cd backend && npm run typecheck)`; código 0. No añadir logs de `error.message`; las dos llamadas nuevas son literales y pasan `logSinks.test.ts` sin cambiar `safe`.

- [ ] **Step 6: Commit.** `git add backend/src/attachments/decisions.ts backend/src/__tests__/attachmentDecisions.test.ts backend/src/attachments/budget.ts backend/src/attachments/backfill.ts backend/src/scripts/backfillAttachments.ts backend/src/__tests__/helpers/backfillChild.ts backend/src/__tests__/pg/attachmentBackfill.test.ts` y `git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(adjuntos): persiste el relleno reanudable y su contabilidad"`; esperado commit con los cuatro resultados unitarios y dieciséis PG registrados.

### Task 10.5: Preflight agregado completo de adjuntos y aceptación del incremento

**Files:** crear `backend/src/attachments/metrics.ts`, `backend/src/__tests__/attachmentMetrics.test.ts`, `backend/src/__tests__/pg/attachmentPreflight.test.ts`; modificar `backend/src/scripts/preflightB.ts`, `backend/src/scripts/preflightMetrics.ts`, `backend/src/__tests__/preflightB.test.ts`, `backend/src/__tests__/pg/preflightB.test.ts`.

**Interfaces:** Consumes: snapshot READ ONLY existente, métricas SQL anteriores, inventario, presupuesto sin defaults y registro 007 opcional. Produces: métricas de 5.10 a 5.15 y verificación del registro, claves fijas, categorías cerradas, cero datos identificables. Delta: test:ci +1 archivo/+4 casos, test:pg +1 archivo/+8 casos. No se suprime ninguna métrica o caso existente.

- [ ] **Step 1: Pruebas.** Crear `attachmentMetrics.test.ts`:

```ts
import { attachmentMetrics, attachmentMetricKeys } from '../attachments/metrics';
import { Inventory } from '../attachments/inventory';
import { readBudget } from '../attachments/budget';
const empty:Inventory={objects:[],refs:[],totalBytes:1000000000,freeBytes:900000000};
const budget={maxBytes:800000000,reserveBytes:100000000,backupSameDevice:true,backupDbBytes:1000};
it('sin configuración mide disco pero no inventa presupuesto ni margen',()=>{
  expect(()=>readBudget({})).toThrow('presupuesto_sin_configurar');
  const r=attachmentMetrics(empty,null,2,1);
  expect(r.capacidad_bytes_libres).toBe(900000000);
  expect(r.bytes_margen_operativo).toBe('no_medido');
  expect(r.presupuesto_configurado).toBe(0);
  expect(r.cuentas_consumo_cero).toBe(2);
});
it('incluye originales, salida, temporales, copia y margen en capacidad',()=>{
  const r=attachmentMetrics(empty,budget,2,1);
  expect(r.bytes_copia_mismo_dispositivo).toBe(1000);
  expect(r.bytes_temporales_necesarios).toBe(20971520);
  expect(r.bytes_margen_operativo).toBe(100000000);
  expect(r.capacidad_insuficiente).toBe(0);
  expect(attachmentMetrics(empty,{...budget,maxBytes:1},2,1).capacidad_insuficiente).toBe(1);
});
it('solo produce claves cerradas y valores enteros o no medidos',()=>{
  const r=attachmentMetrics(empty,budget,0,0);
  expect(Object.keys(r).sort()).toEqual([...attachmentMetricKeys].sort());
  expect(Object.values(r).every(v=>v==='no_medido'||Number.isSafeInteger(v)&&Number(v)>=0)).toBe(true);
  expect(JSON.stringify(r)).not.toMatch(/example|\/uploads|SEÑUELO/);
});
it('dos referencias ausentes no son repetición de un objeto físico',()=>{
  const refs=[0,1].map(position=>({source:'notas' as const,target:'nota',owner:'cuenta',position,
    raw:'/note-images/missing.png',category:'relativa_admitida' as const,relative:'note-images/missing.png',
    physicalId:'missing:note-images/missing.png',resolution:'missing' as const}));
  const m=attachmentMetrics({...empty,refs},budget,1,0);
  expect(m.local_ausentes).toBe(2);expect(m.repeticiones_mismo_elemento).toBe(0);
});

```

Crear `attachmentPreflight.test.ts`, con BD real y directorio propio en cada caso:

```ts
import fs from 'fs';
import fsp from 'fs/promises';
import os from 'os';
import path from 'path';
import { Client } from 'pg';
import { createTestDb, TestDb, MANIFEST_PATH, MIGRATIONS_DIR } from '../helpers/testDb';
import { loadMigrations } from '../../migrator/runner';
import { inspectPreflight, encodeReport, runPreflight } from '../../scripts/preflightB';
import { runBackfill } from '../../attachments/backfill';
import { synthetic } from '../helpers/syntheticImages';
import sharp from 'sharp';
import { Decision, objectDecisionId } from '../../attachments/decisions';
import { scanInventory } from '../../attachments/inventory';
let db:TestDb,root:string;
const budget={maxBytes:1000000000,reserveBytes:0,backupSameDevice:false,backupDbBytes:0};
const inspect=(decisions:Decision[]=[],configured:typeof budget|null=budget)=>inspectPreflight(new Client(db.connection),JSON.parse(fs.readFileSync(MANIFEST_PATH,'utf8')),loadMigrations(MIGRATIONS_DIR),[],{root,budget:configured,decisions});
beforeEach(async()=>{db=await createTestDb();root=await fsp.mkdtemp(path.join(os.tmpdir(),'b10-report-'));await fsp.mkdir(path.join(root,'note-images'));});
afterEach(async()=>{await db.drop();await fsp.rm(root,{recursive:true,force:true});jest.restoreAllMocks();});
it('cuenta duplicados, ausentes y huérfanos sin emitir señuelos ni cambiar BD o disco',async()=>{
  const bytes=await synthetic('png');await fsp.writeFile(path.join(root,'note-images','SEÑUELO.png'),bytes);
  await fsp.writeFile(path.join(root,'note-images','orphan.png'),bytes);
  const user=(await db.pool.query("INSERT INTO users(username,email,password) VALUES('Ana','ana@example.test','SEÑUELO') RETURNING id")).rows[0].id;
  await db.pool.query("INSERT INTO notes(user_id,title,images) VALUES($1,'SEÑUELO',ARRAY['/note-images/orphan.png','/note-images/orphan.png','/note-images/missing.png'])",[user]);
  const before=(await db.pool.query('SELECT * FROM notes')).rows;
  const r=await inspect();
  expect(r.metricas).toMatchObject({local_presentes:2,local_ausentes:1,repeticiones_mismo_elemento:1,archivos_sin_referencia:1,archivos_duplicados:1});
  expect((await db.pool.query('SELECT * FROM notes')).rows).toEqual(before);
  expect(await fsp.readFile(path.join(root,'note-images','SEÑUELO.png'))).toEqual(bytes);
  const out=jest.spyOn(process.stdout,'write').mockImplementation(()=>true);
  const err=jest.spyOn(console,'error').mockImplementation(()=>{});
  expect(await runPreflight(async()=>r)).toBe(2);
  for(const secret of ['SEÑUELO',root,user,'ana@example.test','orphan.png'])expect(JSON.stringify([out.mock.calls,err.mock.calls])).not.toContain(secret);
});
it('cuenta estados y asociaciones sin marcar publicable un original',async()=>{
  await fsp.writeFile(path.join(root,'note-images','a.png'),await synthetic('png'));
  const user=(await db.pool.query("INSERT INTO users(username,email,password) VALUES('Ana','ana@example.test','x') RETURNING id")).rows[0].id;
  await db.pool.query("INSERT INTO notes(user_id,title,images) VALUES($1,'sintética',ARRAY['/note-images/a.png'])",[user]);
  await runBackfill(db.pool,root,[],budget,()=>new Date(1000));
  const r=await inspect();
  expect(r.metricas).toMatchObject({adjuntos_pending:1,adjuntos_active:0,adjuntos_publicables_sin_recodificar:0,adjuntos_asociaciones_personales:1,adjuntos_diferencias_cuota:0});
  expect(r.metricas.adjuntos_reservas_vigentes).toBe('no_aplicable_tabla_ausente');
  expect(encodeReport(r)).not.toContain(user);
});
it('fallo de disco y entradas inseguras bloquean con salida cerrada',async()=>{
  await fsp.symlink('/SEÑUELO',path.join(root,'note-images','escape.png'));
  let r=await inspect();expect(r.metricas.enlaces_simbolicos).toBe(1);
  expect(r.resultado).toBe('bloqueado_datos');
  await fsp.rm(root,{recursive:true,force:true});r=await inspect();
  expect(r.metricas.errores_disco).toBe(1);expect(r.resultado).toBe('incompleto');
  expect(encodeReport(r)).not.toContain('SEÑUELO');
});
it('una imagen sana de más de 24 MP bloquea por datos y no por decodificador',async()=>{
  const buffer=await sharp({create:{width:5000,height:5000,channels:3,background:'white'}}).png().toBuffer();
  await fsp.writeFile(path.join(root,'note-images','large.png'),buffer);
  const r=await inspect();
  expect(r.resultado).toBe('bloqueado_datos');
  expect(r.metricas).toMatchObject({objetos_png:1,objetos_mayores_24mp:1,objetos_limite_recursos:0,errores_decodificador:0});
});
it('sin presupuesto el inventario completo queda bloqueado por capacidad',async()=>{
  const r=await inspect([],null);
  expect(r.resultado).toBe('bloqueado_capacidad');
  expect(r.metricas).toMatchObject({presupuesto_configurado:0,presupuesto_bytes:'no_medido',bytes_margen_operativo:'no_medido',bytes_copia_mismo_dispositivo:'no_medido',capacidad_insuficiente:'no_medido'});
  expect(r.metricas.capacidad_bytes_libres).toBeGreaterThan(0);
});
it.each(['referencia','objeto'] as const)('cuenta cuarentena decidida por %s sin ocultar bytes ni publicar',async tipo=>{
  let id:string;
  if(tipo==='referencia'){
    const user=(await db.pool.query("INSERT INTO users(username,email,password) VALUES('Ana','ana@example.test','x') RETURNING id")).rows[0].id;
    const note=(await db.pool.query("INSERT INTO notes(user_id,title,images) VALUES($1,'sintética',ARRAY['/note-images/missing.png']) RETURNING id",[user])).rows[0].id;
    id='notas:'+note+':0';
  }else{
    await fsp.writeFile(path.join(root,'note-images','SEÑUELO.png'),'corrupto');
    id=objectDecisionId((await scanInventory(root,[],[])).objects[0]);
  }
  expect((await inspect()).resultado).toBe('bloqueado_datos');
  const decisions:Decision[]=[{tipo,id,accion:'cuarentena'}];
  const preview=await inspect(decisions);
  expect(preview.resultado).toBe('apto');
  expect(preview.metricas.cuarentena_decidida_objetos).toBe(1);
  expect(preview.metricas.adjuntos_decisiones_aplicadas).toBe(0);
  const bytes=preview.metricas.bytes_originales_necesarios;
  await runBackfill(db.pool,root,[],budget,()=>new Date(1000),async()=>{},decisions);
  const r=await inspect();
  expect(r.resultado).toBe('apto');
  expect(r.metricas).toMatchObject({cuarentena_decidida_objetos:1,adjuntos_decisiones_aplicadas:1,adjuntos_active:0,bytes_originales_necesarios:bytes});
  expect(encodeReport(r)).not.toContain(id);expect(encodeReport(r)).not.toContain('SEÑUELO.png');
});
it('una decisión parcial u otro objeto sin decidir siguen bloqueando',async()=>{
  await fsp.writeFile(path.join(root,'note-images','a.png'),'corrupto');
  const user=(await db.pool.query("INSERT INTO users(username,email,password) VALUES('Ana','ana@example.test','x') RETURNING id")).rows[0].id;
  const notes=(await db.pool.query("INSERT INTO notes(user_id,title,images) VALUES($1,'una',ARRAY['/note-images/a.png']),($1,'dos',ARRAY['/note-images/a.png']) RETURNING id",[user])).rows;
  const decisions:Decision[]=notes.map(n=>({tipo:'referencia',id:'notas:'+n.id+':0',accion:'cuarentena'}));
  const partial=await inspect(decisions.slice(0,1));
  expect(partial.resultado).toBe('bloqueado_datos');expect(partial.metricas.decisiones_parciales).toBe(1);
  expect((await inspect(decisions)).resultado).toBe('apto');
  await fsp.writeFile(path.join(root,'note-images','undecided.png'),'corrupto');
  const unresolved=await inspect(decisions);
  expect(unresolved.resultado).toBe('bloqueado_datos');
  expect(unresolved.metricas.cuarentena_decidida_objetos).toBe(1);
  expect(unresolved.metricas.adjuntos_anomalias_sin_decidir).toBeGreaterThan(0);
});

```

- [ ] **Step 2: Rojo.** Ejecutar primero `(cd backend && npx jest --runInBand --runTestsByPath src/__tests__/attachmentMetrics.test.ts)` y después `(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/attachmentPreflight.test.ts)`; esperado imports/firma ausentes. Las pruebas previas de READ ONLY, ROLLBACK, señuelos, errores, reset heredado y digests son guardas ya verdes en la base; se conservan.

- [ ] **Step 3: Implementación.** En `preflightMetrics.ts` renombrar la declaración de la lista `deferredMetrics` a `attachmentBaseMetricKeys` y añadir inmediatamente después `export const deferredMetrics = attachmentBaseMetricKeys;`, para conservar los imports y las claves históricas. Conservar `notas_mas_diez_referencias` y `grupos_mas_diez_referencias` en `metricSql`, donde ya se calculan sin recorrer disco. Crear `metrics.ts`:

```ts
import { ClientBase } from 'pg';
import { Inventory, readRegular } from './inventory';
import { Budget, capacity } from './budget';
import { attachmentBaseMetricKeys } from '../scripts/preflightMetrics';
import { DecisionSelection } from './decisions';
export const states=['reserved','pending','active','quarantine','deletion_pending','deleted'] as const;
export const postKeys=[...states.flatMap(s=>['adjuntos_'+s,'adjuntos_bytes_'+s]),
  'adjuntos_asociaciones_personales','adjuntos_asociaciones_grupo','adjuntos_asociaciones_perfil',
  'adjuntos_asociaciones_invalidas','adjuntos_activos_ausentes','adjuntos_publicables_sin_recodificar',
  'adjuntos_diferencias_cuota','adjuntos_historicos_pendientes','adjuntos_filas_almacenamiento_antiguo',
  'adjuntos_reservas_vigentes','adjuntos_reservas_vencidas',
  'adjuntos_trabajos_pendientes','adjuntos_trabajos_arrendados','adjuntos_trabajos_reintentables',
  'adjuntos_trabajos_terminados','adjuntos_trabajos_sin_avance','adjuntos_decisiones_aplicadas','adjuntos_omitidos_borrado_en_curso'] as const;
export const attachmentMetricKeys=[...attachmentBaseMetricKeys,'archivos_duplicados','bytes_duplicados',
  'presupuesto_configurado','presupuesto_bytes','capacidad_insuficiente',
  'cuarentena_decidida_objetos','cuarentena_decidida_referencias','cuarentena_decidida_bytes',
  'decisiones_parciales','adjuntos_anomalias_sin_decidir','lecturas_fallidas_sin_decidir'] as const;
export type Count=number|'no_medido'|'no_aplicable_tabla_ausente';
export function attachmentMetrics(i:Inventory,b:Budget|null,users:number,groups:number,selection?:DecisionSelection):Record<string,Count>{
  const m:Record<string,Count>=Object.fromEntries(attachmentMetricKeys.map(k=>[k,0]));
  const inc=(k:string,n=1)=>{m[k]=Number(m[k])+n;};
  const scopes=new Map<string,number>(),seenHashes=new Set<string>();
  const targetRefs=new Map<string,typeof i.refs>();
  for(const r of i.refs){
    const key=r.source+':'+r.target;targetRefs.set(key,[...(targetRefs.get(key)||[]),r]);
    if(r.relative){
      const keyBy={present:'local_presentes',missing:'local_ausentes',unreadable:'local_ilegibles',symlink_escape:'local_symlink_escape',unsafe:'local_symlink_escape'};
      inc(keyBy[r.resolution]);
    }
    if(r.resolution!=='present')inc('referencias_no_resueltas');
  }
  for(const refs of targetRefs.values()){
    const ids=refs.filter(r=>r.resolution==='present').map(r=>r.physicalId);inc('repeticiones_mismo_elemento',ids.length-new Set(ids).size);
  }
  for(const o of i.objects){
    if(o.category==='symlink')inc('enlaces_simbolicos');
    if(o.category==='nonregular')inc('entradas_no_regulares');
    if(o.category==='unreadable'){inc('archivos_ilegibles');inc('lecturas_fallidas');}
    if(o.changed)inc('archivos_cambiados');
    const usersSet=new Set(o.references.filter(r=>r.source!=='grupos'&&r.owner).map(r=>r.owner));
    const groupsSet=new Set(o.references.filter(r=>r.source==='grupos'&&r.owner).map(r=>r.owner));
    if(usersSet.size>1)inc('objetos_varias_cuentas');if(groupsSet.size>1)inc('objetos_varios_grupos');
    if(usersSet.size&&groupsSet.size)inc('objetos_ambitos_mixtos');
    if(!o.ambiguous&&new Set(o.references.filter(r=>r.source!=='perfiles').map(r=>r.source+':'+r.target)).size>1)inc('objetos_varias_notas_mismo_ambito');
    if(o.category!=='regular')continue;
    if(o.references.length)inc('objetos_referenciados_unicos');
    const roots=new Set(o.paths.map(p=>p.split('/')[0]));
    const prefix=roots.size===1?[...roots][0]:'';
    const kind=prefix==='note-images'?'personales':prefix==='group-note-images'?'grupo':prefix==='profile-images'?'perfiles':'otros';
    inc('archivos_regulares_'+kind);inc('bytes_'+kind,o.bytes);
    const referenced=o.references.length?'referenciados':'sin_referencia';inc('archivos_'+referenced);inc('bytes_'+referenced,o.bytes);
    if(prefix==='tmp'){inc('archivos_temporales');inc('bytes_temporales',o.bytes);}
    if(o.fingerprint){if(seenHashes.has(o.fingerprint)){inc('archivos_duplicados');inc('bytes_duplicados',o.bytes);}seenHashes.add(o.fingerprint);}
    const im=o.inspection;
    if(!im){inc('objetos_limite_recursos');inc('bytes_limite_recursos',o.bytes);continue;}
    inc('objetos_'+im.category);inc('bytes_'+im.category,o.bytes);
    if(im.overInput)inc('objetos_mayores_10mib');if(im.overPixels)inc('objetos_mayores_24mp');
    if(im.overDimension)inc('objetos_dimension_mayor_8192');if(im.metadata)inc('objetos_metadatos');
    if(im.overOutput)inc('objetos_canonicos_mayores_10mib');inc('bytes_canonicos_previstos',im.outputBytes);
    const valid=!selection?.approved.has(o.physicalId)&&o.references.length&&!o.ambiguous&&!o.changed&&['jpeg','png','webp','gif'].includes(im.category)&&!im.overInput&&!im.overPixels&&!im.overDimension&&!im.overOutput;
    if(valid){
      const r=o.references[0],key=(r.source==='grupos'?'g:':'u:')+r.owner;
      scopes.set(key,(scopes.get(key)||0)+im.outputBytes);
      inc(r.source==='grupos'?'bytes_grupo_asignables':'bytes_personales_asignables',im.outputBytes);
    }else inc('bytes_ambiguos',o.bytes);
  }
  for(const [kind,total,prefix,quota] of [['cuentas',users,'u:',262144000],['grupos',groups,'g:',1073741824]] as const){
    const usages=[...scopes].filter(([key])=>key.startsWith(prefix)).map(([,v])=>v);
    m[kind+'_consumo_cero']=total-usages.filter(v=>v>0).length;
    m[kind+'_dentro_cuota']=usages.filter(v=>v>0&&v<=quota).length;
    m[kind+'_sobre_cuota']=usages.filter(v=>v>quota).length;
  }
  m.capacidad_bytes_totales=i.totalBytes;m.capacidad_bytes_libres=i.freeBytes;
  m.bytes_originales_necesarios=i.objects.reduce((n,o)=>n+o.bytes,0);
  m.bytes_canonicos_necesarios=i.objects.reduce((n,o)=>n+(selection?.approved.has(o.physicalId)?0:o.inspection?.outputBytes||0),0);m.bytes_temporales_necesarios=20971520;
  m.presupuesto_configurado=b?1:0;m.presupuesto_bytes=b?.maxBytes??'no_medido';
  m.bytes_margen_operativo=b?.reserveBytes??'no_medido';m.bytes_copia_mismo_dispositivo=b?capacity(i,b,selection?.approved).backup:'no_medido';
  m.capacidad_insuficiente=b?(capacity(i,b,selection?.approved).fits?0:1):'no_medido';
  const anomalies=['local_ausentes','local_ilegibles','local_symlink_escape','enlaces_simbolicos','entradas_no_regulares',
    'objetos_varias_cuentas','objetos_varios_grupos','objetos_ambitos_mixtos','archivos_cambiados',
    'referencias_no_resueltas','bytes_ambiguos','objetos_animacion','objetos_no_admitido','objetos_corrupto',
    'objetos_mayores_10mib','objetos_mayores_24mp','objetos_dimension_mayor_8192','objetos_canonicos_mayores_10mib'];
  m.adjuntos_anomalias_sin_decidir=anomalies.filter(k=>Number(m[k])>0).length+
    [...targetRefs.values()].filter(refs=>refs[0].source!=='perfiles'&&refs.length>10).length;
  m.lecturas_fallidas_sin_decidir=m.lecturas_fallidas;
  if(selection){
    const remaining={...i,objects:i.objects.filter(o=>!selection.approved.has(o.physicalId)),refs:i.refs.filter(r=>!selection.approved.has(r.physicalId))};
    const unresolved=attachmentMetrics(remaining,b,users,groups);
    m.adjuntos_anomalias_sin_decidir=unresolved.adjuntos_anomalias_sin_decidir;
    m.lecturas_fallidas_sin_decidir=unresolved.lecturas_fallidas;
    m.cuarentena_decidida_objetos=selection.approved.size;
    m.cuarentena_decidida_referencias=selection.references.size;
    m.cuarentena_decidida_bytes=i.objects.filter(o=>selection.approved.has(o.physicalId)).reduce((n,o)=>n+o.bytes,0);
    m.decisiones_parciales=[...selection.touched].filter(id=>!selection.approved.has(id)).length;
  }
  return m;
}
export async function registryMetrics(c:ClientBase,root:string,approved:ReadonlySet<string>=new Set()):Promise<Record<string,Count>>{
  const m:Record<string,Count>=Object.fromEntries(postKeys.map(k=>[k,'no_aplicable_tabla_ausente']));
  if(!(await c.query("SELECT to_regclass('attachments') t")).rows[0].t)return m;
  for(const s of states){
    const row=(await c.query('SELECT count(*)::text n,coalesce(sum(bytes),0)::text bytes FROM attachments WHERE state=$1',[s])).rows[0];
    m['adjuntos_'+s]=Number(row.n);m['adjuntos_bytes_'+s]=Number(row.bytes);
  }
  for(const [key,table] of [['personales','note_attachments'],['grupo','group_note_attachments'],['perfil','profile_attachments']])
    m['adjuntos_asociaciones_'+key]=Number((await c.query('SELECT count(*) n FROM '+table)).rows[0].n);
  m.adjuntos_asociaciones_invalidas=Number((await c.query(`SELECT count(*) n FROM (
    SELECT l.attachment_id FROM note_attachments l LEFT JOIN attachments a ON a.id=l.attachment_id LEFT JOIN attachment_scopes s ON s.id=a.scope_id LEFT JOIN notes n ON n.id=l.note_id
      WHERE a.id IS NULL OR a.state NOT IN ('pending','active') OR n.id IS NULL OR s.kind IS DISTINCT FROM 'personal' OR s.user_id IS DISTINCT FROM n.user_id
    UNION ALL SELECT l.attachment_id FROM group_note_attachments l LEFT JOIN attachments a ON a.id=l.attachment_id LEFT JOIN attachment_scopes s ON s.id=a.scope_id LEFT JOIN group_notes n ON n.id=l.note_id
      WHERE a.id IS NULL OR a.state NOT IN ('pending','active') OR n.id IS NULL OR s.kind IS DISTINCT FROM 'group' OR s.group_id IS DISTINCT FROM n.group_id
    UNION ALL SELECT l.attachment_id FROM profile_attachments l LEFT JOIN attachments a ON a.id=l.attachment_id LEFT JOIN attachment_scopes s ON s.id=a.scope_id
      WHERE a.id IS NULL OR a.state NOT IN ('pending','active') OR s.kind IS DISTINCT FROM 'personal' OR s.user_id IS DISTINCT FROM l.user_id) bad`)).rows[0].n);
  m.adjuntos_publicables_sin_recodificar=Number((await c.query("SELECT count(*) n FROM attachments WHERE state='active' AND NOT canonical_ready")).rows[0].n);
  m.adjuntos_diferencias_cuota=Number((await c.query(`SELECT count(*) n FROM attachment_scope_usage u WHERE u.bytes IS DISTINCT FROM
    (SELECT coalesce(sum(a.bytes),0) FROM attachments a WHERE a.scope_id=u.id AND a.state<>'deleted')`)).rows[0].n);
  m.adjuntos_historicos_pendientes=Number((await c.query("SELECT count(*) n FROM attachment_legacy_refs r JOIN attachment_inventory i ON i.id=r.inventory_id WHERE i.phase<>'associated' AND NOT(i.physical_id=ANY($1::text[]))",[[...approved]])).rows[0].n);
  m.adjuntos_decisiones_aplicadas=Number((await c.query('SELECT count(*) n FROM attachment_quarantine_decisions')).rows[0].n);
  m.adjuntos_omitidos_borrado_en_curso=Number((await c.query("SELECT count(*) n FROM attachment_inventory WHERE skip_reason='borrado_en_curso'")).rows[0].n);
  m.adjuntos_filas_almacenamiento_antiguo=Number((await c.query("SELECT (SELECT count(*) FROM notes WHERE cardinality(images)>0)+(SELECT count(*) FROM group_notes WHERE cardinality(images)>0)+(SELECT count(*) FROM users WHERE profile_image IS NOT NULL AND profile_image<>'') AS n")).rows[0].n);
  m.adjuntos_activos_ausentes=0;
  const active=(await c.query("SELECT object_key FROM attachments WHERE state='active' LIMIT 100001")).rows;
  if(active.length>100000)throw new Error('limite_recursos');
  for(const a of active){try{await readRegular(root,'objects/'+a.object_key);}catch{m.adjuntos_activos_ausentes=Number(m.adjuntos_activos_ausentes)+1;}}
  return m;
}
```

`adjuntos_diferencias_cuota` vale 0 por construcción en B10 porque compara la vista con su suma; B12 añadirá las reservas a una reconciliación independiente, sin confundir superar cuota con un descuadre.

Las reservas y trabajos tienen categoría explícita de tabla ausente en B10, nunca un falso cero. B12 sustituye esas categorías por consultas reales al crear sus tablas; B15 agrega invitaciones y cierra todas las postKeys hoy marcadas `no_aplicable_tabla_ausente` mediante un modo de verificación posterior separado; una tabla obligatoria ausente en ese modo bloquea, no se acepta como cero ni como excepción permanente. La columna histórica retirada seguirá requiriendo `no_aplicable`, nunca borrarla del contrato. B10 no hace pasar el preflight final de todo B antes de implementar B11 a B15.

En `preflightB.ts` añadir imports:

```ts
import { getUploadsDir } from '../config/uploads';
import { readLegacyRefs, scanInventory } from '../attachments/inventory';
import { attachmentMetricKeys, attachmentMetrics, postKeys, registryMetrics } from '../attachments/metrics';
import { Budget, readBudget } from '../attachments/budget';
import { Decision, decisionsArgument, readDecisions, persistedDecisions, mergeDecisions, selectDecisions } from '../attachments/decisions';
```

Sustituir `type Value` por `type Value = number | 'no_medido' | 'no_aplicable_tabla_ausente';`. En `emptyReport`, sustituir el bucle de `deferredMetrics` por:

```ts
for (const key of [...attachmentMetricKeys,...postKeys]) metricas[key]='no_medido';
```

Quitar el import `deferredMetrics` de este fichero. Sustituir `encodeReport` completo por:

```ts
export function encodeReport(report:Report):string {
  const template=emptyReport();
  if(Object.keys(report).sort().join()!=='metricas,modo,resultado,version'||report.version!==1||report.modo!=='previo'||
    !['apto','bloqueado_datos','bloqueado_capacidad','incompleto'].includes(report.resultado)||
    Object.keys(report.metricas).join()!==Object.keys(template.metricas).join())throw new Error('informe_invalido');
  for(const [key,value] of Object.entries(report.metricas)){
    const absent=Object.prototype.hasOwnProperty.call(resetMetricTables,key)||postKeys.includes(key as typeof postKeys[number]);
    if(value!=='no_medido'&&!(absent&&value==='no_aplicable_tabla_ausente')&&
       !(typeof value==='number'&&Number.isSafeInteger(value)&&value>=0))throw new Error('informe_invalido');
  }
  return JSON.stringify(report);
}
```

Ampliar la firma de `inspectPreflight` después de `origins` con `attachments?: { root:string; budget:Budget|null; timeoutMs?:number; clock?:()=>number; decisions?:Decision[] }`. El modo sin ese argumento queda disponible solo para las pruebas anteriores del lector SQL: informa `incompleto` y `no_medido`, nunca certifica un inventario que no se hizo. Justo antes de `if (failed)` al final del `try`, insertar el bloque siguiente. Todas las consultas usan el mismo `q`, dentro de la misma transacción READ ONLY; el keepalive impide que el límite idle mate una decodificación admitida. El plazo predeterminado del lector SQL sigue siendo 30 s; el inventario permite un plazo explícito acotado y su agotamiento exige inventario incompleto, no omitir objetos. Sustituir `const deadline = Date.now() + 30000;` por:

```ts
const now=attachments?.clock??Date.now;
const timeout=attachments?.timeoutMs??30000;
if(!Number.isSafeInteger(timeout)||timeout<1000||timeout>3600000)throw new Error('limite_invalido');
const deadline=now()+timeout;
```

Sustituir el `30000` del `setTimeout` de cierre por `timeout`, y `Date.now() >= deadline` por `now() >= deadline`. No tocar el timeout SQL de 3 s ni el idle de 5 s. El bloque que se inserta en el `try` es:

```ts
if(attachments){
  let keepalive:ReturnType<typeof setInterval>|undefined;
  let phase:'db'|'disk'='db';
  try{
    const references=await readLegacyRefs({query:q} as unknown as ClientBase);
    const decisions=mergeDecisions(await persistedDecisions({query:q} as unknown as ClientBase),attachments.decisions||[]);
    keepalive=setInterval(()=>{void q('SELECT 1').catch(()=>{failed=true;});},1000);
    phase='disk';
    const inventory=await scanInventory(attachments.root,references,origins,()=>failed||now()>=deadline);
    const selection=selectDecisions(inventory,decisions);
    Object.assign(report.metricas,attachmentMetrics(inventory,attachments.budget,
      Number(report.metricas.usuarios),Number(report.metricas.grupos),selection));
    report.metricas.errores_decodificador=inventory.objects.filter(o=>!selection.approved.has(o.physicalId)&&o.inspection?.category==='limite_recursos').length;
    phase='db';
    Object.assign(report.metricas,await registryMetrics({query:q} as unknown as ClientBase,attachments.root,selection.approved));
  }catch{if(phase==='db')report.metricas.errores_bd=1;else report.metricas.errores_disco=1;}
  finally{if(keepalive)clearInterval(keepalive);}
}
```

Después del `finally` existente y antes de `return report`, insertar:

```ts
if(attachments){
  const m=report.metricas;
  const positive=(keys:string[])=>keys.some(k=>typeof m[k]==='number'&&Number(m[k])>0);
  const dataBlock=[
    'checksums_inesperados','objetos_ausentes','nombres_minusculas_clases','nombres_recortados_clases',
    'nombres_vacios','nombres_invalidos','correos_clases','correos_vacios','correos_invalidos',
    'concesiones_can_edit_nulo','concesiones_include_images_nulo','notas_estado_nulo','activas_con_fecha','papelera_sin_fecha',
    'grupos_rol_propietario_incorrecto','grupos_cero_owner','grupos_varios_owner','grupos_owner_ajeno',
    ...Object.keys(metricSql).filter(k=>/invalido|distinto|duplicados|ambiguos|sin_membresia|sin_propietario|varios_propietarios/.test(k)),
    'adjuntos_anomalias_sin_decidir','decisiones_parciales',
    'adjuntos_asociaciones_invalidas','adjuntos_activos_ausentes','adjuntos_publicables_sin_recodificar',
    'adjuntos_diferencias_cuota','adjuntos_historicos_pendientes',
  ];
  const budgetKeys=new Set(['presupuesto_bytes','bytes_margen_operativo','bytes_copia_mismo_dispositivo','capacidad_insuficiente']);
  const incomplete=positive(['errores_bd','errores_disco','errores_decodificador','lecturas_fallidas_sin_decidir'])||
    Object.entries(m).some(([key,value])=>value==='no_medido'&&!(m.presupuesto_configurado===0&&budgetKeys.has(key)));
  report.resultado=incomplete?'incompleto':positive(dataBlock)?'bloqueado_datos':
    m.presupuesto_configurado!==1||positive(['capacidad_insuficiente'])?'bloqueado_capacidad':'apto';
}
```

En la CLI, antes de `return inspectPreflight`, añadir `let budget:Budget|null=null; try { budget=readBudget(process.env); } catch { budget=null; }`; añadir `const decisions=await readDecisions(decisionsArgument(process.argv.slice(2)));` y pasar `{ root:getUploadsDir(), budget, decisions, timeoutMs: process.env.B_PREFLIGHT_SCAN_TIMEOUT_MS ? Number(process.env.B_PREFLIGHT_SCAN_TIMEOUT_MS) : 30000 }` como quinto argumento. La falta de presupuesto no impide medir el disco que Nix necesita para decidirlo: solo se excluyen del criterio de incompleto sus cuatro claves no medidas cuando `presupuesto_configurado===0`. La cuarentena decidida conserva los contadores brutos, bytes físicos, copias y margen; la decisión de aptitud consulta únicamente anomalías y lecturas sin resolver. El contador `adjuntos_anomalias_sin_decidir` cuenta categorías no nulas y destinos con exceso de referencias, no personas ni ids. Las decisiones parciales siguen bloqueando; una decisión nunca perdona un fallo global de BD, disco o un inventario incompleto. Sustituir el final de `runPreflight`, desde `const aggregateLine`, por:

```ts
const aggregateLine=encodeReport(report);
process.stdout.write(aggregateLine+'\n');
if(report.resultado==='apto')return 0;
console.error('preflight_incompleto');
return 2;
```

Se conserva ese literal por compatibilidad y por el scanner: el motivo exacto está en `resultado`, de vocabulario cerrado, sin log dinámico. No ampliar `safe`.

Adaptar sin borrar casos las dos pruebas anteriores: en `preflightB.test.ts` quitar el import de `deferredMetrics`, importar `attachmentMetricKeys, postKeys` y cambiar la lista esperada de claves a `[...Object.keys(metricSql), ...attachmentMetricKeys, ...postKeys]`; cambiar el predicado de valores iniciales a `v === 'no_medido'`. En el test PG «clasifica referencias sin abrir archivos…» sustituir únicamente `'pendiente_incremento_10'` por `'no_medido'`. Mantener la llamada de cuatro argumentos: esa guarda comprueba el lector sin acceso al volumen. Las pruebas nuevas de cinco argumentos acreditan el inventario real. No quitar métricas de reset heredado ni de digests.

- [ ] **Step 4: Verde.** Primero `(cd backend && npx jest --runInBand --runTestsByPath src/__tests__/attachmentMetrics.test.ts src/__tests__/preflightB.test.ts)`; después `(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/attachmentPreflight.test.ts src/__tests__/pg/preflightB.test.ts)`; esperado todas verdes, cuatro casos en la nueva suite unitaria y ocho en la nueva suite PG, doce en total. El preflight con señuelos solo emite contadores y categorías y deja intactos snapshot y volumen.

- [ ] **Step 5: Formato, tipos y aceptación.** Ejecutar uno por uno, sin paralelizar por el límite de 3 GiB:

```sh
(cd backend && npx prettier --write src/attachments/metrics.ts src/scripts/preflightB.ts src/scripts/preflightMetrics.ts src/__tests__/attachmentMetrics.test.ts src/__tests__/pg/attachmentPreflight.test.ts src/__tests__/preflightB.test.ts src/__tests__/pg/preflightB.test.ts)
(cd backend && npm run typecheck)
(cd frontend && npm run typecheck)
```

Esperado código 0. Después del commit, Claude construye el archivo del candidato y ejecuta el gate vigente una vez. Los comandos de comprobación completa, secuenciales, son `scripts/gate.sh backend`, después `scripts/gate.sh frontend`, después `scripts/e2e.sh`. Esperado todos los pasos obligatorios con código 0, backend 59/639, PG 19/220, frontend 37/226, Chromium 27 y tras-recrear 1, sin regresiones del hotfix ni de B8/B9. El job ARM de 10.2 también es obligatorio y debe corresponder al mismo hash revisado. No repetir estas suites sobre ese hash; volver a ejecutar en pleno sobre el merge final. Si hace falta corregir código, el resultado anterior queda asociado a su commit, no al nuevo.

`scripts/e2e.sh` ejecuta la suite completa, no admite filtros. B10 añade solo el spec de cambio de clave de 10.0; ningún test de navegador intenta activar inventario, backfill o nuevas rutas. Conservar `--network none` en todos los `docker run` del scanner de B9 y usarlo en cualquier contenedor nuevo que pueda correr durante Playwright. No tocar Caddy ni bajar cookies Secure. El job ARM corre separado y también usa `--network none` al ejecutar la prueba.

No se instala ni se mide producción en este turno. El plazo `B_PREFLIGHT_SCAN_TIMEOUT_MS`, entre 1000 y 3600000 ms, se fija después del censo sintético representativo: **se mide en el build**. Su valor predeterminado técnico es 30000 ms y no sustituye esa medición. Un agotamiento siempre cierra la conexión y da informe incompleto; no presentar un censo parcial como apto. El presupuesto, el margen y el coste de la copia en el mismo dispositivo requieren los valores que Nix fijará después del preflight. La revisión no recibe los registros que explican anomalías: permanecen locales.

- [ ] **Step 6: Commit.** `git add backend/src/attachments/metrics.ts backend/src/scripts/preflightB.ts backend/src/scripts/preflightMetrics.ts backend/src/__tests__/attachmentMetrics.test.ts backend/src/__tests__/pg/attachmentPreflight.test.ts backend/src/__tests__/preflightB.test.ts backend/src/__tests__/pg/preflightB.test.ts` y `git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(preflight): cuenta adjuntos y capacidad sin divulgar datos"`. Esperado commit con resultados dirigidos registrados; gate, e2e y ARM son condiciones de aceptación del candidato, seguidas de revisión de Claude y OK de Nix.


## Incremento 11. Medios autorizados y retirada de estáticos

**Base, rama y aceptación:** construir `lavado-b/11-medios` desde `lavado` cuando contenga el código de B10. El HEAD documental es `b84d0a69da70a1086b3bf436bcc6e4874f27681d`, que contiene su plan, no su implementación. Antes de construir, el coordinador compara los contratos enumerados debajo con B10 integrado y resuelve las diferencias. Ejecutar `git switch -c lavado-b/11-medios lavado`; esperado código 0 y B10 en la ascendencia. La entrada en lavado exige gate completo, `scripts/e2e.sh`, revisión de Claude y OK de Nix. Si lavado avanza, incorporarlo mediante merge y comprobar el merge final. Producción espera a B12 y al corte único después de B, decisión `a5_single_deployment_2026_12_16`; nunca desplegar este estado intermedio.

**Goal:** implementar las rutas y descriptores de 3.5, validar la cookie que B8 ya emite, consultar sesión y autorización actual antes de abrir cualquier archivo, renovar mediante B7 y retirar estáticos y compatibilidad histórica. La emisión en login/refresh y el borrado en logout ya existen: son guardas verdes, no trabajo nuevo atribuido a B11.

**Consumes de B10:** `007_registro_adjuntos.sql`; `attachments(id,object_key,scope_id,uploader_id,bytes,format,width,height,state,canonical_ready,created_at,updated_at)`; `attachment_scopes(id,kind,user_id,group_id)`; `note_attachments(note_id,attachment_id,position)`, `group_note_attachments(note_id,attachment_id,position)` y `profile_attachments(user_id,attachment_id,position)`; estados `reserved`, `pending`, `active`, `quarantine`, `deletion_pending`, `deleted`; clave UUID inmutable y destino `UPLOADS_DIR/objects/<object_key>`, sin extensión; asociaciones y ámbitos protegidos por FKs y triggers; relleno reanudable que deja `pending` con `canonical_ready=false`. Ni `attachment_inventory.paths`, ni `attachment_legacy_refs.raw_ref`, ni los tres campos históricos autorizan lecturas. El preflight de B10 y su job `adjuntos-arm64` siguen vigentes. No reinterpretar referencias históricas en HTTP.

**Consumes de A, B7 y B8:** `getUploadsDir`, runner y `schema_migrations`, `testDb`, Node 24, Vitest/JSDOM con `mockReset: true`, gate y HTTPS de `e2e/Caddyfile`. La aplicación está en `backend/src/app.ts`; `index.ts` únicamente la arranca y no necesita edición. Consumir `mint`, `sessionClock`, `auth_sessions`, `auth_version`, `setSessionCookies`, `clearSessionCookies`, `tokenStore`, `sessionLifecycle`, `createSessionCoordinator` y sus exclusión, plazo, conflicto y cancelación. No modificar Caddy ni crear otro POST de renovación.

**Migración:** B11 no tiene migración. 007 ya almacena asociación, clave, formato, dimensiones, atribución y estados; 006 ya almacena sesión, versión y revocación. Ningún permiso nuevo requiere persistencia. No reservar 008 ni modificar 004 a 007. B12 confirmará con el coordinador el siguiente número para reservas y cola.

**Límite entre incrementos:** B11 sirve únicamente `active AND canonical_ready`, y previsualiza `pending AND canonical_ready` propio durante las primeras 24 horas, con pertenencia vigente si su ámbito es de grupo. El relleno de B10 no satisface esa condición. B12 produce los canónicos, reservas, expiración materializada, recodificación histórica, altas/bajas de asociaciones y worker; B13 cambia propiedad y baja; B14 añade invitaciones pendientes; B15 completa límites, CSP del documento, recursos locales y corte/recuperación. Hoy una fila en `group_members` significa miembro activo; una invitación histórica o una búsqueda nunca cuenta. No introducir una tabla ficticia de invitaciones. B11 conserva el sandbox y CSP de impresión, probados en Chromium, sin anticipar la CSP definitiva de B15.

**Estado intermedio deliberado:** hasta B12, cerrar antes de multipart las tres subidas antiguas con 409 `MEDIA_PIPELINE_PENDING`; no producir una URL que no pueda autorizarse ni activar originales para conservar una prueba antigua. Los tests de subida anteriores conservan sus casos y pasan a comprobar este cierre y la lectura de fixtures canónicos registrados. B12 restablece el recorrido completo de subida mediante su pipeline y sustituye ese 409. No añadir una ruta de fixtures a la API. Los canónicos de prueba se generan exclusivamente en bases/volúmenes sintéticos.

**Ejecución y evidencia:** no ejecutar estos comandos al redactar. En construcción, un comando de comprobación cada vez dentro de 3 GiB; `--runInBand` en Jest, un worker en Vitest. Rojos y verdes corresponden a árboles diferentes y se registran con el commit; no repetir una batería en un commit sin cambios. Claude usa el resultado registrado y ejecuta el gate completo del merge final una sola vez. No instalar nada en este turno. No añadir logs ni ampliar `safe` en `logSinks.test.ts`: todo error público es una categoría cerrada, nunca `error.message`, path, nombre, id o cookie. Cada prueba de disco crea y elimina su directorio temporal; PostgreSQL real para estados, permisos, revocación y carreras. El reloj se inyecta. Los resultados siguientes son expectativas, no ejecuciones acreditadas. La receta del gate completo se ejecuta una sola vez al final; las comprobaciones dirigidas de cada tarea se registran con su commit.

| Al terminar | backend test:ci | test:pg | frontend Vitest | Chromium + tras-recrear |
| --- | --- | --- | --- | --- |
| Base integrada de B10 | 59/639 | 19/220 | 38/228 | 27 + 1 |
| 11.1 | 59/639 | 20/230 | 38/228 | 27 + 1 |
| 11.2 | 60/649 | 21/255 | 38/228 | 27 + 1 |
| 11.3 | 61/655 | 22/260 | 38/228 | 27 + 1 |
| 11.4 | 61/655 | 22/260 | 40/244 | 27 + 1 |
| 11.5 | 61/655 | 22/260 | 40/244 | 35 + 1 |

Los cambios de expectativas de contratos retirados no reducen casos ni eliminan pruebas del hotfix. Los comandos dirigidos no acreditan el total, que corresponde al gate. Si B10 integrado difiere del recuento esperado, trasladar estos deltas a su resultado registrado y documentarlo antes de construir, sin borrar casos para ajustar cifras.

### Task 11.1: Validar el propósito de medios y comprobar la sesión vigente

**Files:** modificar `backend/src/services/sessionCredentials.ts`, `backend/src/app.ts`; crear `backend/src/media/session.ts`, `backend/src/routes/media.ts`, `backend/src/__tests__/pg/mediaSession.test.ts`.

**Interfaces:** Consumes: firma HS256, issuer y audiencia de B8, cookie `media_token`, sesión y versión persistidas, reloj inyectable. Produces: `MediaClaims`, `checkMediaSession`, `GET/HEAD /api/media/session`, 204 válido, 401 `MEDIA_RENEW` exclusivamente por cookie ausente o vencida con sesión vigente, 401 `MEDIA_CLOSED` por firma/propósito/revocación y 503 `MEDIA_UNAVAILABLE` por fallo SQL. La cookie sigue siendo host-only, HttpOnly, Secure, SameSite=Strict, Path=/api/media, sin Domain, cinco minutos y nunca más allá de expires_at de la sesión. Nunca emite cookies desde GET/HEAD. Delta: test:pg +1 suite/+10 casos; demás contadores sin cambio.

- [ ] **Step 1: Pruebas.** Crear `mediaSession.test.ts` completo:

```ts
import request from 'supertest';
import { openSharingFixture, seedSharing, SharingFixture } from '../helpers/sharingFixture';
let f: SharingFixture, s: Awaited<ReturnType<typeof seedSharing>>;
let now: Date, cookie: string;
let credentials: typeof import('../../services/sessionCredentials');
beforeAll(async () => { f = await openSharingFixture(); credentials = await import('../../services/sessionCredentials'); });
beforeEach(async () => {
  s = await seedSharing(f);
  now = new Date('2030-01-01T00:00:00Z');
  jest.spyOn(credentials.sessionClock, 'now').mockImplementation(() => now);
  await f.db.pool.query('UPDATE auth_sessions SET created_at=$1,expires_at=$2', [
    new Date(now.getTime()-3600000),new Date(now.getTime()+518400000),
  ]);
  const row = (await f.db.pool.query('SELECT * FROM auth_sessions WHERE user_id=$1', [s.ids.Owner])).rows[0];
  cookie = 'media_token=' + credentials.mint(row, now, 'media');
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => f.close());
it.each(['get', 'head'] as const)('sesión válida por %s no renueva ni cachea', async method => {
  const r = await request(f.app)[method]('/api/media/session').set('Cookie', cookie);
  expect(r.status).toBe(204);
  expect(r.headers['set-cookie']).toBeUndefined();
  expect(r.headers.etag).toBeUndefined();
  expect(r.headers['cache-control']).toBe('private, no-store');
});
it('cookie ausente pide renovación común', async () => {
  const r = await request(f.app).get('/api/media/session');
  expect(r.status).toBe(401); expect(r.body.code).toBe('MEDIA_RENEW');
});
it.each(['access', 'opaque', 'altered'] as const)('rechaza credencial %s', async kind => {
  const value = kind === 'access' ? s.headers.Owner.Authorization.slice(7)
    : kind === 'opaque' ? credentials.opaque() : cookie.slice(12) + 'x';
  const r = await request(f.app).get('/api/media/session').set('Cookie', 'media_token='+value);
  expect(r.status).toBe(401); expect(r.body.code).toBe('MEDIA_CLOSED');
});
it('vence exactamente a los cinco minutos', async () => {
  now = new Date(now.getTime()+300000);
  const r = await request(f.app).get('/api/media/session').set('Cookie', cookie);
  expect(r.status).toBe(401); expect(r.body.code).toBe('MEDIA_RENEW');
});
it('revocación confirmada prevalece incluso sobre cookie vencida', async () => {
  await f.db.pool.query('UPDATE auth_sessions SET revoked_at=$1', [now]);
  now = new Date(now.getTime()+300000);
  const r = await request(f.app).get('/api/media/session').set('Cookie', cookie);
  expect(r.status).toBe(401); expect(r.body.code).toBe('MEDIA_CLOSED');
});
it('sesión vencida y cambio de auth_version cierran medios', async () => {
  await f.db.pool.query('UPDATE users SET auth_version=auth_version+1 WHERE id=$1', [s.ids.Owner]);
  expect((await request(f.app).get('/api/media/session').set('Cookie', cookie)).status).toBe(401);
  await f.db.pool.query('UPDATE users SET auth_version=auth_version-1 WHERE id=$1', [s.ids.Owner]);
  const row=(await f.db.pool.query('SELECT expires_at FROM auth_sessions WHERE user_id=$1',[s.ids.Owner])).rows[0];
  now=new Date(row.expires_at.getTime()+1);
  const r=await request(f.app).get('/api/media/session').set('Cookie',cookie);
  expect(r.status).toBe(401);expect(r.body.code).toBe('MEDIA_CLOSED');
});
it('la caída SQL cierra con categoría y sin cookies', async () => {
  await f.db.pool.query('ALTER TABLE auth_sessions RENAME TO media_sessions_offline');
  try {
    const r = await request(f.app).get('/api/media/session').set('Cookie', cookie);
    expect(r.status).toBe(503); expect(r.body).toEqual({code:'MEDIA_UNAVAILABLE'});
    expect(r.headers['set-cookie']).toBeUndefined();
  } finally { await f.db.pool.query('ALTER TABLE media_sessions_offline RENAME TO auth_sessions'); }
});
```

- [ ] **Step 2: Rojo.** `(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/mediaSession.test.ts)`; esperado diez fallos por 404, antes de añadir la ruta. Los tests existentes de `sessionCredentials.test.ts` y `pg/sessionHttp.test.ts` sobre emisión, cinco minutos, límite de sesión, rotación y logout son guardas ya verdes en B8; conservarlas sin cambiar atributos.

- [ ] **Step 3: Implementación.** Añadir a `sessionCredentials.ts` sin cambiar `mint`, `readAccess` ni las cookies:

```ts
export interface MediaClaims { id: string; sid: string; ver: number; exp: number; purpose: 'media' }
export function readMedia(token: string): MediaClaims {
  const p = jwt.verify(token, process.env.JWT_SECRET!, {
    algorithms:['HS256'], issuer:'olympus-scribe', audience:'olympus-media', ignoreExpiration:true,
  });
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (typeof p === 'string' || p.purpose !== 'media' || !uuid.test(p.id) || !uuid.test(p.sid)
      || !Number.isSafeInteger(p.ver) || p.ver < 1 || !Number.isSafeInteger(p.exp)
      || !Number.isSafeInteger(p.iat) || p.exp! <= p.iat! || p.exp! - p.iat! > 300) {
    throw new Error('MEDIA_CLOSED');
  }
  return {id:p.id, sid:p.sid, ver:p.ver, exp:p.exp!, purpose:'media'};
}
```

Crear `media/session.ts`. Verificar primero firma y sesión, después vencimiento de la cookie; `ignoreExpiration` no habilita servir un token vencido.

```ts
import { RequestHandler, Response } from 'express';
import { Pool } from 'pg';
import { pool } from '../database';
import { readMedia, sessionClock } from '../services/sessionCredentials';
export function mediaHeaders(res: Response): void {
  res.set({ 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff',
    'Cross-Origin-Resource-Policy':'same-origin', 'Accept-Ranges':'none' });
  res.removeHeader('ETag'); res.removeHeader('Last-Modified');
}
export function mediaFailure(res: Response, status: number, code: string): void {
  res.status(status).type('application/json').end(JSON.stringify({code}));
}
export function checkMediaSession(db: Pool = pool, clock: () => Date = () => sessionClock.now()): RequestHandler {
  return async (req, res, next) => {
    mediaHeaders(res);
    if (!req.cookies?.media_token) { mediaFailure(res,401,'MEDIA_RENEW'); return; }
    let claims;
    try { claims=readMedia(req.cookies.media_token); }
    catch { mediaFailure(res,401,'MEDIA_CLOSED'); return; }
    try {
      const now=clock();
      const r=await db.query(`SELECT u.id FROM auth_sessions s JOIN users u ON u.id=s.user_id
        WHERE s.id=$1 AND s.user_id=$2 AND s.auth_version=$3 AND u.auth_version=$3
        AND s.revoked_at IS NULL AND s.expires_at>$4`,[claims.sid,claims.id,claims.ver,now]);
      if (!r.rowCount) { mediaFailure(res,401,'MEDIA_CLOSED'); return; }
      if (claims.exp*1000<=now.getTime()) { mediaFailure(res,401,'MEDIA_RENEW'); return; }
      res.locals.media=claims;
      next();
    } catch { mediaFailure(res,503,'MEDIA_UNAVAILABLE'); }
  };
}
```

Crear `routes/media.ts` y montar después de `cookieParser()` y antes de las rutas ordinarias con `import mediaRoutes from './routes/media';` y `app.use('/api/media', mediaRoutes);`. No usar `authenticateToken` para medios.

```ts
import { Router } from 'express';
import { checkMediaSession } from '../media/session';
const router=Router();
router.use(checkMediaSession());
router.get('/session', (_req,res) => { res.status(204).end(); });
export default router;
```

- [ ] **Step 4: Verde.** Repetir el comando de Step 2 en el árbol cambiado; esperado 1 suite/10 casos PASS, cero cookies de renovación en GET/HEAD. En el gate se conservan también `sessionCredentials`, `sessionHttp`, `auth.routes`, `auth.controller`, las carreras de refresh y logout y el reset de B9.
- [ ] **Step 5: Formato y tipos.** Ejecutar sucesivamente `(cd backend && npx prettier --write src/services/sessionCredentials.ts src/media/session.ts src/routes/media.ts src/app.ts src/__tests__/pg/mediaSession.test.ts)` y `(cd backend && npm run typecheck)`; ambos rc 0, sin diagnósticos. No ejecutar en paralelo.
- [ ] **Step 6: Commit.** `git add backend/src/services/sessionCredentials.ts backend/src/media/session.ts backend/src/routes/media.ts backend/src/app.ts backend/src/__tests__/pg/mediaSession.test.ts` y `git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(medios): valida cookie y sesión vigente"`; esperado un commit con esos archivos y el resultado dirigido registrado.

### Task 11.2: Autorizar contexto y asociación antes de abrir el canónico

Nota de construcción: los snippets de archivos y rutas requieren llaves explícitas para cumplir la regla `curly` del lint vigente. Se incorporan sin cambiar su comportamiento.

**Files:** crear `backend/src/media/registry.ts`, `backend/src/media/files.ts`, `backend/src/__tests__/helpers/mediaFixture.ts`, `backend/src/__tests__/mediaFiles.test.ts`, `backend/src/__tests__/pg/mediaAuthorization.test.ts`; modificar `backend/src/routes/media.ts`.

**Interfaces:** Consumes: registro 007, permisos B6, sesiones B8, raíz A2. Produces: `visibleAttachments(db,userId,kind,contextId,now)`, descriptores sin clave física, cuatro rutas de contenido, apertura anclada a descriptores de directorio y respuestas sin caché. Delta: test:ci +1/+10, test:pg +1/+25. Una respuesta ya iniciada no se puede retirar; una revocación confirmada impide la siguiente recuperación. No mantener permisos cacheados ni una transacción SQL durante la transmisión.

- [ ] **Step 1: Pruebas.** Crear el helper `mediaFixture.ts`, compartido exclusivamente por tests PG:

```ts
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';
import { openSharingFixture, seedSharing } from './sharingFixture';
export const syntheticPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mM4ISeHFTEMLQkAkL9BAc9woTwAAAAASUVORK5CYII=','base64');
export async function mediaFixture() {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'b11-media-'));
  const previous=process.env.UPLOADS_DIR; process.env.UPLOADS_DIR=root;
  const f=await openSharingFixture();
  const s=await seedSharing(f);
  const credentials=await import('../../services/sessionCredentials');
  let now=new Date('2030-01-01T00:00:00Z');
  const spy=jest.spyOn(credentials.sessionClock,'now').mockImplementation(()=>now);
  await f.db.pool.query('UPDATE auth_sessions SET created_at=$1,expires_at=$2',[
    new Date(now.getTime()-3600000),new Date(now.getTime()+518400000),
  ]);
  const cookies:Record<string,string>={};
  for(const [name,id] of Object.entries(s.ids)) {
    const row=(await f.db.pool.query('SELECT * FROM auth_sessions WHERE user_id=$1',[id])).rows[0];
    cookies[name]='media_token='+credentials.mint(row,now,'media');
    s.headers[name].Authorization='Bearer '+credentials.mint(row,now,'access');
  }
  const group=(await f.db.pool.query("INSERT INTO user_groups(name,owner_id) VALUES('Grupo sintético',$1) RETURNING id",[s.ids.Owner])).rows[0].id;
  for(const name of ['Owner','Reader']) await f.db.pool.query('INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,$3)',[group,s.ids[name],name==='Owner'?'owner':'member']);
  const groupNote=(await f.db.pool.query("INSERT INTO group_notes(title,content,user_id,group_id) VALUES('Sintética','Texto',$1,$2) RETURNING id",[s.ids.Owner,group])).rows[0].id;
  const personal=(await f.db.pool.query("INSERT INTO attachment_scopes(kind,user_id) VALUES('personal',$1) RETURNING id",[s.ids.Owner])).rows[0].id;
  const grouped=(await f.db.pool.query("INSERT INTO attachment_scopes(kind,group_id) VALUES('group',$1) RETURNING id",[group])).rows[0].id;
  await fs.mkdir(path.join(root,'objects'));
  async function object(scope:string,state='active',ready=true,uploader=s.ids.Owner) {
    const id=randomUUID(),key=randomUUID();
    await f.db.pool.query(`INSERT INTO attachments(id,object_key,scope_id,uploader_id,bytes,format,width,height,state,canonical_ready,created_at,updated_at)
      VALUES($1,$2,$3,$4,$5,'png',8,8,$6,$7,$8,$8)`,[id,key,scope,uploader,syntheticPng.length,state,ready,now]);
    await fs.writeFile(path.join(root,'objects',key),syntheticPng);
    return {id,key};
  }
  const note=await object(personal), groupedImage=await object(grouped), pending=await object(personal,'pending'), groupPending=await object(grouped,'pending');
  await f.db.pool.query('INSERT INTO note_attachments VALUES($1,$2,0)',[s.note,note.id]);
  await f.db.pool.query('INSERT INTO profile_attachments VALUES($1,$2,0)',[s.ids.Owner,note.id]);
  await f.db.pool.query('INSERT INTO group_note_attachments VALUES($1,$2,0)',[groupNote,groupedImage.id]);
  await f.db.pool.query('UPDATE shared_notes SET include_images=true WHERE note_id=$1',[s.note]);
  const urls={ note:`/api/media/notes/${s.note}/attachments/${note.id}`,
    group:`/api/media/group-notes/${groupNote}/attachments/${groupedImage.id}`,
    profile:`/api/media/profiles/${s.ids.Owner}/attachments/${note.id}`,
    pending:`/api/media/pending/${pending.id}/attachments/${pending.id}`,
    groupPending:`/api/media/pending/${groupPending.id}/attachments/${groupPending.id}` };
  return {...f,...s,root,cookies,group,groupNote,noteImage:note,pending,groupPending,urls,object,personal,
    now:()=>now, advance:(ms:number)=>{now=new Date(now.getTime()+ms);},
    close:async()=>{spy.mockRestore();await f.close();await fs.rm(root,{recursive:true,force:true});
      if(previous===undefined)delete process.env.UPLOADS_DIR;else process.env.UPLOADS_DIR=previous;}};
}
export type MediaFixture=Awaited<ReturnType<typeof mediaFixture>>;
```

Crear `mediaFiles.test.ts` (diez casos); no simular `fs.open`:

```ts
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { openCanonical } from '../media/files';
let root:string,sandbox:string;
const key='11111111-1111-4111-8111-111111111111';
beforeEach(async()=>{sandbox=await fs.mkdtemp(path.join(os.tmpdir(),'b11-file-'));root=path.join(sandbox,'uploads');await fs.mkdir(path.join(root,'objects'),{recursive:true});});
afterEach(()=>fs.rm(sandbox,{recursive:true,force:true}));
it.each(['../outside','/etc/passwd','objects/'+key,key+'/a','%2e%2e'])('rechaza clave %s',async value=>{
  await expect(openCanonical(root,value)).rejects.toThrow();
});
it('abre solo un archivo regular por clave',async()=>{
  await fs.writeFile(path.join(root,'objects',key),'synthetic');
  const handle=await openCanonical(root,key);try{expect((await handle.readFile()).toString()).toBe('synthetic');}finally{await handle.close();}
});
it('no sigue symlink de objeto hacia fuera',async()=>{
  await fs.writeFile(path.join(sandbox,'outside'),'private');
  await fs.symlink(path.join(sandbox,'outside'),path.join(root,'objects',key));
  await expect(openCanonical(root,key)).rejects.toThrow();
});
it('no sigue symlink del directorio objects',async()=>{
  await fs.mkdir(path.join(sandbox,'external'));await fs.writeFile(path.join(sandbox,'external',key),'private');
  await fs.rmdir(path.join(root,'objects'));await fs.symlink(path.join(sandbox,'external'),path.join(root,'objects'));
  await expect(openCanonical(root,key)).rejects.toThrow();
});
it('rechaza directorios y hardlinks',async()=>{
  await fs.mkdir(path.join(root,'objects',key));await expect(openCanonical(root,key)).rejects.toThrow();
  await fs.rmdir(path.join(root,'objects',key));await fs.writeFile(path.join(sandbox,'outside'),'private');
  await fs.link(path.join(sandbox,'outside'),path.join(root,'objects',key));await expect(openCanonical(root,key)).rejects.toThrow();
});
it('rechaza raíz enlazada y archivo ausente',async()=>{
  await expect(openCanonical(root,key)).rejects.toThrow();
  await fs.writeFile(path.join(root,'objects',key),'synthetic');
  const handle=await openCanonical(root,key);try{expect((await handle.readFile()).toString()).toBe('synthetic');}finally{await handle.close();}
  const alias=path.join(sandbox,'alias');await fs.symlink(root,alias);
  await expect(openCanonical(alias,key)).rejects.toThrow();
});
```

Crear `pg/mediaAuthorization.test.ts` completo. Las mutaciones son SQL real; las tres pruebas de método también demuestran que un archivo inexistente no transforma una denegación en error de disco.

```ts
import request from 'supertest';
import fs from 'fs/promises';
import path from 'path';
import { mediaFixture, MediaFixture, syntheticPng } from '../helpers/mediaFixture';
let f:MediaFixture;
beforeEach(async()=>{f=await mediaFixture();});
afterEach(()=>f.close());
const get=(url:string,who='Owner')=>request(f.app).get(url).set('Cookie',f.cookies[who]);
it.each(['get','head','conditional'] as const)('%s autoriza antes del disco y del rango',async method=>{
  await fs.unlink(path.join(f.root,'objects',f.noteImage.key));
  const files=await import('../../media/files');const opened=jest.spyOn(files,'openCanonical');
  const send=(who:string)=>{
    const r=method==='head'?request(f.app).head(f.urls.note):request(f.app).get(f.urls.note);
    return r.set('Cookie',f.cookies[who]).set('If-None-Match','*').set('Range','bytes=0-1');
  };
  expect((await send('Stranger')).status).toBe(404);
  expect((await send('Owner')).status).toBe(416);
  expect((await request(f.app).get(f.urls.note).set('Range','bytes=0-1')).status).toBe(401);
  expect(opened).not.toHaveBeenCalled();opened.mockRestore();
});
it.each(['note','group','profile','pending','groupPending'] as const)('propietario lee %s',async kind=>{
  const r=await get(f.urls[kind]);expect(r.status).toBe(200);expect(r.body).toEqual(syntheticPng);
  expect(r.headers).toMatchObject({'cache-control':'private, no-store','content-type':'image/png','x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin'});
  expect(r.headers.etag).toBeUndefined();expect(r.headers['last-modified']).toBeUndefined();
});
it('HEAD y condicionales válidos nunca producen 304 ni Set-Cookie',async()=>{
  for(const method of ['get','head'] as const){
    const r=await request(f.app)[method](f.urls.note).set('Cookie',f.cookies.Owner)
      .set('If-None-Match','*').set('If-Modified-Since','Fri, 01 Jan 2100 00:00:00 GMT');
    expect(r.status).toBe(200);expect(r.headers['set-cookie']).toBeUndefined();
    if(method==='head')expect(r.headers['content-length']).toBe(String(syntheticPng.length));
  }
});
it.each(['Stranger','Revoked'])('deniega ajeno o revocado %s',async who=>{expect((await get(f.urls.note,who)).status).toBe(404);});
it('concesión sin imágenes no habilita el adjunto',async()=>{
  expect((await get(f.urls.note,'Reader')).status).toBe(200);
  await f.db.pool.query('UPDATE shared_notes SET include_images=false WHERE shared_with_id=$1',[f.ids.Reader]);
  expect((await get(f.urls.note,'Reader')).status).toBe(404);
});
it('papelera queda visible solo al propietario',async()=>{
  expect((await get(f.urls.note,'Reader')).status).toBe(200);
  await f.db.pool.query('UPDATE notes SET is_deleted=true,deleted_at=$2 WHERE id=$1',[f.note,f.now()]);
  expect((await get(f.urls.note)).status).toBe(200);expect((await get(f.urls.note,'Reader')).status).toBe(404);
});
it('expulsión retira grupo aunque el lector sea autor',async()=>{
  await f.db.pool.query('UPDATE group_notes SET user_id=$1 WHERE id=$2',[f.ids.Reader,f.groupNote]);
  expect((await get(f.urls.group,'Reader')).status).toBe(200);
  await f.db.pool.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2',[f.group,f.ids.Reader]);
  expect((await get(f.urls.group,'Reader')).status).toBe(404);
});
it('cambiar contexto o id no reutiliza la asociación',async()=>{
  expect((await get(f.urls.note.replace(f.note,f.groupNote))).status).toBe(404);
  expect((await get(f.urls.note.replace(f.noteImage.id,f.pending.id))).status).toBe(404);
  const scope=(await f.db.pool.query("INSERT INTO attachment_scopes(kind,user_id) VALUES('personal',$1) RETURNING id",[f.ids.Stranger])).rows[0].id;
  const foreign=await f.object(scope,'active',true,f.ids.Stranger);
  await f.db.pool.query('INSERT INTO profile_attachments VALUES($1,$2,0)',[f.ids.Stranger,foreign.id]);
  const foreignUrl=`/api/media/profiles/${f.ids.Stranger}/attachments/${foreign.id}`;
  expect((await get(foreignUrl,'Stranger')).status).toBe(200);expect((await get(foreignUrl)).status).toBe(404);
  expect((await get(f.urls.note.replace(f.noteImage.id,foreign.id))).status).toBe(404);
});
it('perfil requiere colaboración actual en cualquiera de los dos sentidos',async()=>{
  expect((await get(f.urls.profile,'Editor')).status).toBe(200);
  await f.db.pool.query('DELETE FROM shared_notes WHERE shared_with_id=$1',[f.ids.Editor]);
  expect((await get(f.urls.profile,'Editor')).status).toBe(404);
  const n=(await f.db.pool.query("INSERT INTO notes(title,user_id) VALUES('Inversa',$1) RETURNING id",[f.ids.Editor])).rows[0].id;
  await f.db.pool.query('INSERT INTO shared_notes(note_id,owner_id,shared_with_id,can_edit,include_images) VALUES($1,$2,$3,false,false)',[n,f.ids.Editor,f.ids.Owner]);
  expect((await get(f.urls.profile,'Editor')).status).toBe(200);
});
it('perfil por grupo común pierde acceso al salir; búsqueda no concede',async()=>{
  await f.db.pool.query('DELETE FROM shared_notes WHERE shared_with_id=$1',[f.ids.Reader]);
  expect((await get(f.urls.profile,'Reader')).status).toBe(200);
  await f.db.pool.query('DELETE FROM group_members WHERE user_id=$1',[f.ids.Reader]);
  expect((await get(f.urls.profile,'Reader')).status).toBe(404);
  expect((await get(f.urls.profile,'Stranger')).status).toBe(404);
});
it('pendientes solo propios y con membresía actual',async()=>{
  expect((await get(f.urls.pending,'Reader')).status).toBe(404);
  await f.db.pool.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2',[f.group,f.ids.Owner]);
  expect((await get(f.urls.groupPending)).status).toBe(404);
});
it.each(['reserved','quarantine','deletion_pending','deleted'] as const)('estado %s nunca se sirve',async state=>{
  if(state==='reserved') {
    const a=await f.object(f.personal,state,false);
    expect((await get(`/api/media/pending/${a.id}/attachments/${a.id}`)).status).toBe(404);
  } else {
    await f.db.pool.query("UPDATE attachments SET state='deletion_pending' WHERE id=$1",[f.noteImage.id]);
    if(state==='deleted')await f.db.pool.query("UPDATE attachments SET state='deleted' WHERE id=$1",[f.noteImage.id]);
    if(state==='quarantine'){
      const a=await f.object(f.personal,state,false);
      expect((await get(`/api/media/pending/${a.id}/attachments/${a.id}`)).status).toBe(404);
    }
    expect((await get(f.urls.note)).status).toBe(404);
  }
});
it('cuarentena retira acceso a un adjunto que sigue asociado',async()=>{
  expect((await get(f.urls.note)).status).toBe(200);
  await f.db.pool.query("UPDATE attachments SET state='quarantine',updated_at=$2 WHERE id=$1",[f.noteImage.id,f.now()]);
  expect((await f.db.pool.query('SELECT attachment_id FROM note_attachments WHERE note_id=$1 AND attachment_id=$2',[f.note,f.noteImage.id])).rowCount).toBe(1);
  expect((await get(f.urls.note)).status).toBe(404);
});
it('pendiente sin canónico o vencido no se sirve',async()=>{
  await f.db.pool.query('UPDATE attachments SET canonical_ready=false WHERE id=$1',[f.pending.id]);
  expect((await get(f.urls.pending)).status).toBe(404);
  await f.db.pool.query('UPDATE attachments SET canonical_ready=true,created_at=$2 WHERE id=$1',[f.pending.id,new Date(f.now().getTime()-86400000)]);
  expect((await get(f.urls.pending)).status).toBe(404);
});
it('una revocación SQL concurrente confirmada impide la siguiente recuperación',async()=>{
  const c=await f.db.pool.connect();
  try {
    await c.query('BEGIN');await c.query('UPDATE auth_sessions SET revoked_at=$1 WHERE user_id=$2',[f.now(),f.ids.Owner]);
    expect((await get(f.urls.note)).status).toBe(200);
    await c.query('COMMIT');expect((await get(f.urls.note)).status).toBe(401);
  } finally {await c.query('ROLLBACK');c.release();}
});
```

- [ ] **Step 2: Rojo.** Ejecutar, en comandos separados, `(cd backend && npm test -- --runInBand --runTestsByPath src/__tests__/mediaFiles.test.ts)` y `(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/mediaAuthorization.test.ts)`; esperado módulo ausente y rutas 404, respectivamente. Son 10 y 25 casos; no convertir la transacción del último test en un mock.

- [ ] **Step 3: Implementación.** Crear `media/registry.ts`. El SQL comprueba también coherencia de ámbito, aunque 007 ya la protege. Perfil permite cualquier concesión activa, no exige `include_images` para el avatar del colaborador. En notas sí lo exige. `pending` usa como contexto su propio id opaco.

```ts
import { Pool } from 'pg';
export type MediaKind='notes'|'group-notes'|'profiles'|'pending';
export const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export interface MediaRow { id:string; object_key:string; bytes:string; format:'jpeg'|'png'|'webp'; width:number; height:number; position:number }
export interface MediaDescriptor { id:string; width:number; height:number; type:string; url:string }
const permission:Record<MediaKind,string>={
  notes:`JOIN note_attachments l ON l.attachment_id=a.id JOIN notes n ON n.id=l.note_id
    WHERE n.id=$2 AND a.state='active' AND s.kind='personal' AND s.user_id=n.user_id
    AND (n.user_id=$1 OR (NOT n.is_deleted AND EXISTS(SELECT 1 FROM shared_notes sn
      WHERE sn.note_id=n.id AND sn.shared_with_id=$1 AND sn.include_images IS TRUE)))`,
  'group-notes':`JOIN group_note_attachments l ON l.attachment_id=a.id JOIN group_notes n ON n.id=l.note_id
    WHERE n.id=$2 AND a.state='active' AND s.kind='group' AND s.group_id=n.group_id
    AND EXISTS(SELECT 1 FROM group_members m WHERE m.group_id=n.group_id AND m.user_id=$1)`,
  profiles:`JOIN profile_attachments l ON l.attachment_id=a.id
    WHERE l.user_id=$2 AND a.state='active' AND s.kind='personal' AND s.user_id=l.user_id
    AND (l.user_id=$1 OR EXISTS(SELECT 1 FROM shared_notes sn JOIN notes n ON n.id=sn.note_id
      WHERE NOT n.is_deleted AND ((n.user_id=$1 AND sn.shared_with_id=l.user_id)
        OR (n.user_id=l.user_id AND sn.shared_with_id=$1)))
      OR EXISTS(SELECT 1 FROM group_members x JOIN group_members y ON y.group_id=x.group_id
        WHERE x.user_id=$1 AND y.user_id=l.user_id))`,
  pending:`CROSS JOIN (SELECT 0 AS position) l WHERE a.id=$2 AND a.state='pending'
    AND a.uploader_id=$1 AND a.created_at>$3::timestamptz-interval '24 hours'
    AND ((s.kind='personal' AND s.user_id=$1) OR (s.kind='group' AND EXISTS(
      SELECT 1 FROM group_members m WHERE m.group_id=s.group_id AND m.user_id=$1)))`,
};
export async function visibleAttachments(db:Pool,user:string,kind:MediaKind,context:string,now:Date):Promise<MediaRow[]> {
  if(!uuid.test(user)||!uuid.test(context))return [];
  return (await db.query<MediaRow>(`SELECT a.id,a.object_key,a.bytes,a.format,a.width,a.height,l.position
    FROM attachments a JOIN attachment_scopes s ON s.id=a.scope_id ${permission[kind]}
    AND a.canonical_ready AND a.format IN ('jpeg','png','webp') AND a.width>0 AND a.height>0
    AND a.bytes BETWEEN 1 AND 10485760 AND $3::timestamptz IS NOT NULL
    ORDER BY l.position,a.id`,[user,context,now])).rows;
}
export function descriptor(kind:MediaKind,context:string,a:MediaRow):MediaDescriptor {
  return {id:a.id,width:a.width,height:a.height,type:'image/'+a.format,
    url:`/api/media/${kind}/${context}/attachments/${a.id}`};
}
```

Crear `media/files.ts`. Linux/Alpine y `/proc/self/fd` forman parte de la imagen de A; fallar cerrado si no están disponibles. Los dos directorios quedan anclados al descriptor abierto: renombrarlos o sustituirlos no redirige el `open` final. No usar `sendFile`, `express.static` ni concatenar un parámetro de la petición con la raíz.

```ts
import { constants } from 'fs';
import fs, { FileHandle } from 'fs/promises';
import { uuid } from './registry';
export async function openCanonical(root:string,key:string):Promise<FileHandle> {
  if(!uuid.test(key))throw new Error('MEDIA_NOT_FOUND');
  const directory=constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW;
  const base=await fs.open(root,directory);
  let objects:FileHandle|undefined, file:FileHandle|undefined;
  try {
    objects=await fs.open(`/proc/self/fd/${base.fd}/objects`,directory);
    file=await fs.open(`/proc/self/fd/${objects.fd}/${key}`,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
    const stat=await file.stat();
    if(!stat.isFile()||stat.nlink!==1||stat.size<1||stat.size>10485760)throw new Error('MEDIA_NOT_FOUND');
    return file;
  } catch {await file?.close();throw new Error('MEDIA_NOT_FOUND');}
  finally {await objects?.close();await base.close();}
}
```

En `routes/media.ts` añadir imports y, antes de `export default router`, las rutas. No pasar errores de disco al logger general.

```ts
import { pipeline } from 'stream/promises';
import { pool } from '../database';
import { sessionClock } from '../services/sessionCredentials';
import { getUploadsDir } from '../config/uploads';
import { mediaFailure } from '../media/session';
import { MediaKind, uuid, visibleAttachments } from '../media/registry';
import { openCanonical } from '../media/files';
for(const kind of ['notes','group-notes','profiles','pending'] as MediaKind[]) {
  router.get(`/${kind}/:contextId/attachments/:attachmentId`,async(req,res)=>{
    let file:Awaited<ReturnType<typeof openCanonical>>|undefined;
    try {
      if(!uuid.test(req.params.contextId)||!uuid.test(req.params.attachmentId)) {
        mediaFailure(res,404,'MEDIA_NOT_FOUND');return;
      }
      const rows=await visibleAttachments(pool,res.locals.media.id,kind,req.params.contextId,sessionClock.now());
      const a=rows.find(row=>row.id===req.params.attachmentId);
      if(!a){mediaFailure(res,404,'MEDIA_NOT_FOUND');return;}
      if(req.headers.range!==undefined){mediaFailure(res,416,'MEDIA_RANGE');return;}
      try{file=await openCanonical(getUploadsDir(),a.object_key);}
      catch{mediaFailure(res,404,'MEDIA_NOT_FOUND');return;}
      if((await file.stat()).size!==Number(a.bytes)){mediaFailure(res,404,'MEDIA_NOT_FOUND');return;}
      res.status(200).set({'Content-Type':'image/'+a.format,'Content-Length':a.bytes});
      if(req.method==='HEAD'){res.end();return;}
      // writeHead evita la conversión automática a 304 de res.send.
      res.writeHead(200);
      await pipeline(file.createReadStream({autoClose:false}),res);
    } catch {
      if(res.headersSent)res.destroy();else mediaFailure(res,503,'MEDIA_UNAVAILABLE');
    } finally {await file?.close().catch(()=>undefined);}
  });
}
```

Añadir después del bucle de rutas y antes de exportar el router: `router.use((_req,res)=>{mediaFailure(res,404,'MEDIA_NOT_FOUND');});`. Los errores de ruta bajo `/api/media` tampoco pasan por `res.json` ni generan ETag.

- [ ] **Step 4: Verde.** Ejecutar una vez cada comando de Step 2 sobre el cambio; esperado 10 PASS y 25 PASS. Para la carrera se permite completar la respuesta iniciada antes del COMMIT; la posterior debe ser 401. El resto de pruebas verifica revocación de concesión/membresía sin esperar una caché.
- [ ] **Step 5: Formato y tipos.** `(cd backend && npx prettier --write src/media src/routes/media.ts src/__tests__/helpers/mediaFixture.ts src/__tests__/mediaFiles.test.ts src/__tests__/pg/mediaAuthorization.test.ts)`; después `(cd backend && npm run typecheck)`; esperado rc 0 en ambos.
- [ ] **Step 6: Commit.** `git add backend/src/media backend/src/routes/media.ts backend/src/__tests__/helpers/mediaFixture.ts backend/src/__tests__/mediaFiles.test.ts backend/src/__tests__/pg/mediaAuthorization.test.ts` y `git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(medios): autoriza asociaciones y abre canónicos privados"`; esperado commit con los deltas indicados.

### Task 11.3: Proyectar descriptores y cerrar todas las entradas históricas

Nota de construcción: `mediaBoundary.test.ts` necesita el doble de `../database` para importar `createApp` sin configuración PostgreSQL. Los snippets de proyección también requieren llaves explícitas para cumplir `curly`. Sus comprobaciones de frontera no consultan SQL; los permisos se verifican en las suites PG. La base frontend integrada es 38/228 por la guarda `reloginRoutes` de B10; el total esperado de B11 es 40/244.

**Files:** crear `backend/src/media/responses.ts`, `backend/src/__tests__/mediaBoundary.test.ts`, `backend/src/__tests__/pg/mediaDescriptors.test.ts`; modificar `backend/src/app.ts`, `backend/src/validation/schemas/note.schema.ts`, `operations.schema.ts`, `backend/src/__tests__/app.uploads.test.ts`, `operations.schema.test.ts`, `validation.test.ts`, `backend/src/__tests__/pg/app.test.ts`, `backend/src/__tests__/pg/sharingApi.test.ts`, `backend/src/__tests__/writeContracts.routes.test.ts`, `frontend/nginx.conf`. Los builders históricos de `urlHelpers.ts` quedan únicamente detrás de writers inaccesibles y del inventario local; B12 los retira al sustituir esos writers. Ninguna ruta HTTP admite sus resultados ni los devuelve al cliente.

**Interfaces:** Consumes: `visibleAttachments`, usuario autenticado de cada controlador y respuestas JSON existentes. Produces: `attachments: MediaDescriptor[]`, `profile_attachment: MediaDescriptor|null`, `images` y `profile_image` derivados exclusivamente de esos descriptores. Los dos últimos son campos de presentación para los componentes existentes, nunca entradas de autorización ni asociaciones de escritura. Sin clave física, origen absoluto ni referencia antigua. Delta: test:ci +1/+6, test:pg +1/+5; conservan su número todos los casos modificados.

- [ ] **Step 1: Pruebas.** Crear `mediaBoundary.test.ts`:

```ts
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { createApp } from '../app';
import { createNoteSchema } from '../validation/schemas/note.schema';
import { groupNoteCreateBody } from '../validation/schemas/operations.schema';
jest.mock('../database',()=>({pool:{query:jest.fn()}}));
const aliases=['/uploads/a.png','/note-images/a.png','/profile-images/a.png','/group-note-images/a.png','/api/uploads/a.png','/api/note-images/a.png'];
it.each(['get','head'] as const)('los alias no sirven ni HTML por %s',async method=>{
  const app=createApp();
  for(const url of aliases){const r=await request(app)[method](url);expect(r.status).toBe(404);expect(r.headers['content-type']||'').not.toContain('text/html');}
});
it('los esquemas no conservan compatibilidad de rutas',()=>{
  for(const value of [...aliases,'https://localhost/uploads/a.png']){
    expect(createNoteSchema.safeParse({title:'T',images:[value]}).success).toBe(false);
    expect(groupNoteCreateBody.safeParse({title:'T',images:[value]}).success).toBe(false);
  }
});
it('Express no monta archivos estáticos',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../app.ts'),'utf8');
  expect(source).not.toMatch(/express\.static\s*\(/);
});
it('nginx excluye los alias antes del fallback',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../../../frontend/nginx.conf'),'utf8');
  expect(source).toContain('uploads|note-images|profile-images|group-note-images');
  expect(source).toContain('location /api/media');
  expect(source).not.toMatch(/alias\s+.*uploads/);
});
it('monta medios y no habilita subidas anteriores al pipeline',async()=>{
  const app=createApp();
  for(const url of ['/api/notes/upload-image','/api/account/upload-profile-image','/api/user-groups/11111111-1111-4111-8111-111111111111/notes/upload-image']){
    const r=await request(app).post(url).set('X-Requested-With','XMLHttpRequest');
    expect(r.status).toBe(409);expect(r.body).toEqual({code:'MEDIA_PIPELINE_PENDING'});
  }
});
```

Crear `pg/mediaDescriptors.test.ts`:

```ts
import request from 'supertest';
import { mediaFixture, MediaFixture } from '../helpers/mediaFixture';
let f:MediaFixture;
beforeEach(async()=>{f=await mediaFixture();});
afterEach(()=>f.close());
it('nota devuelve descriptor completo, relativo y sin clave',async()=>{
  const r=await request(f.app).get('/api/notes').set(f.headers.Owner);
  expect(r.status).toBe(200);
  const n=r.body.notes.find((row:{id:string})=>row.id===f.note);
  expect(n.attachments).toEqual([{id:f.noteImage.id,width:8,height:8,type:'image/png',url:f.urls.note}]);
  expect(n.images).toEqual([f.urls.note]);
  expect(JSON.stringify(r.body)).not.toContain(f.noteImage.key);
  expect(JSON.stringify(r.body)).not.toContain('/uploads/');
});
it('compartidas sin permiso de imágenes no proyectan adjuntos',async()=>{
  await f.db.pool.query('UPDATE shared_notes SET include_images=false WHERE shared_with_id=$1',[f.ids.Reader]);
  const r=await request(f.app).get('/api/notes/shared-notes').set(f.headers.Reader);
  expect(r.status).toBe(200);expect(r.body.sharedNotes[0].attachments).toEqual([]);
});
it('grupo y perfil usan el contexto de la asociación',async()=>{
  const r=await request(f.app).get(`/api/user-groups/${f.group}/notes`).set(f.headers.Reader);
  expect(r.body.notes[0].attachments[0].url).toBe(f.urls.group);
  const members=await request(f.app).get(`/api/user-groups/${f.group}/members`).set(f.headers.Reader);
  expect(members.body.members.find((m:{user_id:string})=>m.user_id===f.ids.Owner).profile_attachment.url).toBe(f.urls.profile);
});
it('un path histórico no crea asociación ni descriptor',async()=>{
  await f.db.pool.query('DELETE FROM note_attachments WHERE note_id=$1',[f.note]);
  const r=await request(f.app).get('/api/notes').set(f.headers.Owner);
  const n=r.body.notes.find((row:{id:string})=>row.id===f.note);
  expect(n.attachments).toEqual([]);expect(n.images).toEqual([]);
});
it('retirar la asociación confirmado invalida una URL ya entregada',async()=>{
  const c=await f.db.pool.connect();
  try {
    await c.query('BEGIN');await c.query('DELETE FROM note_attachments WHERE note_id=$1',[f.note]);
    expect((await request(f.app).get(f.urls.note).set('Cookie',f.cookies.Owner)).status).toBe(200);
    await c.query('COMMIT');
    expect((await request(f.app).get(f.urls.note).set('Cookie',f.cookies.Owner)).status).toBe(404);
  } finally {await c.query('ROLLBACK');c.release();}
});
```

Actualizar los tres casos de `app.uploads.test.ts` conservando sus nombres. Sustituir su `beforeAll/afterAll` de disco por `beforeEach/afterEach` con los mismos cuerpos, de modo que cada caso tenga raíz propia. Reemplazar sus cuerpos, en orden, por estos tres bloques; el mock de autenticación existente permanece. Se conserva la prueba de las tres fronteras, ahora cerradas antes de escribir:

```ts
// Caso de nota.
const res=await request(app).post('/api/notes/upload-image').set(H).attach('image',PNG,{filename:'a.png',contentType:'image/png'});
expect(res.status).toBe(409);expect(fs.readdirSync(root)).toEqual([]);
expect((await request(app).get('/uploads/note-images/a.png')).status).toBe(404);
expect((await request(app).get('/note-images/a.png')).status).toBe(404);
```

```ts
// Caso de perfil.
fs.mkdirSync(path.join(root,'profile-images'));
fs.writeFileSync(path.join(root,'profile-images','profile-old.png'),PNG);
const res=await request(app).post('/api/account/upload-profile-image').set(H).attach('image',PNG,{filename:'b.png',contentType:'image/png'});
expect(res.status).toBe(409);expect(fs.readdirSync(path.join(root,'profile-images'))).toEqual(['profile-old.png']);
expect((await request(app).get('/uploads/profile-images/profile-old.png')).status).toBe(404);
```

```ts
// Caso de grupo.
const res=await request(app).post('/api/user-groups/11111111-1111-4111-8111-111111111111/notes/upload-image').set(H).attach('image',PNG,{filename:'c.png',contentType:'image/png'});
expect(res.status).toBe(409);expect(fs.readdirSync(root)).toEqual([]);
expect((await request(app).get('/uploads/group-note-images/c.png')).status).toBe(404);
```

En `validation.test.ts`, el caso `should accept note with images array (URLs)` conserva nombre y payload, y cambia la expectativa `success` a `false`: su nombre histórico queda documentado como guarda de retirada. En `operations.schema.test.ts`, el caso que construye `getGroupNoteImageUrl('persistida.png')` conserva nombre y añade estas expectativas en sustitución de sus dos `.parse(...)`; conservar el rechazo de origen ajeno:

```ts
expect(s.groupNoteCreateBody.safeParse({title:'Nota',images:[image]}).success).toBe(false);
expect(s.groupNoteUpdateBody.safeParse({images:[image]}).success).toBe(false);
```

En `pg/app.test.ts`, conservar los cuatro casos. En el caso de sustitución de perfil, reemplazar el cuerpo por:

```ts
const {auth,id}=await signUp('luis_pg');
expect((await uploadProfileImage(auth)).status).toBe(409);
expect(await profileImage(id)).toEqual({stored:null,onDisk:false});
expect((await uploadProfileImage(auth)).status).toBe(409);
expect(await profileImage(id)).toEqual({stored:null,onDisk:false});
```

En el caso de baja, sustituir únicamente la preparación `uploadProfileImage` y la expectativa `image.onDisk` por el fixture privado siguiente; el resto de aserciones de contraseña, revocación y baja permanece. Es un original sintético, sin registro, que representa el estado previo al corte; no se prueba aquí el borrado del registro futuro de B13:

```ts
const legacy='/uploads/profile-images/profile-synthetic.png';
fs.mkdirSync(path.join(uploads,'profile-images'),{recursive:true});
fs.writeFileSync(path.join(uploads,'profile-images','profile-synthetic.png'),PNG);
await db.pool.query('UPDATE users SET profile_image=$1 WHERE id=$2',[legacy,id]);
const image=await profileImage(id);expect(image.onDisk).toBe(true);
```

En `writeContracts.routes.test.ts`, conservar el caso `la imagen guardada por el contrato sigue llegando a unlink al borrar la nota`. El original ya guardado se prepara en el doble como `let storedImages: string[] = [image];`. La nueva petición POST con esa URL debe ser rechazada: sustituir `expect(created.status).toBe(201);` por `expect(created.status).toBe(400);`. Mantener la expectativa del array anterior y las aserciones posteriores de DELETE/unlink: retirar la compatibilidad de escritura no borra el original histórico ni falsea la prueba de su limpieza existente.

En `pg/sharingApi.test.ts`, añadir `'attachments'` a la lista cerrada de claves de la proyección; conservar el resto y comprobar `expect(row.attachments).toEqual([]);`. Sustituir `expect(edited.body.note.images).toEqual(['/uploads/note-images/privada.png']);` por:

```ts
expect(edited.body.note.images).toEqual([]);
expect(edited.body.note.attachments).toEqual([]);
```

Ese fixture tiene un path histórico sin asociación 007; el permiso `include_images` no lo convierte en canónico. Los cinco casos nuevos PG prueban el caso positivo con registro. No reducir ni renombrar casos.

- [ ] **Step 2: Rojo.** Ejecutar sucesivamente `(cd backend && npm test -- --runInBand --runTestsByPath src/__tests__/mediaBoundary.test.ts src/__tests__/app.uploads.test.ts src/__tests__/validation.test.ts src/__tests__/operations.schema.test.ts src/__tests__/writeContracts.routes.test.ts)` y `(cd backend && npm run test:pg -- --runTestsByPath src/__tests__/pg/mediaDescriptors.test.ts src/__tests__/pg/app.test.ts src/__tests__/pg/sharingApi.test.ts)`; esperado fallo en aliases 200, aceptación de referencias antiguas y ausencia de `attachments`. Las aserciones de contraseña, login y baja siguen verdes antes del cambio.

- [ ] **Step 3: Implementación.** Crear `media/responses.ts`. La proyección se instala una vez en la frontera HTTP; los controladores conservan sus proyecciones de datos personales. No confiar en campos recibidos por el cliente: `body` es la respuesta ya construida y el actor viene de autenticación. La excepción de login usa exclusivamente el usuario autenticado de su respuesta exitosa. Ni register ni búsqueda conceden acceso de perfil.

El coste de consultas por fila de `mediaResponses` **se mide en el build**, con recuento de consultas y latencia de listas sintéticas grandes. Si el recuento es elevado, agrupar por contexto al construir, manteniendo la autorización actual y sin cachear permisos. Esta revisión no cambia el diseño.

```ts
import { RequestHandler } from 'express';
import { pool } from '../database';
import { sessionClock } from '../services/sessionCredentials';
import { descriptor, MediaKind, visibleAttachments, uuid } from './registry';
import { mediaFailure } from './session';
async function project(value:unknown,actor:string|undefined):Promise<unknown> {
  if(Array.isArray(value))return Promise.all(value.map(v=>project(v,actor)));
  if(!value||typeof value!=='object'||value instanceof Date)return value;
  const row=value as Record<string,unknown>;
  const out:Record<string,unknown>={};
  for(const [key,item] of Object.entries(row)) {
    if(!['images','profile_image','attachments','profile_attachment'].includes(key))out[key]=await project(item,actor);
  }
  if('images' in row) {
    const kind:MediaKind=typeof row.group_id==='string'?'group-notes':'notes';
    const id=typeof row.id==='string'?row.id:'';
    const rows=actor&&uuid.test(id)?await visibleAttachments(pool,actor,kind,id,sessionClock.now()):[];
    const attachments=rows.map(a=>descriptor(kind,id,a));
    out.attachments=attachments;out.images=attachments.map(a=>a.url);
  }
  if('profile_image' in row) {
    const id=String(('role' in row && 'user_id' in row)?row.user_id:row.id||'');
    const rows=actor&&uuid.test(id)?await visibleAttachments(pool,actor,'profiles',id,sessionClock.now()):[];
    const attachment=rows[0]?descriptor('profiles',id,rows[0]):null;
    out.profile_attachment=attachment;out.profile_image=attachment?.url??null;
  }
  return out;
}
export const mediaResponses:RequestHandler=(req,res,next)=>{
  const send=res.json.bind(res);
  res.json=(body:unknown)=>{
    res.json=send;
    if(res.statusCode>=400)return send(body);
    let actor=req.user?.id;
    if(req.originalUrl==='/api/auth/login'&&res.statusCode===200&&body&&typeof body==='object') {
      const login=body as {token?:unknown;user?:{id?:string}};
      if(typeof login.token==='string')actor=login.user?.id;
    }
    void project(body,actor).then(result=>{if(!res.destroyed)send(result);})
      .catch(()=>{if(!res.headersSent)mediaFailure(res,503,'MEDIA_UNAVAILABLE');else res.destroy();});
    return res;
  };
  next();
};
```

En `app.ts`, eliminar el import de `path`, `getUploadsDir`, `uploadsLimiter`, el bloque con las dos llamadas `express.static` y el middleware de errores montado en `/uploads`. Mantener `generalApiLimiter`. Añadir el import `mediaResponses` y estos bloques: el de alias antes de cualquier router; el de cierre después de CSRF y antes de `mediaResponses` y los routers ordinarios. No mover salud ni alterar límites de A.

```ts
app.use(/^\/(?:api\/)?(?:uploads|note-images|profile-images|group-note-images)(?:\/|$)/i,(_req,res)=>{
  res.set('Cache-Control','private, no-store').status(404).end();
});
```

```ts
app.post([
  '/api/notes/upload-image',
  '/api/account/upload-profile-image',
  '/api/user-groups/:id/notes/upload-image',
],(_req,res)=>{res.status(409).type('application/json').end(JSON.stringify({code:'MEDIA_PIPELINE_PENDING'}));});
app.use('/api',mediaResponses);
```

En `note.schema.ts`, sustituir el símbolo completo `imagesSchema`; en `operations.schema.ts`, eliminar el import de helpers URL y sustituir los símbolos completos `image` e `images` por la segunda línea. `[]` sigue permitido para crear notas de texto; ningún string se convierte en asociación. B12 sustituye esta entrada por ids, no por URLs.

```ts
const imagesSchema=z.array(z.never()).max(0).optional();
```

```ts
const images=z.array(z.never()).max(0);
```

En `frontend/nginx.conf`, insertar antes de `location /`. No montar el volumen de uploads en nginx ni habilitar caché para medios. Caddy conserva su configuración y reenvía `/api/media` al backend; el acceso directo a nginx también queda cerrado:

```nginx
    location ~* ^/(?:api/)?(?:uploads|note-images|profile-images|group-note-images)(?:/|$) {
        add_header Cache-Control "private, no-store" always;
        include /etc/nginx/security-headers.conf;
        return 404;
    }
    location /api/media {
        add_header Cache-Control "private, no-store" always;
        include /etc/nginx/security-headers.conf;
        return 404;
    }
```

Inventariar por contenido durante la implementación con `rg -n 'express\.static|sendFile|sendfile|alias |/uploads|/note-images|/profile-images|/group-note-images|replace\(.*/api' backend/src frontend/nginx.conf frontend/src`. Esperado: ningún mount ni fallback servible; referencias antiguas solo en denegaciones, tests, inventario y writers cerrados. No buscar solamente nombres de archivos. Las normalizaciones frontend restantes se retiran en 11.4. No considerar `e2e/Caddyfile` un alias servible: solo reenvía a la denegación del backend.

- [ ] **Step 4: Verde.** Ejecutar una vez cada comando de Step 2 con el cambio; esperado rc 0, seis casos nuevos unitarios y cinco PG verdes, sin pérdida de casos anteriores. El nuevo contrato de subida se comprobará también desde navegador en 11.5.
- [ ] **Step 5: Formato y tipos.** `(cd backend && npx prettier --write src/media/responses.ts src/app.ts src/validation/schemas/note.schema.ts src/validation/schemas/operations.schema.ts src/__tests__/mediaBoundary.test.ts src/__tests__/app.uploads.test.ts src/__tests__/operations.schema.test.ts src/__tests__/validation.test.ts src/__tests__/pg/mediaDescriptors.test.ts src/__tests__/pg/app.test.ts src/__tests__/pg/sharingApi.test.ts src/__tests__/writeContracts.routes.test.ts)`; después `(cd backend && npm run typecheck)`; esperado rc 0. nginx no tiene parser de Prettier; su sintaxis se valida al construir/arrancar la imagen en el e2e, sin agregar un comando con fallo tolerado.
- [ ] **Step 6: Commit.** `git add backend/src/media/responses.ts backend/src/app.ts backend/src/validation/schemas backend/src/__tests__/mediaBoundary.test.ts backend/src/__tests__/app.uploads.test.ts backend/src/__tests__/operations.schema.test.ts backend/src/__tests__/validation.test.ts backend/src/__tests__/pg/mediaDescriptors.test.ts backend/src/__tests__/pg/app.test.ts backend/src/__tests__/pg/sharingApi.test.ts backend/src/__tests__/writeContracts.routes.test.ts frontend/nginx.conf` y `git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(medios): publica descriptores y retira accesos estáticos"`; esperado un commit con esos cambios.

### Task 11.4: Consumir rutas relativas y compartir la recuperación con B7

Nota de construcción: el símbolo actual es `accountService.updateUserProfileImage`. En ajustes, un 409 de subida conserva la imagen anterior: no se cambian sus flags de carga/error por el fallo de la nueva subida. Se conserva `closeSession` y `navigate` dentro del mismo `startTransition` de B10. `useImageLoader` deriva `userId` para declarar la dependencia exacta del efecto y satisfacer `exhaustive-deps`. `PrivateImage` remonta su contenido al cambiar URL/cuenta/época: el snippet original quedaba sin `src` al recibir otra URL después de una denegación. El caso existente de denegación incluye la sustitución y carga posterior, sin renombre ni incremento de casos.

**Files:** crear `frontend/src/services/mediaRecovery.ts`, `frontend/src/utils/mediaDescriptor.ts`, `frontend/src/utils/loadMediaImage.ts`, `frontend/src/components/PrivateImage.tsx`, `frontend/src/services/__tests__/mediaRecovery.test.ts`, `frontend/src/components/__tests__/mediaRendering.test.tsx`; modificar `services/auth.ts`, `services/api.ts`, `services/sessionCoordinator.ts`, `services/sessionLifecycle.ts`, `services/accountService.ts`, `hooks/useImageLoader.ts`, `hooks/useProfileImage.ts`, `utils/imageHelpers.ts`, `utils/printDocument.ts`, `components/Notes/NoteImage.tsx`, `components/UserGroups/GroupNotes.tsx`, `GroupOfMembersList.tsx`, `components/Layout/Header.tsx`, `pages/Trash.tsx`, `pages/settings.tsx`, `hooks/__tests__/privateMedia.test.tsx`, `utils/__tests__/printDocument.test.ts`, `utils/__tests__/exportHelpers.test.ts`, `components/__tests__/sharedPermissions.test.tsx`, `services/__tests__/sessionCoordinator.test.ts`.

**Interfaces:** Consumes: `attachments` y `profile_attachment` de 11.3, época y cierre de B7, su único coordinador de refresh, CSP/sandbox de B3. Produces: parser cerrado de URL relativa, montaje tras bootstrap, una comprobación compartida de sesión por tanda de errores, cero renovación por 404 con sesión válida, una sola repetición de cada imagen tras renovación y cancelación de impresión/cargas. Delta: Vitest +2 archivos/+16 casos; el resto no cambia. Toda implementación de `vi.fn` se fija en `beforeEach` o en el caso, incluso con `mockReset: true`.

- [ ] **Step 1: Pruebas.** Crear `services/__tests__/mediaRecovery.test.ts` (ocho casos):

```ts
import { beforeEach, expect, it, vi } from 'vitest';
import { createMediaRecovery } from '../mediaRecovery';
let code:string,revision:string,epoch:number;
const check=vi.fn(),refresh=vi.fn();
let recover:ReturnType<typeof createMediaRecovery>;
beforeEach(()=>{
  code='VALID';revision='v1';epoch=1;
  check.mockImplementation(async()=>code);
  refresh.mockImplementation(async()=>{revision='v2';});
  recover=createMediaRecovery({check,refresh,revision:()=>revision,epoch:()=>epoch});
});
it('sesión válida no renueva por permiso denegado',async()=>{expect(await recover()).toBe(false);expect(check).toHaveBeenCalledTimes(1);expect(refresh).not.toHaveBeenCalled();});
it.each(['MISSING','EXPIRED'])('%s renueva por el coordinador',async value=>{
  code=value;expect(await recover()).toBe(true);expect(refresh).toHaveBeenCalledWith('v1');
});
it('revocada no renueva',async()=>{code='CLOSED';expect(await recover()).toBe(false);expect(refresh).not.toHaveBeenCalled();});
it('503 no inicia refresh',async()=>{code='UNAVAILABLE';expect(await recover()).toBe(false);expect(refresh).not.toHaveBeenCalled();});
it('errores simultáneos comparten comprobación y renovación',async()=>{
  code='EXPIRED';expect(await Promise.all([recover(),recover(),recover()])).toEqual([true,true,true]);
  expect(check).toHaveBeenCalledTimes(1);expect(refresh).toHaveBeenCalledTimes(1);
});
it('cambio de cuenta invalida respuesta tardía',async()=>{
  check.mockImplementation(async()=>{epoch=2;return 'EXPIRED';});
  expect(await recover()).toBe(false);expect(refresh).not.toHaveBeenCalled();
});
it('fallo de renovación no produce otro ciclo',async()=>{
  code='EXPIRED';refresh.mockRejectedValue(new Error('sintetico'));
  expect(await recover()).toBe(false);expect(refresh).toHaveBeenCalledTimes(1);
});
```

Crear `components/__tests__/mediaRendering.test.tsx` (seis casos):

```tsx
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { PrivateImage } from '../PrivateImage';
import { useAuth } from '../../contexts/AuthContext';
import { recoverMedia } from '../../services/mediaRecovery';
import { tokenStore } from '../../services/tokenStore';
import { exportAsPDF } from '../../utils/exportHelpers';
vi.mock('../../contexts/AuthContext',()=>({useAuth:vi.fn()}));
vi.mock('../../services/mediaRecovery',()=>({recoverMedia:vi.fn()}));
const url='/api/media/notes/11111111-1111-4111-8111-111111111111/attachments/22222222-2222-4222-8222-222222222222';
let loading:boolean;
beforeEach(()=>{
  tokenStore.clear();tokenStore.set('synthetic-access');loading=false;
  vi.mocked(useAuth).mockImplementation(()=>({loading,user:{id:'u'},isAuthenticated:true}) as ReturnType<typeof useAuth>);
  vi.mocked(recoverMedia).mockResolvedValue(false);
});
it('no monta imagen antes del arranque',()=>{
  loading=true;const r=render(<PrivateImage src={url} alt="Privada"/>);
  expect(screen.queryByAltText('Privada')).toBeNull();loading=false;r.rerender(<PrivateImage src={url} alt="Privada"/>);
  expect(screen.getByAltText('Privada')).toHaveAttribute('src',url);
});
it('rechaza origen absoluto, query y path histórico',()=>{
  for(const src of ['https://otro.test/a.png',url+'?x=1','/uploads/a.png']){
    const r=render(<PrivateImage src={src} alt="Privada"/>);expect(screen.queryByAltText('Privada')).toBeNull();r.unmount();
  }
});
it('marca loaded solo al completar el archivo',async()=>{
  render(<PrivateImage src={url} alt="Privada" className="note-image"/>);
  fireEvent.load(screen.getByAltText('Privada'));await waitFor(()=>expect(screen.getByAltText('Privada')).toHaveClass('loaded'));
});
it('permiso denegado consulta una vez y muestra error',async()=>{
  render(<PrivateImage src={url} alt="Privada"/>);fireEvent.error(screen.getByAltText('Privada'));
  await screen.findByText('Imagen no disponible');expect(recoverMedia).toHaveBeenCalledTimes(1);
});
it('tras renovar reintenta una sola vez',async()=>{
  vi.mocked(recoverMedia).mockResolvedValue(true);render(<PrivateImage src={url} alt="Privada"/>);
  const image=screen.getByAltText('Privada');fireEvent.error(image);
  await waitFor(()=>expect(recoverMedia).toHaveBeenCalledTimes(1));
  await waitFor(()=>expect(image).toHaveAttribute('src',url));fireEvent.error(image);
  await screen.findByText('Imagen no disponible');expect(recoverMedia).toHaveBeenCalledTimes(1);
});
it('logout desmonta imagen y cancela impresión pendiente',async()=>{
  render(<PrivateImage src={url} alt="Privada"/>);
  const pending=exportAsPDF('Sintético','Texto',{images:[url]});
  const frame=document.querySelector('iframe')!;
  const print=vi.spyOn(frame.contentWindow!,'print').mockImplementation(()=>{});
  act(()=>tokenStore.clear());await pending;
  expect(screen.queryByAltText('Privada')).toBeNull();expect(document.querySelector('iframe')).toBeNull();expect(print).not.toHaveBeenCalled();
});
```

Añadir estos dos casos a `services/__tests__/sessionCoordinator.test.ts`, usando su fixture, imports y temporizadores existentes. Demuestran el riesgo que no cubre un doble de `authService`: un acceso todavía válido de otra pestaña no prueba que exista cookie de medios.

```ts
it('medios no acepta un vuelo ordinario terminado solo con token peer',async()=>{
  const f=fixture();let revision='one';const peer=vi.fn<NonNullable<RefreshPorts['peer']>>();
  peer.mockResolvedValue('peer-access');
  f.request.mockImplementation(async()=>{revision='two';return 'fresh-access';});
  const c=createSessionCoordinator({...f,peer,cookieVersion:()=>revision});
  const ordinary=c.refresh(),media=c.refresh(null,'one');
  await expect(ordinary).resolves.toBe('peer-access');
  await expect(media).resolves.toBe('fresh-access');expect(f.request).toHaveBeenCalledTimes(1);
});
it('medios bajo el lock aprovecha cookies renovadas por la otra pestaña',async()=>{
  const f=fixture();let revision='one';const peer=vi.fn<NonNullable<RefreshPorts['peer']>>();
  peer.mockResolvedValue('fresh-peer');
  const c=createSessionCoordinator({...f,peer,cookieVersion:()=>revision,
    exclusive:async(_signal,work)=>{revision='two';return work();}});
  await expect(c.refresh(null,'one')).resolves.toBe('fresh-peer');expect(f.request).not.toHaveBeenCalled();
});
```

- [ ] **Step 2: Rojo.** `(cd frontend && npx vitest run src/services/__tests__/mediaRecovery.test.ts src/components/__tests__/mediaRendering.test.tsx src/services/__tests__/sessionCoordinator.test.ts --maxWorkers=1)`; esperado imports ausentes; las aserciones fijan además montaje previo, recuperación y cierre, sin añadir esqueletos ni mocks de producción. Las guardas de B7 sobre impresión/logout ya están verdes y conservan sus nombres.

- [ ] **Step 3: Implementación.** Crear `utils/mediaDescriptor.ts`. Una URL no contiene clave física, query, fragmento, porcentaje, origen absoluto ni sustituciones de `/api`:

```ts
const id='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const route=new RegExp(`^/api/media/(?:notes|group-notes|profiles|pending)/${id}/attachments/${id}$`,'i');
export function mediaPath(value:unknown):string {
  if(typeof value!=='string'||!route.test(value))throw new Error('Imagen no permitida');
  return value;
}
export function descriptorUrl(value:unknown):string {
  if(!value||typeof value!=='object')throw new Error('Imagen no permitida');
  const a=value as Record<string,unknown>,url=mediaPath(a.url);
  if(!['image/png','image/jpeg','image/webp'].includes(String(a.type))
    ||!Number.isInteger(a.width)||Number(a.width)<=0||!Number.isInteger(a.height)||Number(a.height)<=0
    ||typeof a.id!=='string'||!url.endsWith('/'+a.id))throw new Error('Imagen no permitida');
  return url;
}
export function acceptMedia(value:unknown):unknown {
  if(Array.isArray(value))return value.map(acceptMedia);
  if(!value||typeof value!=='object')return value;
  const row=value as Record<string,unknown>;
  const out=Object.fromEntries(Object.entries(row).map(([k,v])=>[k,acceptMedia(v)]));
  if('images' in row||'attachments' in row)out.images=Array.isArray(row.attachments)?row.attachments.flatMap(a=>{try{return [descriptorUrl(a)];}catch{return [];}}):[];
  if('profile_image' in row||'profile_attachment' in row){try{out.profile_image=descriptorUrl(row.profile_attachment);}catch{out.profile_image=null;}}
  return out;
}
```

En `api.ts` y en la instancia privada de `auth.ts`, importar `acceptMedia` y registrar inmediatamente después de `axios.create`:

```ts
api.interceptors.response.use(response=>{response.data=acceptMedia(response.data);return response;});
```

En el interceptor request de `api.ts`, antes de crear `controller`, retirar los campos de adjuntos de las escrituras antiguas de texto. Esta retirada no crea, borra ni asocia un objeto: B12 añadirá operaciones explícitas por id. La API sigue rechazando clientes antiguos que intenten enviar una ruta.

```ts
if(config.data && typeof config.data==='object' && !(config.data instanceof FormData)
    && /(?:^|\/)(?:notes|user-groups)(?:\/|$)/.test(config.url||'')) {
  const data={...config.data};delete data.images;delete data.attachments;config.data=data;
}
```

En `sessionLifecycle.ts` añadir metadato no autenticador y acceso público para B7; no almacenar credenciales:

```ts
const MEDIA_REVISION='olympus.session.media-revision';
export const mediaCookieRevision=():string=>localStorage.getItem(MEDIA_REVISION)||'initial';
export const markMediaCookies=():void=>localStorage.setItem(MEDIA_REVISION,crypto.randomUUID());
```

Extender `RefreshPorts` de `sessionCoordinator.ts` con `cookieVersion?: () => string`. Cambiar `return {` del coordinador por `const coordinator: { refresh(excluded?: string|null, cookieVersion?: string): Promise<string> } = {`, y al final devolver `coordinator`. Sustituir su firma y el comienzo hasta `const version` por:

```ts
refresh(excluded:string|null=ports.store.get(),cookieVersion?:string):Promise<string> {
  const epoch=ports.store.epoch();
  const needsCookie=()=>cookieVersion!==undefined&&ports.cookieVersion?.()===cookieVersion;
  const finish=(work:Promise<string>):Promise<string>=>cookieVersion===undefined?work:work.then(token=>{
    if(ports.store.epoch()!==epoch)throw sessionClosedError();
    return needsCookie()?coordinator.refresh(token,cookieVersion):token;
  });
  if(flight?.epoch===epoch)return finish(flight.promise);
  const version=ports.version?.();
```

Sustituir únicamente `const shared = await ports.peer?.(excluded, signal);` por `const shared = needsCookie() ? null : await ports.peer?.(excluded, signal);` y el último `return promise` por `return finish(promise)`. El resto, incluidos 409, plazo, exclusión y época, permanece. Si había un vuelo ordinario que terminó con un token de otra pestaña sin renovar cookies, se vuelve al mismo coordinador; no se crea otro transporte. Bajo el lock se vuelve a leer la revisión: dos pestañas que vieron la cookie vencida aprovechan la renovación ya confirmada por la primera. El cambio de revisión se publica solo después de recibir una respuesta de refresh válida; no se presume a partir de recibir un token de un peer.

En `auth.ts`, importar `mediaCookieRevision`, `markMediaCookies`, añadir `cookieVersion: mediaCookieRevision` a los puertos del coordinador y sustituir su `request` por:

```ts
request:async signal=>{
  const epoch=tokenStore.epoch(),version=sessionVersion();
  const response=await api.post<{token:string}>('/auth/refresh',{}, {signal});
  if(epoch!==tokenStore.epoch()||version!==sessionVersion())throw sessionClosedError();
  markMediaCookies();return response.data.token;
},
```

Añadir `markMediaCookies();` inmediatamente después de `beginSession();` en login. Añadir a `authService`:

```ts
refreshMediaCookies:(revision:string):Promise<string>=>{
  if(synchronizeSession())return Promise.reject(sessionClosedError());
  return refresh.refresh(tokenStore.get(),revision);
},
```

Crear `services/mediaRecovery.ts`; `fetch` se usa solo para comprobar la cookie, sin el interceptor 401 de Axios. El POST sigue siendo el de B7. Un fallo de imagen no cierra una cuenta por un 404:

```ts
import { authService } from './auth';
import { tokenStore } from './tokenStore';
import { mediaCookieRevision } from './sessionLifecycle';
interface Ports { check():Promise<string>;refresh(revision:string):Promise<unknown>;revision():string;epoch():number }
export function createMediaRecovery(ports:Ports) {
  let flight:{epoch:number;promise:Promise<boolean>}|undefined;
  return function recover():Promise<boolean> {
    const epoch=ports.epoch();if(flight?.epoch===epoch)return flight.promise;
    const revision=ports.revision();
    const promise=(async()=>{
      try {
        const code=await ports.check();if(epoch!==ports.epoch())return false;
        if(code!=='MISSING'&&code!=='EXPIRED')return false;
        await ports.refresh(revision);return epoch===ports.epoch();
      } catch{return false;}
    })().finally(()=>{if(flight?.promise===promise)flight=undefined;});
    flight={epoch,promise};return promise;
  };
}
export const recoverMedia=createMediaRecovery({
  revision:mediaCookieRevision,epoch:tokenStore.epoch,
  refresh:revision=>authService.refreshMediaCookies(revision),
  check:async()=>{
    const abort=new AbortController();const unsubscribe=tokenStore.subscribeClose(()=>abort.abort());
    const timer=setTimeout(()=>abort.abort(),5000);
    try {
      const r=await fetch('/api/media/session',{credentials:'same-origin',cache:'no-store',signal:abort.signal});
      if(r.status===204)return 'VALID';
      if(r.status!==401)return 'UNAVAILABLE';
      const body=await r.json();return body.code==='MEDIA_RENEW'?'EXPIRED':'CLOSED';
    } finally {clearTimeout(timer);unsubscribe();}
  },
});
```

Crear `utils/loadMediaImage.ts`. Tanto un timeout como un error final quedan resueltos; ningún callback tardío conserva una imagen tras logout. El presupuesto de repetición es local a la carga, no se reinicia al recibir su segundo error:

```ts
import { recoverMedia } from '../services/mediaRecovery';
import { tokenStore } from '../services/tokenStore';
import { mediaPath } from './mediaDescriptor';
import { trackPrivateImage } from './privateMedia';
export async function loadMediaImage(image:HTMLImageElement,value:string,signal:AbortSignal):Promise<boolean> {
  let url:string;try{url=mediaPath(value);}catch{return false;}
  const epoch=tokenStore.epoch(),abort=new AbortController();
  const stop=()=>abort.abort();signal.addEventListener('abort',stop,{once:true});
  const unsubscribe=tokenStore.subscribeClose(stop),dispose=trackPrivateImage(image);
  if(signal.aborted)abort.abort();
  const attempt=()=>new Promise<boolean>(resolve=>{
    let done=false;
    const finish=(ok:boolean)=>{if(done)return;done=true;clearTimeout(timer);image.onload=null;image.onerror=null;abort.signal.removeEventListener('abort',failed);if(!ok)image.removeAttribute('src');resolve(ok);};
    const failed=()=>finish(false);
    const timer=setTimeout(failed,10000);
    // waitForImage recibe img nuevas del iframe e instala handlers antes de src; no necesita image.complete.
    image.onload=()=>finish(true);image.onerror=failed;abort.signal.addEventListener('abort',failed,{once:true});
    if(abort.signal.aborted){failed();return;}image.src=url;
  });
  let ok=false;
  try {
    ok=await attempt();
    if(!ok&&!abort.signal.aborted&&epoch===tokenStore.epoch()&&await recoverMedia()
       &&!abort.signal.aborted&&epoch===tokenStore.epoch())ok=await attempt();
    return ok&&!abort.signal.aborted&&epoch===tokenStore.epoch();
  } finally {
    unsubscribe();signal.removeEventListener('abort',stop);
    if(!ok||abort.signal.aborted)dispose();
    else {signal.addEventListener('abort',dispose,{once:true});}
  }
}
```

Crear `components/PrivateImage.tsx`:

```tsx
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { tokenStore } from '../services/tokenStore';
import { mediaPath } from '../utils/mediaDescriptor';
import { loadMediaImage } from '../utils/loadMediaImage';
export function PrivateImage({src,alt,className,...props}:React.ImgHTMLAttributes<HTMLImageElement>) {
  const {user,loading}=useAuth();
  const epoch=useSyncExternalStore(tokenStore.subscribeClose,tokenStore.epoch);
  const ref=useRef<HTMLImageElement>(null);
  const [state,setState]=useState<'loading'|'loaded'|'error'>('loading');
  let url='';try{url=mediaPath(src);}catch{url='';}
  const ready=Boolean(user&&!loading&&tokenStore.get()&&url);
  useEffect(()=>{
    setState('loading');if(!ready||!ref.current)return;
    const abort=new AbortController();
    void loadMediaImage(ref.current,url,abort.signal).then(ok=>{if(!abort.signal.aborted)setState(ok?'loaded':'error');});
    return ()=>abort.abort();
  },[url,ready,epoch,user?.id]);
  if(!ready)return null;
  if(state==='error')return <span role="img" aria-label={alt}>Imagen no disponible</span>;
  return <img {...props} ref={ref} alt={alt} className={`${className||''} ${state==='loaded'?'loaded':''}`} />;
}
```

Sustituir `NoteImage.tsx` completo:

```tsx
import React from 'react';
import { PrivateImage } from '../PrivateImage';
interface NoteImageProps { imageUrl:string;index:number;onDelete?:()=>void }
const NoteImage:React.FC<NoteImageProps>=({imageUrl,index,onDelete})=>(
  <div className="note-image-container">
    <PrivateImage src={imageUrl} alt={`Imagen ${index+1}`} className="note-image" />
    {onDelete&&<button title="Eliminar imagen" className="delete-image-button" onClick={e=>{e.stopPropagation();onDelete();}}><i className="fas fa-times"/></button>}
  </div>
);
export default NoteImage;
```

En `GroupNotes.tsx`, `GroupOfMembersList.tsx`, `Trash.tsx`, `Header.tsx` y `settings.tsx`, sustituir únicamente las etiquetas `<img ... />` de contenido privado por `<PrivateImage ... />`, conservando props salvo `src`: notas/grupos/papelera usan `src={imageUrl}`, miembros `src={member.profile_image}`, cabecera/ajustes `src={profileImageUrl}`. Añadir el import relativo de `PrivateImage`. En cabecera y ajustes retirar los props `onLoad` y `onError` de esas imágenes: el componente gestiona la recuperación antes de mostrar error, sin que el callback anterior la desmonte prematuramente. Retirar imports y setters que queden sin uso. Conservar el `<img src="/sandalias_aladas.svg">` público.

En `components/__tests__/sharedPermissions.test.tsx`, sustituir el doble de `useImageLoader` por el de `PrivateImage`, conservando todos los casos y el botón de borrado explícito. Añadir `import { PrivateImage } from '../PrivateImage';`, eliminar `mockImage` y su configuración, y usar:

```tsx
vi.mock('../PrivateImage',()=>({PrivateImage:vi.fn()}));
// Dentro del beforeEach existente:
vi.mocked(PrivateImage).mockImplementation(({src,alt})=><img src={src} alt={alt}/>);
```

No introducir implementaciones de mocks a nivel de módulo. Los dobles existentes `mockGet`, `mockLeave` y `mockUpdate` se declaran con `vi.fn()` sin implementación y mantienen sus configuraciones de `beforeEach`; `mockImage` desaparece.

Sustituir `useImageLoader.ts` completo, conservando el contrato del hook para callers y tests anteriores:

```ts
import { useEffect,useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { tokenStore } from '../services/tokenStore';
import { loadMediaImage } from '../utils/loadMediaImage';
export const useImageLoader=(url:string)=>{
  const {user,loading}=useAuth();const [loaded,setLoaded]=useState(false),[error,setError]=useState(false);
  useEffect(()=>{
    setLoaded(false);setError(false);if(loading||!user||!tokenStore.get())return;
    const abort=new AbortController(),epoch=tokenStore.epoch();
    const unsubscribe=tokenStore.subscribeClose(()=>{abort.abort();setLoaded(false);setError(false);});
    void loadMediaImage(new Image(),url,abort.signal).then(ok=>{if(!abort.signal.aborted&&epoch===tokenStore.epoch()){setLoaded(ok);setError(!ok);}});
    return ()=>{unsubscribe();abort.abort();};
  },[url,loading,user?.id]);
  return {loaded,error};
};
```

En `useProfileImage.ts` conservar el cierre de B7 y sus setters. Después de `clear();` dentro de `loadImage`, insertar `if (!getFullImageUrl(path)) return;`, antes de crear `new Image`; el helper cerrado se define debajo. En el cuerpo de `loadImage`, sustituir desde `image.onload =` hasta `image.src = url;` por:

```ts
const url=getFullImageUrl(path);
if(!url){clear();return;}
const abort=new AbortController();
const tracked=dispose.current;
dispose.current=()=>{abort.abort();tracked?.();};
setProfileImageUrl(url);
void loadMediaImage(image,url,abort.signal).then(ok=>{
  if(valid()&&!abort.signal.aborted){setImageLoaded(ok);setImageError(!ok);}
});
```

Importar `loadMediaImage`. En `imageHelpers.ts`, sustituir solo `getFullImageUrl`, importando `mediaPath`:

```ts
export const getFullImageUrl=(url:string|undefined):string=>{try{return mediaPath(url);}catch{return '';}};
```

En `accountService.uploadProfileImage`, sustituir `return imageUrl.replace(\`${config.BASE_URL}/api\`, '');` por `return mediaPath(imageUrl);`, con import del parser. La operación recibe 409 hasta B12; no interpreta un nombre de archivo como URL.

En `printDocument.ts`, sustituir `imagePath` y `localImagePath` por `export const localImagePath=mediaPath;`, importando el parser; sustituir `waitForImage` completo por:

```ts
export const waitForImage=loadMediaImage;
```

Importar `loadMediaImage`. Mantener `buildPrintDocument`, sandbox, CSP y `exportHelpers` sin ampliar scripts, imágenes externas ni permisos del iframe. El documento se construye con DOM; las credenciales se envían automáticamente al mismo origen incluso desde el iframe sin scripts. `exportAsPDF` conserva la pregunta antes de imprimir con imágenes denegadas y la cancelación por evento de B7.

Actualizar los fixtures de `privateMedia.test.tsx`, `printDocument.test.ts` y `exportHelpers.test.ts` sin quitar casos: definir `const media=(n:string)=>'/api/media/notes/11111111-1111-4111-8111-111111111111/attachments/'+n.padStart(8,'0')+'-1111-4111-8111-111111111111';`; sustituir los paths positivos de `a`, `uno`, `pendiente`, `dos`, `b`, `c` por `media('1')`, `media('1')`, `media('2')`, `media('3')`, `media('2')`, `media('3')`, respectivamente. Conservar intactos los paths negativos de impresión. En `privateMedia`, el perfil de `uno/dos` usa `media(id==='uno'?'1':'3')`, la última expectativa usa `toBe(media('3'))`, y su `beforeEach` instala `tokenStore.set('synthetic-access')` después de `clear()`. Los callbacks antiguos siguen anulados al cerrar. En el test de `waitForImage` con temporizadores, configurar `vi.mock('../../services/mediaRecovery',()=>({recoverMedia:vi.fn()}))` y `vi.mocked(recoverMedia).mockResolvedValue(false)` dentro del caso; importar `recoverMedia`. Tras `vi.advanceTimersByTime(10000)` usar `await vi.runAllTimersAsync()` para resolver las microtareas de comprobación. Estos cambios mantienen los 38 archivos/228 casos de la base integrada.

La compatibilidad de rutas de B3 y B4 queda retirada, no ampliada con un alternativo. `rg -n 'replace\(.*/api|/uploads/|/note-images/' frontend/src --glob '!**/__tests__/**'` debe quedar sin constructores de URL privada; el regex defensivo de `privateMedia.ts` que retira src históricos al cerrar puede permanecer, pues nunca sirve ni monta esos paths.

- [ ] **Step 4: Verde.** `(cd frontend && npx vitest run src/services/__tests__/mediaRecovery.test.ts src/components/__tests__/mediaRendering.test.tsx src/hooks/__tests__/privateMedia.test.tsx src/utils/__tests__/printDocument.test.ts src/utils/__tests__/exportHelpers.test.ts src/services/__tests__/sessionCoordinator.test.ts src/services/__tests__/sessionBridge.test.ts src/contexts/__tests__/AuthContext.logoutRaces.test.tsx --maxWorkers=1)`; esperado rc 0, dieciséis casos nuevos y todas las guardas previas. En el gate, frontend 40 archivos/244 casos. No confundir JSDOM con prueba de cookies o sandbox real.
- [ ] **Step 5: Formato y tipos.** Ejecutar sucesivamente `(cd frontend && npx prettier --write src/services src/utils src/hooks/useImageLoader.ts src/hooks/useProfileImage.ts src/hooks/__tests__/privateMedia.test.tsx src/components src/pages/Trash.tsx src/pages/settings.tsx)`, `(cd frontend && npm run typecheck)` y `(cd backend && npm test -- --runInBand --runTestsByPath src/__tests__/logSinks.test.ts)`; esperado rc 0, dos casos del scanner verdes sin ampliar `safe`. El scanner dirigido se registra y no se vuelve a ejecutar aisladamente sobre este commit.
- [ ] **Step 6: Commit.** `git add frontend/src` y `git -c user.name=Codex -c user.email=codex@localhost commit -m "feat(medios): coordina imágenes privadas e impresión con la sesión"`; esperado commit de interfaz y tests, sin dependencias nuevas.

### Task 11.5: Demostrar cookies, renovación, revocación y retirada en HTTPS

**Files:** crear `e2e/seed-media.cjs`, `e2e/helpers/media.ts`, `e2e/tests/medios-autorizados.spec.ts`; modificar `scripts/e2e.sh`, `e2e/tests/imagen-nota.spec.ts`, `perfil-y-grupo.spec.ts`, `sesion-medios.spec.ts`, `tras-recrear.spec.ts`, `.gitignore`. No modificar `e2e/Caddyfile` ni añadir endpoints de prueba a la aplicación.

**Interfaces:** Consumes: Caddy HTTPS real, helpers de usuarios y PNG sintéticos, volúmenes del proyecto `olympus-e2e`, rutas y SPA de 11.1 a 11.4. Produces: ocho casos nuevos Chromium y adaptación de los existentes al registro; tras-recrear vuelve a autenticarse y recupera el mismo canónico. Delta: Chromium +8, total 35 + 1; demás contadores sin cambio. Los tests PG conservan la prueba exacta de vencimiento mediante reloj; navegador verifica atributos Secure sin relajarlos y renovación por pérdida de la cookie. No esperar cinco minutos ni manipular el reloj global del servidor.

- [ ] **Step 1: Pruebas.** Crear `helpers/media.ts`; el archivo de fixtures contiene exclusivamente cuentas sintéticas, ids y descriptores, nunca cookies ni tokens. No adjuntarlo al informe:

```ts
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Page, expect } from '@playwright/test';
import { TestUser } from './users';
export interface MediaFixture {
  owner:TestUser;reader:TestUser;stranger:TestUser;
  note:string;group:string;groupNote:string;url:string;profile:string;groupUrl:string;size:number;
}
export function mediaFixture(key:string):MediaFixture {
  const all=JSON.parse(readFileSync(path.join(__dirname,'../.media-fixtures.json'),'utf8')) as Record<string,MediaFixture>;
  if(!all[key])throw new Error('fixture_sintetico_ausente');
  return all[key];
}
export async function openPrint(page:Page,note:string):Promise<void> {
  const card=page.locator(`.note-card[data-note-id="${note}"]`);
  await card.locator('.focus-indicator').click();await expect(card).toHaveClass(/focused/);
  const button=card.getByTitle('Exportar',{exact:true});await page.mouse.move(0,0);
  await button.focus();await button.press('Enter');
  const pdf=page.getByRole('menuitem',{name:/PDF$/});await expect(pdf).toBeVisible();await pdf.focus();await pdf.press('Enter');
}
```

Crear `tests/medios-autorizados.spec.ts` completo. Ninguna aserción imprime el valor de una cookie:

```ts
import { expect,test } from '@playwright/test';
import { apiToken,auth,loginUI,XRW } from '../helpers/users';
import { mediaFixture,openPrint } from '../helpers/media';

test('medios: cookie HTTPS host-only y logout revoca la copia anterior',async({page,context,request})=>{
  const f=mediaFixture('cookies');await loginUI(page,f.owner);
  const media=(await context.cookies()).find(c=>c.name==='media_token')!;
  expect(Boolean(media)).toBe(true);expect(media.httpOnly).toBe(true);expect(media.secure).toBe(true);
  expect(media.sameSite).toBe('Strict');expect(media.path).toBe('/api/media');expect(media.domain).toBe('localhost');
  expect(media.expires-Date.now()/1000).toBeGreaterThan(270);expect(media.expires-Date.now()/1000).toBeLessThanOrEqual(300);
  expect(await page.evaluate(()=>document.cookie.includes('media_token'))).toBe(false);
  expect((await context.request.get(f.url)).status()).toBe(200);
  const renewed=await context.request.post('/api/auth/refresh',{headers:XRW,data:{}});expect(renewed.status()).toBe(200);
  expect((await context.request.get(f.url)).status()).toBe(200);
  expect((await context.request.post('/api/auth/logout',{headers:XRW,data:{}})).status()).toBe(200);
  expect((await request.get(f.url,{headers:{Cookie:'media_token='+media.value}})).status()).toBe(401);
  expect((await context.cookies()).some(c=>c.name==='media_token')).toBe(false);
});

test('medios: anónimo, ajeno, concesión y revocación usan el registro',async({page,context,request})=>{
  const f=mediaFixture('permissions');expect((await request.get(f.url)).status()).toBe(401);
  await loginUI(page,f.stranger);expect((await context.request.get(f.url)).status()).toBe(404);
  await page.getByRole('button',{name:'Menú de usuario'}).click();await page.getByRole('menuitem',{name:'Cerrar Sesión'}).click();
  await expect(page).toHaveURL(/\/login$/);await loginUI(page,f.reader);expect((await context.request.get(f.url)).status()).toBe(200);
  const token=await apiToken(request,f.owner);
  expect((await request.patch(`/api/notes/${f.note}/permissions/${f.reader.id}`,{headers:auth(token),data:{includeImages:false}})).status()).toBe(200);
  expect((await context.request.get(f.url)).status()).toBe(404);
  expect((await context.request.get(f.url.replace(f.note,f.groupNote))).status()).toBe(404);
});

test('medios: HEAD, condicional y rango conservan autorización y cabeceras',async({page,context,request})=>{
  const f=mediaFixture('headers');await loginUI(page,f.owner);
  for(const method of ['GET','HEAD']) {
    const r=await context.request.fetch(f.url,{method,headers:{'If-None-Match':'*','If-Modified-Since':'Fri, 01 Jan 2100 00:00:00 GMT'}});
    expect(r.status()).toBe(200);expect(r.headers()['cache-control']).toBe('private, no-store');
    expect(r.headers()['etag']).toBeUndefined();expect(r.headers()['x-content-type-options']).toBe('nosniff');
    expect(r.headers()['cross-origin-resource-policy']).toBe('same-origin');
  }
  expect((await context.request.get(f.url,{headers:{Range:'bytes=0-1'}})).status()).toBe(416);
  expect((await request.get(f.url,{headers:{Range:'bytes=0-1'}})).status()).toBe(401);
});

test('medios: todos los alias históricos devuelven 404 sin fallback SPA',async({request})=>{
  for(const prefix of ['/uploads/note-images','/uploads/group-note-images','/uploads/profile-images','/uploads','/note-images','/profile-images','/group-note-images','/api/uploads','/api/note-images','/api/profile-images','/api/group-note-images']) {
    for(const suffix of ['','/denied.png','/missing.png']){
      const r=await request.get(prefix+suffix);expect(r.status()).toBe(404);
      expect((await r.text()).includes('<div id="root">')).toBe(false);
    }
  }
});

test('medios: imagen fallida comprueba sesión y renueva una sola vez',async({page,context})=>{
  const f=mediaFixture('renew');let checks=0,refreshes=0,images=0;
  page.on('request',r=>{if(r.url().endsWith('/api/media/session'))checks++;if(r.url().endsWith('/api/auth/refresh'))refreshes++;});
  await context.route('**'+f.url,async route=>{
    images++;
    // clearCookies debe preceder a route.continue: Playwright ignora la sobrescritura de la cabecera Cookie.
    if(images===1){await context.clearCookies({name:'media_token'});await route.continue({headers:{...route.request().headers(),cookie:''}});}
    else await route.continue();
  });
  await loginUI(page,f.owner);
  await expect(page.locator(`.note-card[data-note-id="${f.note}"] img.note-image`)).toHaveClass(/loaded/);
  expect(checks).toBe(1);expect(refreshes).toBe(1);expect(images).toBe(2);
});

test('medios: permiso denegado con sesión válida no entra en bucle',async({page,context,request})=>{
  const f=mediaFixture('denied');const token=await apiToken(request,f.owner);let checks=0,refreshes=0,images=0;
  page.on('request',r=>{if(r.url().endsWith('/api/media/session'))checks++;if(r.url().endsWith('/api/auth/refresh'))refreshes++;});
  await context.route('**'+f.url,async route=>{
    images++;
    expect((await request.delete(`/api/notes/${f.note}/permissions/${f.reader.id}`,{headers:auth(token)})).status()).toBe(204);
    await route.continue();
  });
  await loginUI(page,f.reader);
  await page.getByRole('tab',{name:'Notas Compartidas'}).click();
  await expect(page.getByText('Imagen no disponible').first()).toBeVisible();
  expect(checks).toBe(1);expect(refreshes).toBe(0);expect(images).toBe(1);
  // La denegación no inicia un segundo recorrido.
  const before=refreshes;await page.getByText('Imagen no disponible').first().click();expect(refreshes).toBe(before);
});

test('medios: impresión espera al canónico con CSP y sandbox sin ejecutar contenido',async({page,context})=>{
  const f=mediaFixture('print');let external=0;page.on('request',r=>{if(r.url().includes('blocked.invalid'))external++;});await loginUI(page,f.owner);
  await expect(page.locator(`.note-card[data-note-id="${f.note}"] img`)).toHaveClass(/loaded/);
  let release!:()=>void;const hold=new Promise<void>(resolve=>{release=resolve;});
  await context.route('**'+f.url,async route=>{await hold;await route.continue();});
  try {
    await openPrint(page,f.note);const frame=page.locator('#pdf-print-frame');await expect(frame).toHaveCount(1);
    expect(await frame.getAttribute('sandbox')).toBe('allow-same-origin allow-modals');
    const state=await page.evaluate(()=>{
      const host=window as Window&{__printed?:boolean;__ran?:boolean};host.__printed=false;
      const f=document.querySelector<HTMLIFrameElement>('#pdf-print-frame')!,d=f.contentDocument!;
      f.contentWindow!.print=()=>{host.__printed=true;};
      return {scripts:d.querySelectorAll('script').length,text:d.body.textContent,csp:d.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')};
    });
    expect(state.scripts).toBe(0);expect(state.text).toContain('<script>');expect(external).toBe(0);expect(state.csp).toContain("script-src 'none'");expect(state.csp).toContain("img-src 'self'");
    expect(await page.evaluate(()=>(window as Window&{__printed?:boolean}).__printed)).toBe(false);
    release();await expect.poll(()=>page.evaluate(()=>(window as Window&{__printed?:boolean}).__printed)).toBe(true);
    expect(await page.evaluate(()=>(window as Window&{__ran?:boolean}).__ran)).toBeUndefined();
  } finally {release();await context.unrouteAll({behavior:'wait'});}
});

test('medios: dos pestañas recuperan impresión por la renovación de B7',async({page,context})=>{
  const f=mediaFixture('tabs');await loginUI(page,f.owner);const other=await context.newPage();await other.goto('/notes');
  for(const tab of [page,other])await expect(tab.locator(`.note-card[data-note-id="${f.note}"] img`)).toHaveClass(/loaded/);
  let refreshes=0;context.on('request',r=>{if(r.url().endsWith('/api/auth/refresh'))refreshes++;});
  await context.clearCookies({name:'media_token'});
  let release!:()=>void;const hold=new Promise<void>(resolve=>{release=resolve;});
  await context.route('**'+f.url,async route=>{await hold;await route.continue();});
  try {
    await Promise.all([openPrint(page,f.note),openPrint(other,f.note)]);
    for(const tab of [page,other]) {
      await expect(tab.locator('#pdf-print-frame')).toHaveCount(1);
      await tab.evaluate(()=>{const w=window as Window&{__printed?:boolean};w.__printed=false;
        document.querySelector<HTMLIFrameElement>('#pdf-print-frame')!.contentWindow!.print=()=>{w.__printed=true;};});
    }
    release();
    for(const tab of [page,other])await expect.poll(()=>tab.evaluate(()=>(window as Window&{__printed?:boolean}).__printed)).toBe(true);
    expect(refreshes).toBe(1);
  } finally {release();await context.unrouteAll({behavior:'wait'});}
});
```

La pantalla real usa la pestaña `Notas Compartidas` dentro de `/notes`, como `e2e/tests/compartir.spec.ts`; no existe una navegación a `/shared-notes`.

Sustituir `imagen-nota.spec.ts` completo conservando sus dos nombres. Se comprueba expresamente que el input antiguo está cerrado; la sustitución y retirada de asociaciones desde UI vuelven en B12. No declarar probada la recodificación por cargar el fixture:

```ts
import { mkdirSync,writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect,test } from '@playwright/test';
import { mediaFixture } from '../helpers/media';
import { loginUI } from '../helpers/users';
import { png } from '../helpers/images';
test('imagen de nota: subir, ver, sustituir y borrar',async({page,context,request})=>{
  const f=mediaFixture('legacy-note');await loginUI(page,f.owner);
  const card=page.locator(`.note-card[data-note-id="${f.note}"]`);
  await expect(card.locator('img.note-image')).toHaveClass(/loaded/);
  for(const color of ['rojo','azul'] as const){
    const response=page.waitForResponse(r=>r.url().endsWith('/api/notes/upload-image'));
    await page.locator(`#image-input-${f.note}`).setInputFiles(png(color));expect((await response).status()).toBe(409);
    await expect(card.locator('img.note-image')).toHaveAttribute('src',f.url);
  }
  expect((await context.request.get(f.url)).status()).toBe(200);expect((await request.get(f.url)).status()).toBe(401);
  await page.reload();await expect(card.locator('img.note-image')).toHaveAttribute('src',f.url);
});
test('imagen de nota que sobrevive a recrear los contenedores',async({page,context})=>{
  const f=mediaFixture('persist');await loginUI(page,f.owner);
  await expect(page.locator(`.note-card[data-note-id="${f.note}"] img.note-image`)).toHaveClass(/loaded/);
  const served=await context.request.get(f.url);expect(served.status()).toBe(200);expect((await served.body()).length).toBe(f.size);
  const dir=path.join(__dirname,'../estado');mkdirSync(dir,{recursive:true});
  writeFileSync(path.join(dir,'antes.json'),JSON.stringify({fixture:'persist',url:f.url,size:f.size}));
});
```

En `perfil-y-grupo.spec.ts`, sustituir ambos cuerpos y sus imports por este archivo, conservando los dos nombres:

```ts
import { expect,test } from '@playwright/test';
import { mediaFixture } from '../helpers/media';
import { loginUI,apiToken,auth } from '../helpers/users';
import { png } from '../helpers/images';
test('imagen de perfil desde Ajustes con URL bajo API_URL',async({page,context})=>{
  const f=mediaFixture('legacy-profile');await loginUI(page,f.owner);await page.goto('/settings');
  const response=page.waitForResponse(r=>r.url().endsWith('/api/account/upload-profile-image'));
  await page.locator('#profile-image-input').setInputFiles(png('rojo'));expect((await response).status()).toBe(409);
  await expect(page.locator('img.profile-image')).toHaveAttribute('src',f.profile);
  expect((await context.request.get(f.profile)).status()).toBe(200);
});
test('imagen de nota de grupo con URL bajo API_URL',async({request})=>{
  const f=mediaFixture('legacy-group'),token=await apiToken(request,f.owner);
  const upload=await request.post(`/api/user-groups/${f.group}/notes/upload-image`,{multipart:{image:png('azul')},headers:auth(token)});
  expect(upload.status()).toBe(409);
  const notes=await request.get(`/api/user-groups/${f.group}/notes`,{headers:auth(token)});
  expect((await notes.json()).notes[0].attachments[0].url).toBe(f.groupUrl);
  const served=await request.get(f.groupUrl);expect(served.status()).toBe(200);expect((await served.body()).length).toBe(f.size);
});
```

En `sesion-medios.spec.ts`, conservar el caso completo de logout remoto, bloqueo de logout, callbacks tardíos y cambio de cuenta. Sustituir su preparación desde `const owner` hasta la primera expectativa de `.loaded` por:

```ts
const f=mediaFixture('logout'),owner=f.owner,next=f.stranger,note={id:f.note};
await loginUI(page,owner);
await expect(page.locator(`.note-card[data-note-id="${note.id}"] img.note-image`)).toHaveClass(/loaded/);
```

Importar `mediaFixture`, conservar `loginUI` y retirar imports de usuarios/PNG no utilizados. Sustituir el matcher histórico de `context.route` por el patrón completo `**/api/media/*/*/attachments/*`. El resto del test no cambia: el contenido sintético del seeder mantiene `<script>parent.__b7Ran=true</script>` como texto. Esta es la guarda de logout y cambio de cuenta ya verde, ahora sobre rutas autorizadas.

Sustituir `tras-recrear.spec.ts` completo, conservando nombre y proyecto:

```ts
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect,test } from '@playwright/test';
import { apiToken } from '../helpers/users';
import { mediaFixture } from '../helpers/media';
test('la imagen subida antes de recrear sigue sirviéndose igual',async({request})=>{
  const before=JSON.parse(readFileSync(path.join(__dirname,'../estado/antes.json'),'utf8')) as {fixture:string;url:string;size:number};
  expect((await request.get(before.url)).status()).toBe(401);
  await apiToken(request,mediaFixture(before.fixture).owner);
  const served=await request.get(before.url);expect(served.status()).toBe(200);expect((await served.body()).length).toBe(before.size);
});
```

- [ ] **Step 2: Rojo.** `bash scripts/e2e.sh`; esperado fallo de preparación por `.media-fixtures.json` ausente. Después de crear el seeder, la prueba funcional roja correspondiente a la base previa a B11 es 404 en rutas autorizadas, 200 en estáticos o imágenes históricas; no aceptar un fixture ausente como demostración de la frontera. Ejecutar el rojo funcional sobre el árbol con harness de fixtures y antes de integrar la implementación de rutas/SPA. La guarda B7 de logout/cambio de cuenta ya era verde sobre estáticos; exige ahora el mismo resultado sobre `/api/media`. No ejecutar dos veces sobre el mismo árbol.

- [ ] **Step 3: Implementación del arnés.** Crear `e2e/seed-media.cjs`. Se ejecuta dentro del backend de prueba antes de arrancar Playwright, nunca como endpoint ni en producción. Los objetos son PNG sólidos de ocho píxeles, sin imágenes de usuarios. B10 no publica por sí mismo: solo este fixture de prueba inserta directamente el estado canónico.

```js
const {randomUUID}=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const bcrypt=require('bcrypt');
const {pool}=require('./dist/database');
const {getUploadsDir}=require('./dist/config/uploads');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mM4ISeHFTEMLQkAkL9BAc9woTwAAAAASUVORK5CYII=','base64');
const labels=['cookies','permissions','headers','renew','denied','print','tabs','legacy-note','persist','legacy-profile','legacy-group','logout'];
async function seed(label){
  const users={};
  for(const role of ['owner','reader','stranger']){
    const username='m11_'+randomUUID().replace(/-/g,'').slice(0,16),email=username+'@example.test',password='Media-e2e-1A';
    const id=(await pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3) RETURNING id',[username,email,await bcrypt.hash(password,4)])).rows[0].id;
    users[role]={id,username,email,password};
  }
  const {owner,reader}=users;
  const note=(await pool.query("INSERT INTO notes(title,content,user_id) VALUES('Medios sintéticos',$1,$2) RETURNING id",['<script>parent.__b7Ran=true</script><script>parent.__ran=true</script><img src="https://blocked.invalid/a" onerror="parent.__ran=true">',owner.id])).rows[0].id;
  await pool.query('INSERT INTO shared_notes(note_id,owner_id,shared_with_id,can_edit,include_images) VALUES($1,$2,$3,false,true)',[note,owner.id,reader.id]);
  const group=(await pool.query("INSERT INTO user_groups(name,owner_id) VALUES('Medios sintéticos',$1) RETURNING id",[owner.id])).rows[0].id;
  for(const u of [owner,reader])await pool.query('INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,$3)',[group,u.id,u.id===owner.id?'owner':'member']);
  const groupNote=(await pool.query("INSERT INTO group_notes(title,content,user_id,group_id) VALUES('Medios sintéticos','Texto',$1,$2) RETURNING id",[owner.id,group])).rows[0].id;
  const personal=(await pool.query("INSERT INTO attachment_scopes(kind,user_id) VALUES('personal',$1) RETURNING id",[owner.id])).rows[0].id;
  const grouped=(await pool.query("INSERT INTO attachment_scopes(kind,group_id) VALUES('group',$1) RETURNING id",[group])).rows[0].id;
  async function object(scope){
    const id=randomUUID(),key=randomUUID();
    await fs.writeFile(path.join(getUploadsDir(),'objects',key),png,{flag:'wx'});
    await pool.query(`INSERT INTO attachments(id,object_key,scope_id,uploader_id,bytes,format,width,height,state,canonical_ready,created_at,updated_at)
      VALUES($1,$2,$3,$4,$5,'png',8,8,'active',true,NOW(),NOW())`,[id,key,scope,owner.id,png.length]);
    return id;
  }
  const a=await object(personal),g=await object(grouped);
  await pool.query('INSERT INTO note_attachments VALUES($1,$2,0)',[note,a]);
  await pool.query('INSERT INTO profile_attachments VALUES($1,$2,0)',[owner.id,a]);
  await pool.query('INSERT INTO group_note_attachments VALUES($1,$2,0)',[groupNote,g]);
  return {...users,note,group,groupNote,size:png.length,url:`/api/media/notes/${note}/attachments/${a}`,
    profile:`/api/media/profiles/${owner.id}/attachments/${a}`,groupUrl:`/api/media/group-notes/${groupNote}/attachments/${g}`};
}
(async()=>{
  try{
    if(process.env.DB_NAME!=='olympus_e2e')throw new Error('base_no_sintetica');
    await fs.mkdir(path.join(getUploadsDir(),'objects'),{recursive:true});
    for(const dir of ['note-images','group-note-images','profile-images']){
      await fs.mkdir(path.join(getUploadsDir(),dir),{recursive:true});await fs.writeFile(path.join(getUploadsDir(),dir,'denied.png'),png);
    }
    const result={};for(const label of labels)result[label]=await seed(label);
    process.stdout.write(JSON.stringify(result));
  }catch{process.stderr.write('No se pudieron preparar los medios sintéticos\n');process.exitCode=1;}
  finally{await pool.end();}
})();
```

En `scripts/e2e.sh`, inmediatamente antes de `pw npm ci` insertar:

```bash
"${DC[@]}" exec -T backend node < e2e/seed-media.cjs > e2e/.media-fixtures.json
"${DC[@]}" exec -T frontend nginx -t
"${DC[@]}" exec -T frontend sh -c 'for p in uploads note-images profile-images group-note-images api/uploads api/note-images api/profile-images api/group-note-images api/media; do status=$(wget -S -O /dev/null "http://127.0.0.1:8080/$p/denied.png" 2>&1 || true); case "$status" in *"404 Not Found"*) ;; *) exit 1 ;; esac; done'
```

El último comando exige 404 en el nginx real, incluyendo rutas que Caddy enviaría a Express. El `|| true` captura la salida del cliente wget porque HTTP 404 es su error esperado; el `case` hace fallar cualquier otro estado, incluido fallo de conexión. No tolera errores del gate. No se lanza ningún contenedor nuevo durante Playwright. El scanner B9 mantiene `--network none`; cualquier futuro `docker run` auxiliar durante la ejecución de Playwright debe llevarlo. El contenedor Playwright ya existente usa la red host del runner de A y no se cambia.

Añadir `e2e/.media-fixtures.json` a `.gitignore` y al `rm -f` de `cleanup`, junto a `.session-fixtures.json` y `.reset-digests`. Mantener el scanner de artefactos y el segundo proyecto tras recrear. No publicar fixtures, cookies, headers ni paths físicos como adjuntos de revisión.

- [ ] **Step 4: Verde.** `bash scripts/e2e.sh`; esperado rc 0, nginx válido, 35 Chromium PASS y 1 tras-recrear PASS, scanner B9 rc 0. No usar filtros inexistentes del script, no abrir otra red durante Chromium. El caso real de impresión y la guarda B7 prueban el sandbox, la CSP, la carga lenta, el cierre y el cambio de cuenta con cookies Secure. La matriz PG cubre papelera, perfil, expulsión, pendientes, estados y carreras que no dependen de renderizado.
- [ ] **Step 5: Formato y tipos y aceptación final.** Ejecutar cada línea por separado y esperar a su resultado; nunca en paralelo:

```bash
(cd frontend && npx prettier --write ../e2e/helpers/media.ts ../e2e/tests/medios-autorizados.spec.ts ../e2e/tests/imagen-nota.spec.ts ../e2e/tests/perfil-y-grupo.spec.ts ../e2e/tests/sesion-medios.spec.ts ../e2e/tests/tras-recrear.spec.ts ../e2e/seed-media.cjs)
(cd e2e && npx tsc --noEmit)
bash -n scripts/e2e.sh
bash scripts/gate.sh
```

Esperado rc 0 en cada comando. El gate vigente incluye `test:pg`: acredita backend 61 suites/655 casos, PostgreSQL 22/260 y frontend 40 archivos/244 casos. No ejecutar otra vez `test:pg` fuera de ese gate. Conservar su configuración de PostgreSQL real. El e2e de Step 4 se registra como aceptación del árbol y no se repite por el mero acto de hacer commit. Se conserva `logSinks`, logout/refresh del hotfix, reset B9, runner CHECK de A11 y preflight/ARM de B10. Para el merge final, Claude ejecuta una sola vez el gate completo y e2e sobre ese merge y registra los resultados con su hash; no afirmar aceptación basándose únicamente en recuentos esperados.

- [ ] **Step 6: Commit.** `git add e2e/seed-media.cjs e2e/helpers/media.ts e2e/tests/medios-autorizados.spec.ts e2e/tests/imagen-nota.spec.ts e2e/tests/perfil-y-grupo.spec.ts e2e/tests/sesion-medios.spec.ts e2e/tests/tras-recrear.spec.ts scripts/e2e.sh .gitignore` y `git -c user.name=Codex -c user.email=codex@localhost commit -m "test(medios): verifica autorización y renovación en HTTPS"`; esperado un commit sin fixtures generados. Entregar a Claude el candidato y sus resultados; Nix da el OK de integración. El despliegue no se autoriza en esta tarea: después de B12 a B15 se sigue la pausa, copia conjunta, reconciliación, comprobación y recuperación aislada de spec 8, sin reabrir estáticos ni código antiguo públicamente.

## Incremento 12. Recodificación, cuotas y borrado persistente

**Goal:** Decodificación completa y salida canónica sin metadatos, reservas atómicas, pendientes de 24 horas, cola `file_deletion_jobs`, worker idempotente y controles de añadir/quitar adjuntos por id.

**Files:** servicio de subidas y decodificador acotado, repositorios de cuotas/reservas/asociaciones, worker, migraciones complementarias B-M6, middleware multipart, servicios y componentes de edición de imágenes, pruebas de fallos y reinicios.

**Interfaz de A que espera:** A2, `UPLOADS_DIR`, runner, `testDb`, PostgreSQL e imagen de ejecución; A4, `e2e/`, Caddy y límites configurables. Consumo global aprobado por Nix antes de producción. Las reservas y `file_deletion_jobs` de B-M6 se crean en una migración complementaria de B12, con número confirmado al construirla.

(decidido por Nix el 2026-12-17)

**Interfaz con B10 y B13:** antes de ejecutar el relleno del corte, la purga de papelera y los borrados de notas deben enumerar y retirar los enlaces protegidos por las FKs ON DELETE RESTRICT de `notes`, `group_notes` y `users` hacia las tablas de asociaciones y encolar los archivos en la misma transacción; B13 hace lo propio en baja de cuenta y grupo. No se retiran esas FKs para permitir cascadas. `registryMetrics` debe consultar el deadline antes de cada lectura y hash de un objeto activo, cancelando con informe incompleto al agotarlo, también con muchos activos.

**Pruebas que lo bloquean:** JPEG/PNG/WebP estáticos y GIF de una imagen convertido a PNG; rechazar animación, SVG, HTML, truncados, firmas falsas y tamaños extremos. Límites 10 MiB de entrada/salida, 24 MP, 8192 por dimensión y diez adjuntos; cuotas 250 MiB cuenta y 1 GiB grupo. Reservar 10 MiB canónicos y hasta 20 MiB físicos antes de multipart, sin superar cuotas en carreras. Matar procesos en cada transición, antes/después de unlink, recuperar arrendamientos y no liberar bytes prematuramente. Ninguna referencia revive un objeto en borrado; borrado de cuenta/grupo no borra trabajos por cascada; pendientes y papelera cuentan. UI distingue formato, límite, cuota y fallo temporal.

## Incremento 13. Propiedad de grupos y baja segura

**Goal:** B-M4, propietario con FK restrictiva, autor nullable con SET NULL, transferencia y borrado con reautenticación; baja que conserva contribuciones y encola archivos personales. Retirar el bloqueo temporal del incremento 1 solo con FKs, asociaciones y cola activas.

**Files:** migración de grupos y vistas, controladores CRUD/miembros/notas y cuenta, servicios de bloqueos, `Groups.tsx`, `GroupOfMembersList.tsx`, pantalla de ajustes y pruebas de propiedad/bajas.

**Interfaz de A que espera:** A2, runner y `testDb`; A4, `e2e/` para transferencia, confirmaciones, salida y baja. Consume registros y worker de 10 a 12. Antes de ejecutar el relleno del corte, la baja de cuenta y grupo debe retirar explícitamente los enlaces protegidos por las FKs ON DELETE RESTRICT de `notes`, `group_notes` y `users`, conservando y encolando los objetos antes de borrar sus filas; coordinar este requisito con la purga de papelera de B12.

**Pruebas que lo bloquean:** miembro vigente antes de autoría y rol; autor expulsado no opera por ninguna ruta; propietario no sale por ninguno de los dos caminos; administrador no promueve, degrada o expulsa otro administrador. Exactamente una membresía owner coherente con `owner_id`, comprobación diferida, transferencias y bajas concurrentes con orden usuarios, grupos y notas. Borrar autor conserva notas e imágenes y muestra «Cuenta eliminada», sin identidad histórica; borrado de grupo exige contraseña y confirmación; baja devuelve acciones pendientes solo a esa cuenta, sin efectos parciales.

## Incremento 14. Invitaciones pendientes y roles unificados

**Goal:** B-M5, invitación por selección de nombre exacto y `recipientUserId`, aceptación/rechazo/revocación/vencimiento. Retirar la ruta de email y su esquema; usar `AuthContext` en grupos.

**Files:** migración de invitaciones, controladores y rutas de miembros, esquemas, `AddMemberModal.tsx`, `GroupOfMembersList.tsx`, `Groups.tsx`, `useUserGroups.ts`, servicios de destinatarios y pruebas.

**Interfaz de A que espera:** A2, runner y `testDb`; A4, `e2e/`, límites configurables y Mailpit solo si existe aviso que remite a la aplicación. La identidad del 5 y propiedad del 13 deben estar integradas.

**Pruebas que lo bloquean:** pendiente no concede acceso a grupo, notas, imágenes ni perfil; aceptación concurrente única; invitador sin autoridad actual no habilita aceptación; unicidad de pendiente por grupo y usuario; expiración y rechazo; propietario único, administrador sin escalada; cuenta eliminada retira invitaciones. El email no crea ni acepta invitaciones. Membresías anteriores siguen activas y ninguna decisión depende del usuario guardado antiguamente en localStorage.

## Incremento 15. Límites, CSP, recursos locales y corte final

**Goal:** Completar límites separados y CSRF/origen, CSP efectiva en la SPA, fuentes e iconos locales, retirada de almacenamiento/contratos antiguos y procedimiento de corte y recuperación de la spec 8.

**Files:** `rateLimiter.ts`, `csrf.ts`, configuración de proxy del backend, `frontend/security-headers.conf` en el punto de inclusión que entregue A, `frontend/public/index.html`, estilos y recursos locales, limpieza/migraciones finales, `e2e/` de seguridad y documentación operativa del repositorio.

**Interfaz de A que espera:** A4, `security-headers.conf`, Caddy de prueba HTTPS, `e2e/`, Mailpit y límites configurables; A2, `testDb`, runner, ledger y `UPLOADS_DIR`; gate completo de A desde su incremento 9, Compose y procedimiento de copia/restauración. No modificar Caddy ni desplegar sin el OK separado de Nix.

**Cierre operativo:** `docs/despliegue.md` debe nombrar 006 y 007 junto a 004 y 005 en «no hay vuelta atrás», con restauración de la pareja consistente previa de PostgreSQL y uploads. El modo de verificación posterior de B15 debe cerrar las postKeys que B10 informa como `no_aplicable_tabla_ausente`; ninguna tabla requerida ausente queda aceptada en ese modo. La verificación posterior confirma además que las decisiones de cuarentena previstas se aplicaron, con razón `decision_operador`, estado no publicable y sin asociaciones servibles; una proyección previa de decisiones no sustituye esa comprobación.

**Pruebas que lo bloquean:** 26 cuentas tras una IP, diez fallos de login por cuenta y cien por IP/15 min sin contar éxitos; registro 30/h/IP; API 300/min/usuario, medios 120, búsqueda 30, subidas 20/10 min y una decodificación por usuario; techo IP 6000/min. Reset 3/h/cuenta y 100/h/IP, validación y confirmación 30/15 min/IP en cubos separados. 429 con Retry-After, origen exacto y X-Requested-With, forwarded headers falsos y salud fuera del limitador. Cabeceras del documento real, sin scripts inline/eval, sin Google Fonts/cdnjs; impresión funciona con CSP y sandbox, sin solicitudes externas ni acceso al padre por payloads. Escaneo y artefactos sin secretos. Migración vacía/antigua, checksums, relleno interrumpido y restauración real de PostgreSQL y archivos de la misma copia. Ensayo de pausa, drenaje, invalidación de sesiones/resets, verificación sintética autorizada y limpieza completa antes de reabrir. Recuperación en aislamiento, nunca reabrir estáticos públicos ni tokens antiguos; documentar pérdida de cambios posteriores a la copia, retención confirmada e IONOS pendiente.

Los cuatro apartados anteriores, incrementos 12 a 15, son contratos de espera y aceptación, no órdenes de implementación incompletas. Cada uno tendrá su plan detallado con código, pruebas y comandos sobre las interfaces efectivamente entregadas por A y los incrementos previos de B. El incremento 5 consume el runner y `testDb` de A2 y ocupa `004_identidad_normalizada.sql` para B-M1; el incremento 6 ocupa `005_comparticion_privada.sql` para B-M3. `006_sesiones_persistidas.sql` corresponde a B8 y `007_registro_adjuntos.sql` a B10. B11 no toma ningún archivo SQL: consume 006 y 007 y no necesita migración. El incremento 7 consume los helpers y comandos existentes de `e2e/`. Los números SQL de los incrementos restantes los confirma el coordinador antes de implementar.
