import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { readFileSync } from 'fs';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { join } from 'path';
import request from 'supertest';
import { createPushJobs } from '../../push/jobs';
import { runPushJob } from '../../push/worker';
import { readKeyFixture, ReadKeyFixture } from '../helpers/readKeyFixture';

const DAY = 86_400_000;
let f: ReadKeyFixture;
let http: Server;
const open: Client[] = [];
beforeEach(async () => {
  f = await readKeyFixture();
  http = f.app.listen(0, '127.0.0.1');
  await new Promise(done => http.once('listening', done));
});
afterEach(async () => {
  await Promise.all(open.splice(0).map(c => c.close()));
  http.closeAllConnections();
  await new Promise(done => http.close(done));
  await f.close();
});

const sql = async (text: string, values: unknown[] = []) =>
  (await f.db.pool.query(text, values)).rows;
/** Las notas con ese texto: la base de pruebas ya trae alguna. */
const withText = (content: string) => sql('SELECT 1 FROM notes WHERE content=$1', [content]);
const share = (id: string) =>
  sql('INSERT INTO shared_notes(note_id,owner_id,shared_with_id) VALUES($1,$2,$3)', [
    id,
    f.ids.Owner,
    f.ids.Stranger,
  ]);
const connect = async (token: string) => {
  const client = new Client({ name: 'prueba', version: '1' }, {
    versionNegotiation: { mode: 'legacy' },
  } as ConstructorParameters<typeof Client>[1]);
  const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/api/mcp`;
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    })
  );
  open.push(client);
  return client;
};
/** Lo que responde la herramienta; si falla, su texto. */
const ask = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const { text } = (r.content as { text: string }[])[0];
  return r.isError ? text : JSON.parse(text);
};
const assistant = async (autonomy: string, more: Parameters<ReadKeyFixture['addKey']>[0] = {}) => {
  const key = await f.addKey({ autonomy, ...more });
  return { ...key, client: await connect(key.token) };
};
const web = async (
  method: 'get' | 'post',
  path = '',
  { body = {}, status = 200, who = 'Owner' }: { body?: object; status?: number; who?: string } = {}
) => {
  const response = await request(f.app)
    [method](`/api/proposals${path}`)
    .set(f.headers[who])
    .send(method === 'get' ? undefined : body);
  expect(response.body).toEqual(expect.anything());
  expect(response.status).toBe(status);
  return response.body;
};
const noteOf = async (id: string) =>
  (await sql('SELECT title,content,version,is_deleted AS trashed FROM notes WHERE id=$1', [id]))[0];
const history = (id: string) =>
  sql(
    'SELECT title,content,origin,proposed_by,by_level FROM note_versions WHERE note_id=$1 ORDER BY id',
    [id]
  );

it('las herramientas dependen del nivel, y las que guardan no dicen que solo leen', async () => {
  const names = async (autonomy: string, reminders = true) => {
    const { client } = await assistant(autonomy, { reminders });
    const { tools } = await client.listTools();
    return tools
      .filter(t => /propo|propues/.test(t.name))
      .map(t => [t.name, t.annotations?.readOnlyHint, t.annotations?.destructiveHint]);
  };
  expect(await names('lee')).toEqual([]);
  const all = (destroys: boolean) => [
    ['proponer_nota', false, false],
    ['proponer_cambio', false, destroys],
    ['proponer_recordatorio', false, false],
    ['mis_propuestas', true, false],
  ];
  expect(await names('propone')).toEqual(all(false));
  expect(await names('escribe')).toEqual(all(true));
  expect((await names('apunta', false)).map(([name]) => name)).not.toContain(
    'proponer_recordatorio'
  );
});

it('propone: nada se guarda hasta que la persona acepta, y luego se puede deshacer', async () => {
  const id = await f.addNote('Compra', { content: 'leche' });
  const folder = await f.addFolder('Casa');
  const { client } = await assistant('propone');
  const { version } = await ask(client, 'leer_nota', { id });
  const change = await ask(client, 'proponer_cambio', {
    id,
    version,
    texto: 'leche y pan',
    motivo: 'Faltaba el pan',
  });
  expect(change).toMatchObject({ estado: 'esperando' });
  const fresh = await ask(client, 'proponer_nota', {
    titulo: 'Ideas',
    texto: 'una',
    carpeta: folder,
  });
  const bell = await ask(client, 'proponer_recordatorio', {
    titulo: 'Llamar',
    dia: '2030-02-01',
    hora: '10:30',
    nota: id,
  });
  expect(await noteOf(id)).toMatchObject({ content: 'leche', version });
  expect(await sql("SELECT 1 FROM notes WHERE title='Ideas'")).toEqual([]);
  expect(await sql('SELECT 1 FROM reminders')).toEqual([]);

  const { waiting, done } = await web('get');
  expect(done).toEqual([]);
  expect(waiting.map((p: { id: string }) => p.id).sort()).toEqual(
    [change.id, fresh.id, bell.id].sort()
  );
  const listed = (which: { id: string }) => waiting.find((p: { id: string }) => p.id === which.id);
  expect(listed(change)).toMatchObject({
    kind: 'change',
    by: 'assistant',
    name: 'Prueba',
    reason: 'Faltaba el pan',
    content: 'leche y pan',
    base: { title: 'Compra', content: 'leche', version, read: true },
    note: { id, title: 'Compra', content: 'leche', version, trashed: false },
    decidedBy: null,
    undoable: false,
  });
  expect(listed(fresh)).toMatchObject({ folder: { id: folder, name: 'Casa' }, note: null });
  expect(listed(bell)).toMatchObject({
    reminder: { id: null, dateTime: '2030-02-01T09:30:00.000Z', hasTime: true },
    note: { id, content: null },
  });
  expect((await web('get', '', { who: 'Stranger' })).waiting).toEqual([]);
  await web('post', `/${change.id}/accept`, { who: 'Stranger', body: { version }, status: 404 });

  await web('post', `/${change.id}/accept`, { status: 400 });
  const { proposal } = await web('post', `/${change.id}/accept`, { body: { version } });
  expect(proposal).toMatchObject({ state: 'accepted', decidedBy: 'person', undoable: true });
  expect(await noteOf(id)).toMatchObject({ content: 'leche y pan', version: version + 1 });
  expect((await history(id)).pop()).toEqual({
    title: 'Compra',
    content: 'leche y pan',
    origin: 'proposal',
    proposed_by: 'Prueba',
    by_level: false,
  });
  const again = await web('post', `/${change.id}/accept`, { body: { version }, status: 409 });
  expect(again.error.code).toBe('PROPOSAL_DECIDED');
  expect((await web('post', `/${change.id}/undo`)).proposal).toMatchObject({
    state: 'undone',
    undoable: false,
  });
  expect((await noteOf(id)).content).toBe('leche');

  const made = (await web('post', `/${fresh.id}/accept`, { body: { folderId: folder } })).proposal;
  expect(made).toMatchObject({ undoable: true, note: { title: 'Ideas' } });
  expect(await sql('SELECT note_id FROM note_group_items WHERE group_id=$1', [folder])).toEqual([
    { note_id: made.note.id },
  ]);
  await web('post', `/${fresh.id}/undo`);
  expect((await noteOf(made.note.id)).trashed).toBe(true);

  const rang = (await web('post', `/${bell.id}/accept`)).proposal;
  expect(rang).toMatchObject({ undoable: true, reminder: { id: expect.any(String) } });
  expect(await sql('SELECT title,note_id,send_push FROM reminders')).toEqual([
    { title: 'Llamar', note_id: id, send_push: true },
  ]);
  await web('post', `/${bell.id}/undo`);
  expect(await sql('SELECT 1 FROM reminders')).toEqual([]);

  const { propuestas } = await ask(client, 'mis_propuestas');
  expect(propuestas.map((p: { estado: string }) => p.estado)).toEqual(Array(3).fill('deshecha'));
});

it('si la carpeta que se veía ya no está, la nota no entra hasta verla sin carpeta', async () => {
  const folder = await f.addFolder('Casa');
  const { client } = await assistant('propone');
  const { id } = await ask(client, 'proponer_nota', { texto: 'sin sitio', carpeta: folder });
  await sql('DELETE FROM note_groups WHERE id=$1', [folder]);
  for (const body of [{ folderId: folder }, {}]) {
    const { error } = await web('post', `/${id}/accept`, { body, status: 409 });
    expect(error.code).toBe('PROPOSAL_FOLDER_CHANGED');
  }
  expect(await withText('sin sitio')).toEqual([]);
  const { waiting } = await web('get');
  expect(waiting).toMatchObject([{ id, folder: null }]);
  await web('post', `/${id}/accept`, { body: { folderId: null } });
  expect(await withText('sin sitio')).toHaveLength(1);
});

it('rechazar no toca nada y no se puede deshacer ni aceptar después', async () => {
  const { client } = await assistant('propone');
  const { id } = await ask(client, 'proponer_nota', { texto: 'hola' });
  expect((await web('post', `/${id}/reject`)).proposal.state).toBe('rejected');
  await web('post', `/${id}/accept`, { status: 409 });
  const undo = await web('post', `/${id}/undo`, { status: 409 });
  expect(undo.error.code).toBe('PROPOSAL_NOT_UNDOABLE');
  expect(await withText('hola')).toEqual([]);
  expect(await web('get')).toEqual({ waiting: [], done: [] });
  expect((await ask(client, 'mis_propuestas')).propuestas[0].estado).toBe('rechazada');
});

it('apunta: lo nuevo se guarda al momento y los cambios esperan', async () => {
  const id = await f.addNote('Compra', { content: 'leche' });
  const { client } = await assistant('apunta');
  const made = await ask(client, 'proponer_nota', { titulo: 'Ideas', texto: 'una' });
  expect(made).toMatchObject({ estado: 'hecha', nota: expect.any(String) });
  expect(await history(made.nota)).toEqual([
    { title: 'Ideas', content: 'una', origin: 'proposal', proposed_by: 'Prueba', by_level: true },
  ]);
  expect(
    await ask(client, 'proponer_recordatorio', { titulo: 'Hoy', dia: '2030-01-01' })
  ).toMatchObject({ estado: 'hecha' });
  expect(await ask(client, 'proponer_cambio', { id, version: 1, texto: 'pan' })).toMatchObject({
    estado: 'esperando',
  });
  const { waiting, done } = await web('get');
  expect(waiting).toHaveLength(1);
  expect(done).toHaveLength(2);
  expect(done[0]).toMatchObject({ decidedBy: 'level', undoable: true });
});

it('escribe: guarda, pero nunca encima de lo que cambió después de leerlo', async () => {
  const id = await f.addNote('Compra', { content: 'leche' });
  const { client } = await assistant('escribe');
  expect(await ask(client, 'proponer_cambio', { id, version: 1, texto: 'pan' })).toMatchObject({
    estado: 'hecha',
  });
  const stale = await ask(client, 'proponer_cambio', { id, version: 1, texto: 'huevos' });
  expect(stale).toMatchObject({ estado: 'esperando' });
  expect(stale.mensaje).toContain('ha cambiado');
  // El texto que leyó ya no está: la web no puede fiarse de esa comparación.
  expect((await web('get')).waiting[0].base).toMatchObject({
    content: 'pan',
    version: 1,
    read: false,
  });
  expect(await noteOf(id)).toMatchObject({ content: 'pan', version: 2 });

  const refused = await web('post', `/${stale.id}/accept`, { body: { version: 2 }, status: 409 });
  expect(JSON.stringify(refused)).toContain('pan');
  expect((await noteOf(id)).content).toBe('pan');
  // Con el texto que deja la persona, visto el de ahora, sí.
  const final = { version: 2, title: 'Compra', content: 'pan y huevos' };
  await web('post', `/${stale.id}/accept`, { body: final });
  expect(await noteOf(id)).toMatchObject({ content: 'pan y huevos', version: 3 });
});

it('aceptar y deshacer no pisan un cambio posterior', async () => {
  const id = await f.addNote('Compra', { content: 'leche' });
  const { client } = await assistant('propone');
  const one = await ask(client, 'proponer_cambio', { id, version: 1, texto: 'pan' });
  await web('post', `/${one.id}/accept`, { body: { version: 1 } });
  await sql("UPDATE notes SET content='mío',version=version+1 WHERE id=$1", [id]);
  expect((await web('get')).done[0].undoable).toBe(false);
  const undo = await web('post', `/${one.id}/undo`, { status: 409 });
  expect(JSON.stringify(undo)).toContain('mío');
  expect((await noteOf(id)).content).toBe('mío');

  const bell = await ask(client, 'proponer_recordatorio', { titulo: 'A', dia: '2030-03-01' });
  await web('post', `/${bell.id}/accept`);
  await sql("UPDATE reminders SET title='B',updated_at=updated_at+interval '1 second'");
  await web('post', `/${bell.id}/undo`, { status: 409 });
  expect(await sql('SELECT title FROM reminders')).toEqual([{ title: 'B' }]);
});

it('cambiar el título de la nota de un día no le quita su día, ni al deshacer', async () => {
  const id = await f.addNote('Navidad', { content: 'turrón' });
  const folder = await f.addFolder('Diario', [id]);
  await sql("UPDATE note_groups SET kind='diary' WHERE id=$1", [folder]);
  await sql("UPDATE notes SET diary_day='2026-12-24' WHERE id=$1", [id]);
  const day = async () =>
    (await sql('SELECT diary_day::text AS day FROM notes WHERE id=$1', [id]))[0].day;
  const { client } = await assistant('propone');
  const { id: asked } = await ask(client, 'proponer_cambio', {
    id,
    version: 1,
    titulo: 'Nochebuena',
    texto: 'turrón',
  });
  await web('post', `/${asked}/accept`, { body: { version: 1 } });
  expect(await day()).toBe('2026-12-24');
  await web('post', `/${asked}/undo`);
  expect(await day()).toBe('2026-12-24');
});

it('una llave no toca lo que no ve, lo compartido ni lo de la papelera, ni sale de sus carpetas', async () => {
  const inside = await f.addNote('Dentro', { content: 'a' });
  const outside = await f.addNote('Fuera', { content: 'a' });
  const foreign = await f.addNote('Ajena', { content: 'a', who: 'Stranger' });
  const trashed = await f.addNote('Tirada', { content: 'a', deleted: true });
  const shared = await f.addNote('Compartida', { content: 'a' });
  await share(shared);
  const mine = await f.addFolder('Mía', [inside, trashed, shared]);
  const other = await f.addFolder('Otra', [outside]);
  const { client } = await assistant('escribe', { folders: [mine] });
  for (const id of [outside, foreign, trashed, shared]) {
    expect(await ask(client, 'proponer_cambio', { id, version: 1, texto: 'b' })).toMatch(
      /no la ve|compartida/
    );
    expect(
      await ask(client, 'proponer_recordatorio', { titulo: 'x', dia: '2030-02-02', nota: id })
    ).toMatch(/no la ve|compartida/);
  }
  expect(await ask(client, 'proponer_nota', { texto: 'x' })).toContain('en cuál va');
  expect(await ask(client, 'proponer_nota', { texto: 'x', carpeta: other })).toContain('no la ve');
  expect(await sql('SELECT 1 FROM proposals')).toEqual([]);
  expect(await sql("SELECT 1 FROM notes WHERE content='b'")).toEqual([]);
  expect(await ask(client, 'proponer_nota', { texto: 'x', carpeta: mine })).toMatchObject({
    estado: 'hecha',
  });
});

it('al aceptar se comprueba otra vez: compartida, en la papelera o fuera de sus carpetas', async () => {
  const id = await f.addNote('Compra', { content: 'leche' });
  const folder = await f.addFolder('Casa', [id]);
  const { client } = await assistant('propone', { folders: [folder] });
  const asked = await ask(client, 'proponer_cambio', { id, version: 1, texto: 'pan' });
  const code = async () =>
    (await web('post', `/${asked.id}/accept`, { body: { version: 1 }, status: 409 })).error.code;
  await share(id);
  expect(await code()).toBe('NOTE_SHARED');
  await sql('DELETE FROM shared_notes');
  await sql('UPDATE notes SET is_deleted=true,deleted_at=now() WHERE id=$1', [id]);
  expect(await code()).toBe('NOTE_IN_TRASH');
  await sql('UPDATE notes SET is_deleted=false,deleted_at=NULL WHERE id=$1', [id]);
  await sql('DELETE FROM note_group_items');
  expect(await code()).toBe('PROPOSAL_OUT_OF_REACH');
  expect((await noteOf(id)).content).toBe('leche');
});

it('lo que la llave no ve de una nota no se pierde ni se inventa', async () => {
  const hidden = await f.addNote('Secreta', { who: 'Stranger' });
  const id = await f.addNote('Con enlace', { content: `mira [[${hidden}]]` });
  const { client } = await assistant('escribe');
  const { texto } = await ask(client, 'leer_nota', { id });
  expect(await ask(client, 'proponer_cambio', { id, version: 1, texto: `${texto}!` })).toContain(
    'Solo se puede cambiar el título'
  );
  expect(await ask(client, 'proponer_cambio', { id, version: 1, titulo: 'Otro' })).toMatchObject({
    estado: 'hecha',
  });
  expect(await noteOf(id)).toMatchObject({ title: 'Otro', content: `mira [[${hidden}]]` });
  expect(await ask(client, 'proponer_nota', { texto: '![[img:x]]' })).toContain('imágenes');
});

it('lo que no vale se dice y no queda nada guardado', async () => {
  const id = await f.addNote('Compra', { content: 'leche' });
  const { client } = await assistant('escribe');
  const wrong: [string, object, RegExp][] = [
    ['proponer_nota', { titulo: ' ', texto: '' }, /vacía/],
    ['proponer_nota', { texto: 'a\0b' }, /no se puede guardar/],
    ['proponer_cambio', { id, version: 1, texto: 'leche' }, /nada que cambiar/],
    ['proponer_cambio', { id, version: 7, texto: 'pan' }, /leer_nota/],
    ['proponer_cambio', { id, version: 1, titulo: '', texto: '' }, /vacía/],
    ['proponer_recordatorio', { titulo: 'a', dia: '2029-12-31' }, /ya ha pasado/],
    ['proponer_recordatorio', { titulo: 'a', dia: '2030-01-01', hora: '00:00' }, /ya ha pasado/],
    ['proponer_recordatorio', { titulo: 'a', dia: '0000-01-01' }, /ya ha pasado/],
    ['proponer_recordatorio', { titulo: 'a', dia: '2030-02-30' }, /no existe/],
  ];
  for (const [name, args, text] of wrong) {
    expect(await ask(client, name, args as Record<string, unknown>)).toMatch(text);
  }
  expect(await sql('SELECT 1 FROM proposals')).toEqual([]);
  expect(await sql('SELECT 1 FROM proposal_asks')).toEqual([]);
  // Cabe una nota tan larga como la que se puede escribir a mano, también con tildes.
  expect(await ask(client, 'proponer_nota', { texto: 'ñ'.repeat(50_000) })).toMatchObject({
    estado: 'hecha',
  });
  const long = await client
    .callTool({
      name: 'proponer_nota',
      arguments: { texto: 'a'.repeat(50_001) },
    })
    .catch(error => ({ isError: true, error }));
  expect(long.isError).toBe(true);
});

it('veinte por hora y llave, se haga o se proponga, y cincuenta esperando por cuenta', async () => {
  const { client, keyId } = await assistant('apunta');
  const { askNote } = await import('../../proposals/ask');
  const scope = { keyId, userId: f.ids.Owner };
  for (let i = 0; i < 20; i++) {
    await askNote(scope, { content: `n${i}` });
  }
  await sql('DELETE FROM proposals');
  expect(await ask(client, 'proponer_nota', { texto: 'otra' })).toContain('última hora');
  f.advance(3_600_001);
  expect(await ask(client, 'proponer_nota', { texto: 'otra' })).toMatchObject({ estado: 'hecha' });

  const slow = await f.addKey({ autonomy: 'propone' });
  await sql(
    `INSERT INTO proposals(user_id,key_id,key_name,asked_by,kind,title,content,created_at,expires_at)
    SELECT $1,$2,'Prueba',repeat('a',64),'note','t','c',$3,$3::timestamptz+interval '30 days'
    FROM generate_series(1,50)`,
    [f.ids.Owner, slow.keyId, f.now()]
  );
  expect(await ask(client, 'proponer_nota', { texto: 'otra' })).toContain('esperando');
});

it('la persona puede fijar otra fecha al aceptar un recordatorio que ya ha pasado', async () => {
  const { client } = await assistant('propone');
  const { id } = await ask(client, 'proponer_recordatorio', {
    titulo: 'Cita',
    dia: '2030-01-02',
    hora: '09:00',
  });
  await sql("UPDATE proposals SET remind_at='2029-12-31'");
  const late = await web('post', `/${id}/accept`, { status: 400 });
  expect(late.error.code).toBe('REMINDER_IN_PAST');
  const { proposal } = await web('post', `/${id}/accept`, {
    body: { dateTime: '2030-01-10T09:00:00+01:00', hasTime: true },
  });
  expect(proposal.reminder.dateTime).toBe('2030-01-10T08:00:00.000Z');
});

it('las propuestas mueren con su llave, con la caducidad y a los treinta días de decidirse', async () => {
  const { pruneProposals } = await import('../../proposals/list');
  const { client, keyId } = await assistant('propone');
  const waiting = await ask(client, 'proponer_nota', { texto: 'uno' });
  const decided = await ask(client, 'proponer_nota', { texto: 'dos' });
  await web('post', `/${decided.id}/accept`, { body: { folderId: null } });
  await pruneProposals(f.db.pool, f.now());
  const left = () => sql('SELECT id FROM proposals');
  await sql("UPDATE proposals SET decided_at=decided_at+interval '1 minute'");
  expect(await left()).toHaveLength(2);
  await pruneProposals(f.db.pool, new Date(+f.now() + 30 * DAY));
  expect(await left()).toEqual([{ id: decided.id }]);
  await web('post', `/${waiting.id}/accept`, { status: 404 });
  await pruneProposals(f.db.pool, new Date(+f.now() + 30 * DAY + 60_000));
  expect(await left()).toEqual([]);

  await ask(client, 'proponer_nota', { texto: 'tres' });
  await sql('DELETE FROM read_keys WHERE id=$1', [keyId]);
  expect(await left()).toEqual([]);
});

it('un aviso por cada propuesta o cosa hecha, sin nada de la nota', async () => {
  const said = async () => {
    const out: string[] = [];
    const jobs = createPushJobs(f.db.pool, () => new Date(+f.now() + 1000));
    const send = async (_to: unknown, payload: string) => {
      const { kind, title, body, url } = JSON.parse(payload);
      out.push([kind, title, body, url].join(' | '));
      return 'sent' as const;
    };
    while (await runPushJob({ jobs, enabled: () => true, send })) {
      // hasta vaciar la cola
    }
    return out.sort();
  };
  const { client } = await assistant('apunta');
  await ask(client, 'proponer_nota', { titulo: 'Sin aparatos', texto: 'x' });
  expect(await said()).toEqual([]);

  await sql('INSERT INTO push_settings(user_id) VALUES($1)', [f.ids.Owner]);
  await sql(
    `INSERT INTO push_devices(user_id,kind,endpoint,p256dh,auth,name)
    VALUES($1,'web','https://fcm.googleapis.com/x','p','a','Móvil')`,
    [f.ids.Owner]
  );
  const id = await f.addNote('Médico', { content: 'secreto' });
  await ask(client, 'proponer_nota', { titulo: 'Privado', texto: 'x', motivo: 'íntimo' });
  await ask(client, 'proponer_cambio', { id, version: 1, texto: 'otro' });
  const gone = await ask(client, 'proponer_cambio', { id, version: 1, texto: 'más' });
  await web('post', `/${gone.id}/reject`);
  expect(await said()).toEqual([
    'proposal | Prueba ha apuntado una nota | Tócalo para verlo o deshacerlo. | /proposals',
    'proposal | Prueba propone un cambio en una nota | Tócalo para verlo y decidir. | /proposals',
  ]);
  await sql('UPDATE push_settings SET show_title=false');
  await ask(client, 'proponer_nota', { titulo: 'Privado', texto: 'y' });
  expect(await said()).toEqual([
    'proposal | Un asistente ha hecho algo | Desbloquea para verlo | /proposals',
  ]);
});

it('sin sesión, sin la cabecera contra CSRF o con una llave, las rutas no abren', async () => {
  const { token, client } = await assistant('propone');
  const { id } = await ask(client, 'proponer_nota', { texto: 'x' });
  const path = `/api/proposals/${id}/accept`;
  const { 'X-Requested-With': _csrf, ...session } = f.headers.Owner as Record<string, string>;
  expect((await request(f.app).post(path).set(session).send({})).status).toBe(403);
  const byKey = await request(f.app)
    .post(path)
    .set({ Authorization: `Bearer ${token}`, 'X-Requested-With': 'XMLHttpRequest' })
    .send({});
  expect(byKey.status).toBe(403);
  expect(await withText('x')).toEqual([]);
});

it('la 026, la 029 y la 030 se pueden repetir', async () => {
  const rules = () =>
    sql(
      `SELECT conrelid::regclass::text AS t,conname,pg_get_constraintdef(oid) AS rule FROM pg_constraint
      WHERE conrelid::regclass::text IN ('proposals','proposal_asks','push_jobs','note_versions','read_keys')
      ORDER BY 1,2`
    );
  const before = await rules();
  // La 029 y la 030 amplían reglas de la 026: se repiten las tres, en su orden.
  for (const file of [
    '026_propuestas.sql',
    '029_tareas_de_grupo.sql',
    '030_propuestas_de_personas.sql',
  ]) {
    await sql(readFileSync(join(__dirname, '../../../migrations', file), 'utf8'));
  }
  expect(await rules()).toEqual(before);
});
