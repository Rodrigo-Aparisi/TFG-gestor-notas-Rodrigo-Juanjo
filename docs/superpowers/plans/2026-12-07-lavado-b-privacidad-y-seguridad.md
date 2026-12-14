# Lavado B: privacidad y seguridad (plan de implementación, incrementos 1 a 4)

**Goal:** Implementar los primeros cuatro incrementos de B sobre A1: cerrar las filtraciones y las autorizaciones omitidas, retirar credenciales de logs y URLs, construir impresión y correo seguros y entregar validación con zod 4. Los once incrementos restantes tienen aquí su objetivo, dependencias y pruebas de aceptación; sus planes ejecutables se escribirán cuando existan A2 y A4.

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

**Goal:** Implementar `preflightB.ts` con la salida agregada cerrada de la spec 5, claves `username_key` y `email_key` únicas y coherentes, búsqueda exacta autenticada y selección confirmada con `recipientUserId`. No fusionar ni renombrar automáticamente cuentas. Retirar cualquier propuesta de código público.

**Files:** `backend/src/scripts/preflightB.ts`, nueva migración B-M1 en `backend/migrations/`, esquemas de usuario y operaciones, controladores de auth, cuenta, compartición y miembros; `frontend/src/components/Notes/ShareNote.tsx`, `UserGroups/AddMemberModal.tsx`, servicios y pruebas de identidad. El número SQL se reserva con A cuando exista el runner.

**Interfaz de A que espera:** A2: `backend/src/migrate.ts`, `schema_migrations`, configuración `DB_*`, PostgreSQL real en CI y `testDb`. A4: `e2e/` para selección, cancelación y respuestas tardías; límites configurables para búsqueda. `UPLOADS_DIR` se incorpora al inventario físico en el 10.

**Pruebas que lo bloquean:** colisiones sintéticas, nombre histórico inválido, clave vacía, alta y edición concurrentes, rechazo de nombres/emails como destinatario de mutación, búsqueda exacta con `%`, `_` y query repetida sin patrones SQL, búsqueda sin email/perfil, borrado de selección al editar y descarte de respuestas tardías. Preflight de solo lectura con límites, salida fija y señuelos en stdout/stderr; base vacía y antigua convergen. La ejecución productiva del preflight requiere aprobación separada de Nix sobre el script concreto.

## Incremento 6. Gestión de permisos y papelera privada

**Goal:** Listar, conceder, editar y revocar permisos por id; salida del destinatario; papelera que elimina concesiones y restauración privada, con bloqueo común de nota.

**Files:** nueva B-M3, `NoteSharingController.ts`, `NoteCrudController.ts`, `NoteGroupController.ts`, rutas y esquemas de notas; `ShareNote.tsx`, `SharedNoteCard.tsx`, `NoteImage.tsx`, `useSharedNotes.ts`, `NotesContext.tsx`, pantallas de papelera y sus pruebas. Quitar controles y servicios de añadir/borrar imágenes del destinatario; hacer opcional `onDelete` de `NoteImage` y no renderizar el botón cuando falte.

**Interfaz de A que espera:** A2, runner y `testDb` para bloqueos y migración de concesiones en papelera. A4, `e2e/` para los recorridos de permisos. No cambia Caddy.

**Pruebas que lo bloquean:** matriz propietario/lector/editor/ajeno/revocado en lista y respuestas de edición; ausencia de imágenes y metadatos cuando no se incluyen; ninguna mutación de imágenes por destinatario; revocación idempotente y salida propia; carreras edición/revocación/papelera; operaciones masivas y asociaciones personales ajenas; restauración que nunca reactiva permisos. Mantener proyección y regresiones del incremento 1.

## Incremento 7. Coordinación de sesión dentro y entre pestañas

**Goal:** Una renovación compartida por pestaña, exclusión mediante Web Locks y comunicación por BroadcastChannel, pendientes siempre resueltos, un único reintento y cierre de medios e impresión. Preparar al cliente antes de activar la rotación del servidor.

**Files:** `frontend/src/services/api.ts`, `auth.ts`, `tokenStore.ts`, nuevo coordinador de sesión, `AuthContext.tsx`, `authEvents.ts`, `exportHelpers.ts`, pruebas de bootstrap, refresh, logout y guardado de cuenta.

**Interfaz de A que espera:** A4, `e2e/` con varias pestañas, Caddy de prueba HTTPS y límites configurables. A2, `testDb` para ensayar el protocolo con el servidor del incremento 8. La unidad de coordinación puede desarrollarse antes, pero no se declara integrado el protocolo sin ambos extremos.

**Pruebas que lo bloquean:** bootstrap y múltiples 401, dos pestañas con la misma cookie, fallo de red y respuesta perdida, entorno sin Web Locks/BroadcastChannel y cierre acotado. Conservar época de `tokenStore`; refresh tardío lanza `SessionClosedError`, sin token, usuario, reintento ni aviso de sesión expirada. Logout sale inmediatamente, sin esperar acceso, con tres segundos de máximo y limpieza incondicional; el login espera todos los logouts registrados durante la espera. Guardar cuenta actualiza identidad sin revivir una época cerrada. Conservar logout por cookie con CSRF y Bearer opcional hasta su adaptación del 8.

## Incremento 8. Sesiones persistidas y rotación de refresh

**Goal:** B-M2, acceso de diez minutos y sesión de siete días absolutos, digests de refresh, rotación transaccional, versión de autenticación y revocación consultadas en cada petición.

**Files:** nueva migración de sesiones, servicios/repositorios de sesión, `auth.controller.ts`, `middleware/auth.ts`, `accountController.ts`, cookies, limpieza y pruebas HTTP de autenticación.

**Interfaz de A que espera:** A2, runner, ledger y `testDb`; A4, Caddy HTTPS y `e2e/` para cookies. Configuración de secretos de A, sin copiar valores a fixtures.

**Pruebas que lo bloquean:** algoritmo, issuer, audience y propósito; JWT antiguo rechazado; fallo PostgreSQL devuelve error temporal; refresh concurrente, rollback, vencimiento absoluto y reutilización. Dentro de cinco segundos, conflicto sin emitir token ni cambiar cookie; fuera, revocar familia. Logout con cookie vigente o digest consumido retenido, sin Bearer obligatorio, con `X-Requested-With` y origen permitido; Bearer opcional válido revoca además su sesión sin blacklist de JWT en claro. Serializar logout/rotación y login/cambio de contraseña con bloqueo usuario, sesión, token. Cookies Secure, HttpOnly, SameSite=Strict, host-only y rutas exactas sobre HTTPS.

## Incremento 9. Reset atómico y revocación conjunta

**Goal:** Tokens de reset aleatorios con digest y una hora, emisión que invalida hermanos, consumo condicional y cambio de contraseña con incremento de versión y revocación de sesiones en una sola transacción.

**Files:** migración de reset si B-M2 no reservó ya sus tablas, `passwordController.ts`, servicio de recuperación, limpieza por lotes, `ResetPassword.tsx`, correo y pruebas de reset.

**Interfaz de A que espera:** A2, `testDb` y runner; A4, Mailpit y `e2e/` con HTTPS. Mantener el transporte del incremento 2.

**Pruebas que lo bloquean:** exactamente un éxito entre dos consumos concurrentes, emisión frente a consumo, rollback ante fallo, hermanos inválidos y sesiones antiguas denegadas, comprobación previa sin consumo, limpieza que conserva digests necesarios. Navegador distingue enlace inválido, 429 y fallo temporal; token ausente de URL de petición, referrer, logs y artefactos. No volver a habilitar el path de reset.

## Incremento 10. Inventario, registro y relleno de adjuntos

**Goal:** B-M6 con registro, asociaciones con FKs, estados y contabilidad; inventario físico y relleno reanudable, sin publicar objetos sin validar. Ampliar el preflight conservando su contrato agregado.

**Files:** `preflightB.ts`, nuevo programa de relleno, migraciones de adjuntos y presupuestos, repositorios de asociaciones, fixtures de archivos sintéticos y pruebas de imagen/plataforma.

**Interfaz de A que espera:** A2, `UPLOADS_DIR`, volumen persistente, runner, `schema_migrations`, `testDb` y PostgreSQL real; imagen de A con Node 24, Alpine y aarch64 para el ensayo de biblioteca. A4 se consume después para navegación de medios.

**Pruebas que lo bloquean:** referencias locales inequívocas, ámbito, orden, referencias múltiples, cuarentena de ambiguos y huérfanos, symlinks y escapes rechazados, reanudación después de cada transición, idempotencia y recuentos de bytes. Instalación y recodificación de `sharp` candidata en aarch64 Alpine, orientación y transparencia. Capacidad para originales, canónicos, temporales y copia. El presupuesto global y margen los fija Nix a partir del preflight, sin inventarlos.

## Incremento 11. Medios autorizados y retirada de estáticos

**Goal:** Rutas con contexto y adjunto, cookie de medios de cinco minutos vinculada a sesión, frontend con descriptores relativos y renovación coordinada. Retirar todos los accesos estáticos; desplegar solo junto con la recodificación del 12.

**Files:** nuevas rutas/controladores de medios, cookie y comprobación `/api/media/session`, `backend/src/index.ts`, `frontend/nginx.conf`, helpers y componentes de imágenes, impresión y perfiles, API de descriptores y pruebas HTTP/navegador.

**Interfaz de A que espera:** A2, `UPLOADS_DIR`, runner y `testDb`; A4, Caddy HTTPS de prueba, `e2e/` y nginx. B no modifica Caddy. Usa el coordinador del 7 y sesiones del 8.

**Pruebas que lo bloquean:** anónimo/revocado/ajeno, permiso sin imágenes, papelera, expulsión, cambio de id, perfil entre colaboradores actuales y pendientes solo propios. GET, HEAD y condicionales autorizan antes de abrir; rangos rechazados después de autorización; `private, no-store`, sin ETag, `nosniff` y CORP. `/uploads`, `/note-images` y alias no sirven archivos ni mediante fallback SPA. Una imagen fallida consulta sesión una vez; permiso denegado no genera bucles; logout y cambio de cuenta desmontan imágenes y cancelan impresión. Quitar la compatibilidad de rutas históricas de 3 y 4.

## Incremento 12. Recodificación, cuotas y borrado persistente

**Goal:** Decodificación completa y salida canónica sin metadatos, reservas atómicas, pendientes de 24 horas, cola `file_deletion_jobs`, worker idempotente y controles de añadir/quitar adjuntos por id.

**Files:** servicio de subidas y decodificador acotado, repositorios de cuotas/reservas/asociaciones, worker, migraciones complementarias B-M6, middleware multipart, servicios y componentes de edición de imágenes, pruebas de fallos y reinicios.

**Interfaz de A que espera:** A2, `UPLOADS_DIR`, runner, `testDb`, PostgreSQL e imagen de ejecución; A4, `e2e/`, Caddy y límites configurables. Consumo global aprobado por Nix antes de producción.

**Pruebas que lo bloquean:** JPEG/PNG/WebP estáticos y GIF de una imagen convertido a PNG; rechazar animación, SVG, HTML, truncados, firmas falsas y tamaños extremos. Límites 10 MiB de entrada/salida, 24 MP, 8192 por dimensión y diez adjuntos; cuotas 250 MiB cuenta y 1 GiB grupo. Reservar 10 MiB canónicos y hasta 20 MiB físicos antes de multipart, sin superar cuotas en carreras. Matar procesos en cada transición, antes/después de unlink, recuperar arrendamientos y no liberar bytes prematuramente. Ninguna referencia revive un objeto en borrado; borrado de cuenta/grupo no borra trabajos por cascada; pendientes y papelera cuentan. UI distingue formato, límite, cuota y fallo temporal.

## Incremento 13. Propiedad de grupos y baja segura

**Goal:** B-M4, propietario con FK restrictiva, autor nullable con SET NULL, transferencia y borrado con reautenticación; baja que conserva contribuciones y encola archivos personales. Retirar el bloqueo temporal del incremento 1 solo con FKs, asociaciones y cola activas.

**Files:** migración de grupos y vistas, controladores CRUD/miembros/notas y cuenta, servicios de bloqueos, `Groups.tsx`, `GroupOfMembersList.tsx`, pantalla de ajustes y pruebas de propiedad/bajas.

**Interfaz de A que espera:** A2, runner y `testDb`; A4, `e2e/` para transferencia, confirmaciones, salida y baja. Consume registros y worker de 10 a 12.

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

**Pruebas que lo bloquean:** 26 cuentas tras una IP, diez fallos de login por cuenta y cien por IP/15 min sin contar éxitos; registro 30/h/IP; API 300/min/usuario, medios 120, búsqueda 30, subidas 20/10 min y una decodificación por usuario; techo IP 6000/min. Reset 3/h/cuenta y 100/h/IP, validación y confirmación 30/15 min/IP en cubos separados. 429 con Retry-After, origen exacto y X-Requested-With, forwarded headers falsos y salud fuera del limitador. Cabeceras del documento real, sin scripts inline/eval, sin Google Fonts/cdnjs; impresión funciona con CSP y sandbox, sin solicitudes externas ni acceso al padre por payloads. Escaneo y artefactos sin secretos. Migración vacía/antigua, checksums, relleno interrumpido y restauración real de PostgreSQL y archivos de la misma copia. Ensayo de pausa, drenaje, invalidación de sesiones/resets, verificación sintética autorizada y limpieza completa antes de reabrir. Recuperación en aislamiento, nunca reabrir estáticos públicos ni tokens antiguos; documentar pérdida de cambios posteriores a la copia, retención confirmada e IONOS pendiente.

Los once apartados anteriores son contratos de espera y aceptación, no órdenes de implementación incompletas. Cada uno tendrá su plan detallado con código, pruebas y comandos sobre las interfaces efectivamente entregadas por A. No se asignan ahora números SQL, rutas internas de `testDb` ni comandos de `e2e/` que todavía no existen.
