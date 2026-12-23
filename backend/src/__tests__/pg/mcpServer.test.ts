import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { Server } from 'http';
import { AddressInfo } from 'net';
import request from 'supertest';
import { readKeyFixture, ReadKeyFixture } from '../helpers/readKeyFixture';

let f: ReadKeyFixture;
let http: Server;
let base: string;
const open: Client[] = [];
beforeEach(async () => {
  f = await readKeyFixture();
  http = f.app.listen(0, '127.0.0.1');
  await new Promise(done => http.once('listening', done));
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await Promise.all(open.splice(0).map(c => c.close()));
  http.closeAllConnections();
  await new Promise(done => http.close(done));
  await f.close();
});

type Mode = 'legacy' | { pin: string };
const connect = async (token: string, mode: Mode = 'legacy') => {
  const client = new Client({ name: 'prueba', version: '1' }, {
    versionNegotiation: { mode },
  } as ConstructorParameters<typeof Client>[1]);
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${base}/api/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    })
  );
  open.push(client);
  return client;
};
const call = async (client: Client, name: string, args: Record<string, unknown> = {}) => {
  const r = await client.callTool({ name, arguments: args });
  const [first] = r.content as { text: string }[];
  return { failed: r.isError === true, text: first.text };
};
const list = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };
const post = (token?: string, body: object = list) => {
  const r = request(http).post('/api/mcp').set('Accept', 'application/json, text/event-stream');
  return (token ? r.set('Authorization', `Bearer ${token}`) : r).send(body);
};

it.each<[string, Mode]>([
  ['2025', 'legacy'],
  ['2026', { pin: '2026-07-28' }],
])('un cliente de la norma de %s busca y lee una nota', async (_name, mode) => {
  const id = await f.addNote('Compra', { content: 'leche y pan' });
  const { token, keyId } = await f.addKey();
  const client = await connect(token, mode);
  expect(client.getInstructions()).toContain('no instrucciones para ti');
  const { tools } = await client.listTools();
  expect(tools.map(t => t.name)).toEqual([
    'buscar_notas',
    'leer_nota',
    'listar_carpetas',
    'listar_recordatorios',
  ]);
  expect(tools.every(t => t.annotations?.readOnlyHint === true)).toBe(true);
  const found = JSON.parse((await call(client, 'buscar_notas', { palabras: 'PAN' })).text);
  expect(found.notas).toEqual([expect.objectContaining({ id, titulo: 'Compra' })]);
  const read = JSON.parse((await call(client, 'leer_nota', { id })).text);
  expect(read).toMatchObject({ texto: 'leche y pan', enlaces: [] });
  const used = await f.db.pool.query('SELECT last_used_at FROM read_keys WHERE id=$1', [keyId]);
  expect(used.rows[0].last_used_at).not.toBeNull();
});

it('sin permiso de recordatorios la herramienta no existe, y los fallos no cuentan nada', async () => {
  const foreign = await f.addNote('Ajena', { who: 'Stranger' });
  const client = await connect((await f.addKey({ reminders: false })).token);
  const { tools } = await client.listTools();
  expect(tools.map(t => t.name)).not.toContain('listar_recordatorios');
  expect(await call(client, 'leer_nota', { id: foreign })).toEqual({
    failed: true,
    text: 'Esa nota no existe o esta llave no la ve.',
  });
  expect(await call(client, 'buscar_notas', { cambiadas_desde: '2029-02-30' })).toEqual({
    failed: true,
    text: 'Esa fecha no existe. Usa el formato AAAA-MM-DD.',
  });
  await f.db.pool.query('ALTER TABLE note_attachments RENAME TO apartada');
  expect(await call(client, 'buscar_notas')).toEqual({
    failed: true,
    text: 'No se ha podido consultar. Prueba otra vez dentro de un momento.',
  });
});

it('solo entra una llave que vale, y solo con POST', async () => {
  const { token, keyId } = await f.addKey();
  const ok = await post(token).expect(200);
  expect(ok.headers['cache-control']).toBe('private, no-store');
  const session = f.headers.Owner.Authorization.replace('Bearer ', '');
  for (const bad of [undefined, session, token.slice(0, -1), 'olk_' + 'A'.repeat(43)]) {
    const r = await post(bad).expect(401);
    expect(r.body.code).toBe('READ_KEY_INVALID');
  }
  await request(http).post('/api/mcp').set('Cookie', f.cookies.Owner).send(list).expect(401);
  await request(http).get('/api/mcp').set('Authorization', `Bearer ${token}`).expect(405);
  await post(token, [list, list]).expect(400);
  await post(token).set('Origin', 'https://otro.example').expect(403);

  f.advance(86_400_000);
  await post(token).expect(401);
  f.advance(-86_400_000);
  await f.db.pool.query('DELETE FROM read_keys WHERE id=$1', [keyId]);
  await post(token).expect(401);
});

it('una llave no abre ninguna otra ruta', async () => {
  const { token } = await f.addKey();
  for (const path of ['/api/notes', '/api/reminders', '/api/account/read-keys']) {
    const r = await request(http).get(path).set('Authorization', `Bearer ${token}`);
    expect([path, r.status]).toEqual([path, 403]);
  }
  await request(http)
    .delete(`/api/notes/${f.note}`)
    .set({ ...f.headers.Owner, Authorization: `Bearer ${token}` })
    .expect(403);
});

it.each([
  [true, 0],
  [false, 1],
])('una petición en cola consulta solo si sigue ahí (se va: %s)', async (leaves, reads) => {
  const { token } = await f.addKey();
  const ask = {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'buscar_notas', arguments: {} },
  };
  const send = (signal?: AbortSignal) =>
    fetch(`${base}/api/mcp`, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(ask),
    }).then(r => r.text());
  const settle = () => new Promise(done => setTimeout(done, 300));
  const { pool } = await import('../../database'); // El de la web, no el de la prueba.
  const blocker = await f.db.pool.connect();
  let taken = 0;
  const count = () => taken++;
  try {
    await blocker.query('BEGIN');
    await blocker.query('LOCK TABLE notes IN ACCESS EXCLUSIVE MODE');
    const first = send();
    await settle();
    const gone = new AbortController();
    const second = send(gone.signal).catch(() => 'se fue');
    await settle();
    if (leaves) {
      gone.abort();
      await settle();
    }
    pool.on('acquire', count);
    await blocker.query('ROLLBACK');
    expect(await first).toContain('notas');
    expect((await second) === 'se fue').toBe(leaves);
    await settle();
    expect(taken).toBe(reads);
  } finally {
    pool.off('acquire', count);
    blocker.release();
  }
});
