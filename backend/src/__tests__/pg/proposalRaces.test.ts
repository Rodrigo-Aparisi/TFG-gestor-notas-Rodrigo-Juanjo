import { PoolClient } from 'pg';
import request from 'supertest';
import { readKeyFixture, ReadKeyFixture } from '../helpers/readKeyFixture';

let f: ReadKeyFixture;
beforeEach(async () => {
  f = await readKeyFixture();
});
afterEach(async () => {
  await f.close();
});

const sql = async (text: string, values: unknown[] = []) =>
  (await f.db.pool.query(text, values)).rows;
/** Las notas con ese texto: la base de pruebas ya trae alguna. */
const withText = (content: string) => sql('SELECT 1 FROM notes WHERE content=$1', [content]);
const decide = (id: string, what: string, body: object = {}) =>
  request(f.app).post(`/api/proposals/${id}/${what}`).set(f.headers.Owner).send(body);
const askers = () => import('../../proposals/ask');
const caught = (work: Promise<unknown>) =>
  work.then(
    value => value,
    (error: Error) => error.message
  );
/** Cuántas consultas esperan ahora un bloqueo en esta base. */
const queued = async () =>
  (
    await sql(
      `SELECT count(*)::int AS n FROM pg_stat_activity
      WHERE datname=current_database() AND wait_event_type='Lock'`
    )
  )[0].n;
/** Lo que hace `first` se queda a medias hasta que lo de `second` está esperando su bloqueo. */
async function overlap<T>(
  first: (c: PoolClient) => Promise<unknown>,
  second: () => Promise<T>,
  waiting = 1
) {
  const c = await f.db.pool.connect();
  try {
    await c.query('BEGIN');
    await first(c);
    const pending = second();
    for (let i = 0; i < 200 && (await queued()) < waiting; i++) {
      await new Promise(done => setTimeout(done, 10));
    }
    expect(await queued()).toBeGreaterThanOrEqual(waiting);
    await c.query('COMMIT');
    return await pending;
  } finally {
    await c.query('ROLLBACK').catch(() => undefined);
    c.release();
  }
}

/** Con la propuesta retenida, todas las respuestas llegan a leerla antes de que una la decida. */
const together = (id: string, answers: () => Promise<request.Response>[]) =>
  overlap(
    c => c.query('SELECT 1 FROM proposals WHERE id=$1 FOR UPDATE', [id]),
    () => Promise.all(answers()),
    2
  );

it('dos Aceptar a la vez hacen una sola cosa', async () => {
  const { askNote, askChange } = await askers();
  const key = await f.addKey({ autonomy: 'propone' });
  const id = await f.addNote('Compra', { content: 'leche' });
  const note = await askNote(key, { content: 'nueva' });
  const change = await askChange(key, { id, version: 1, content: 'pan' });
  for (const [asked, body] of [
    [note, { folderId: null }],
    [change, { version: 1 }],
  ] as const) {
    const answers = await together(asked.id, () => [
      decide(asked.id, 'accept', body).then(a => a),
      decide(asked.id, 'accept', body).then(a => a),
    ]);
    expect(answers.map(a => a.status).sort()).toEqual([200, 409]);
  }
  expect(await withText('nueva')).toHaveLength(1);
  expect(await sql('SELECT version FROM notes WHERE id=$1', [id])).toEqual([{ version: 2 }]);
});

it('dos Deshacer a la vez deshacen una vez', async () => {
  const { askChange } = await askers();
  const id = await f.addNote('Compra', { content: 'leche' });
  const { id: asked } = await askChange(await f.addKey({ autonomy: 'escribe' }), {
    id,
    version: 1,
    content: 'pan',
  });
  const answers = await together(asked, () => [
    decide(asked, 'undo').then(a => a),
    decide(asked, 'undo').then(a => a),
  ]);
  expect(answers.map(a => a.status).sort()).toEqual([200, 409]);
  expect(await sql('SELECT content,version FROM notes WHERE id=$1', [id])).toEqual([
    { content: 'leche', version: 3 },
  ]);
});

it.each([
  ['quitar la llave', 'DELETE FROM read_keys WHERE id=$1'],
  ['bajarla a lee', "UPDATE read_keys SET autonomy='lee' WHERE id=$1"],
  [
    'que caduque',
    "UPDATE read_keys SET created_at='2029-12-30',expires_at='2029-12-31' WHERE id=$1",
  ],
])('%s mientras escribe: no llega a escribir', async (_name, change) => {
  const { askNote } = await askers();
  const key = await f.addKey({ autonomy: 'escribe' });
  const answer = await overlap(
    async c => {
      await c.query('SELECT 1 FROM users WHERE id=$1 FOR UPDATE', [key.userId]);
      await c.query(change, [key.keyId]);
    },
    () => caught(askNote(key, { content: 'x' }))
  );
  expect(answer).toContain('solo lee');
  expect(await withText('x')).toEqual([]);
});

it('bajarla a propone mientras escribe: queda esperando', async () => {
  const { askNote } = await askers();
  const key = await f.addKey({ autonomy: 'escribe' });
  const answer = await overlap(
    async c => {
      await c.query('SELECT 1 FROM users WHERE id=$1 FOR UPDATE', [key.userId]);
      await c.query("UPDATE read_keys SET autonomy='propone' WHERE id=$1", [key.keyId]);
    },
    () => askNote(key, { content: 'x' })
  );
  expect(answer).toMatchObject({ done: false });
  expect(await withText('x')).toEqual([]);
});

it('la nota cambia mientras el asistente escribe: baja a propuesta y no la pisa', async () => {
  const { askChange } = await askers();
  const key = await f.addKey({ autonomy: 'escribe' });
  const id = await f.addNote('Compra', { content: 'leche' });
  const answer = await overlap(
    c => c.query("UPDATE notes SET content='mío',version=2 WHERE id=$1", [id]),
    () => askChange(key, { id, version: 1, content: 'pan' })
  );
  expect(answer).toMatchObject({ done: false, stale: true });
  expect(await sql('SELECT content FROM notes WHERE id=$1', [id])).toEqual([{ content: 'mío' }]);
});

it.each([
  [
    'se comparte',
    'NOTE_SHARED',
    `INSERT INTO shared_notes(note_id,owner_id,shared_with_id)
    SELECT id,user_id,(SELECT id FROM users WHERE id<>notes.user_id LIMIT 1) FROM notes WHERE id=$1`,
  ],
  ['se tira', 'NOTE_IN_TRASH', 'UPDATE notes SET is_deleted=true,deleted_at=now() WHERE id=$1'],
  ['cambia', 'NOTE_CONFLICT', "UPDATE notes SET content='mío',version=version+1 WHERE id=$1"],
])('la nota %s mientras la persona acepta: no se toca', async (_name, code, change) => {
  const { askChange } = await askers();
  const key = await f.addKey({ autonomy: 'propone' });
  const id = await f.addNote('Compra', { content: 'leche' });
  const asked = await askChange(key, { id, version: 1, content: 'pan' });
  const answer = await overlap(
    async c => {
      await c.query('SELECT 1 FROM notes WHERE id=$1 FOR UPDATE', [id]);
      await c.query(change, [id]);
    },
    async () => await decide(asked.id, 'accept', { version: 1 })
  );
  expect(answer.status).toBe(409);
  expect(JSON.stringify(answer.body)).toContain(code);
  expect((await sql('SELECT content FROM notes WHERE id=$1', [id]))[0].content).not.toBe('pan');
});

it('borrar la carpeta mientras se acepta no deja la nota suelta ni se bloquean', async () => {
  const { askNote } = await askers();
  const folder = await f.addFolder('Casa');
  const key = await f.addKey({ autonomy: 'propone', folders: [folder] });
  const asked = await askNote(key, { content: 'x', folderId: folder });
  const answer = await overlap(
    c => c.query('DELETE FROM note_groups WHERE id=$1', [folder]),
    async () => await decide(asked.id, 'accept', { folderId: folder })
  );
  expect(answer.status).toBe(409);
  expect(await withText('x')).toEqual([]);
});

it('el tope por hora aguanta peticiones a la vez', async () => {
  const { askNote } = await askers();
  const key = await f.addKey({ autonomy: 'apunta' });
  const answers = await Promise.all(
    Array.from({ length: 25 }, (_, i) => caught(askNote(key, { content: `n${i}` })))
  );
  expect(answers.filter(a => typeof a === 'string')).toHaveLength(5);
  expect(await sql("SELECT 1 FROM notes WHERE content~'^n[0-9]+$'")).toHaveLength(20);
});
