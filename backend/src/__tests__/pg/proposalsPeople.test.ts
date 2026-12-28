import bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { PoolClient } from 'pg';
import request from 'supertest';
import { createPushJobs } from '../../push/jobs';
import { runPushJob } from '../../push/worker';
import { openSharingFixture, seedSharing, SharingFixture } from '../helpers/sharingFixture';

const MINUTE = 60_000;
const IMAGE = `![[img:${randomUUID()}]]`;
let f: SharingFixture, s: Awaited<ReturnType<typeof seedSharing>>;
beforeAll(async () => {
  f = await openSharingFixture();
});
afterAll(async () => {
  await f?.close();
});
beforeEach(async () => {
  s = await seedSharing(f);
});

const sql = async (text: string, values: unknown[] = []) =>
  (await f.db.pool.query(text, values)).rows;
type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
type Call = { body?: object; status?: number };
const call = async (
  who: string,
  method: Method,
  url: string,
  { body = {}, status = 200 }: Call = {}
) => {
  const response = await request(f.app)
    [method](url)
    .set(s.headers[who])
    .send(method === 'get' ? undefined : body);
  expect([response.status, response.body]).toEqual([status, expect.anything()]);
  return response.body;
};
const change = (over: object = {}) => ({
  version: 1,
  title: 'Sintética',
  content: 'Texto mejor',
  ...over,
});
/** Lo que propone una persona, por defecto quien solo lee. */
const send = (over: object = {}, status = 201, who = 'Reader', note = s.note) =>
  call(who, 'post', `/api/proposals/shared/${note}`, { body: change(over), status });
const sent = async (over: object = {}, who = 'Reader') =>
  (await send(over, 201, who)).proposal.id as string;
const decide = (id: string, what: string, body: object = {}, status = 200, who = 'Owner') =>
  call(who, 'post', `/api/proposals/${id}/${what}`, { body, status });
const mine = async (who = 'Reader') => (await call(who, 'get', '/api/proposals/mine')).proposals;
const waiting = async () => (await call('Owner', 'get', '/api/proposals')).waiting;
const noteNow = async () =>
  (await sql('SELECT title,content,version FROM notes WHERE id=$1', [s.note]))[0];
const UNTOUCHED = { title: 'Sintética', content: 'Texto', version: 1 };
const kept = async (id: string) => (await sql('SELECT state FROM proposals WHERE id=$1', [id]))[0];
const deleteAccount = async (who: string) => {
  const password = 'Clave-sintetica-1';
  await sql('UPDATE users SET password=$2 WHERE id=$1', [
    s.ids[who],
    await bcrypt.hash(password, 4),
  ]);
  const { deleteAccountSafely } = await import('../../services/accountDeletion');
  await deleteAccountSafely(s.ids[who], password);
};
const shareWith = (who: string) =>
  sql('INSERT INTO shared_notes(note_id,owner_id,shared_with_id) VALUES($1,$2,$3)', [
    s.note,
    s.ids.Owner,
    s.ids[who],
  ]);

describe('quién puede proponer', () => {
  it('quien no ve la nota recibe lo mismo exista o no', async () => {
    const answers = [
      await send({}, 404, 'Stranger'),
      await send({}, 404, 'Revoked'),
      await send({}, 404, 'Stranger', randomUUID()),
      // El dueño tampoco: su nota se cambia, no se propone.
      await send({}, 404, 'Owner'),
    ];
    await sql('UPDATE notes SET is_deleted=true,deleted_at=now() WHERE id=$1', [s.note]);
    answers.push(await send({}, 404));
    for (const { error } of answers) {
      expect({ code: error.code, message: error.message }).toEqual({
        code: 'NOTE_NOT_FOUND',
        message: 'Nota no encontrada',
      });
    }
    expect(await sql('SELECT 1 FROM proposals')).toEqual([]);
  });

  it('quien ya puede editar recibe que la edite, y sin sesión no se entra', async () => {
    expect((await send({}, 409, 'Editor')).error.code).toBe('CAN_EDIT');
    const anonymous = await request(f.app)
      .post(`/api/proposals/shared/${s.note}`)
      .set('Origin', 'http://localhost:3000')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send(change());
    expect(anonymous.status).toBe(401);
  });

  it('proponer no deja editar por otro camino ni decidir la propia', async () => {
    const id = await sent();
    await call('Reader', 'put', `/api/notes/shared-notes/${s.note}`, {
      body: { content: 'x', version: 1 },
      status: 403,
    });
    await call('Reader', 'put', `/api/notes/${s.note}`, {
      body: { title: 'x', content: 'x', version: 1 },
      status: 404,
    });
    for (const what of ['accept', 'reject', 'undo']) {
      for (const who of ['Reader', 'Editor', 'Stranger']) {
        await decide(id, what, {}, 404, who);
      }
    }
    expect(await noteNow()).toEqual(UNTOUCHED);
    expect(await kept(id)).toEqual({ state: 'waiting' });
  });

  it('nadie más ve la propuesta ni la retira', async () => {
    const id = await sent();
    expect(await mine('Editor')).toEqual([]);
    expect(await call('Editor', 'get', '/api/proposals')).toEqual({ waiting: [], done: [] });
    await call('Editor', 'delete', `/api/proposals/mine/${id}`, { status: 404 });
    await call('Owner', 'delete', `/api/proposals/mine/${id}`, { status: 404 });
  });
});

describe('qué se puede proponer', () => {
  it('sobre una nota que ha cambiado: devuelve la de ahora, sin las imágenes que no ve', async () => {
    await sql("UPDATE notes SET content='Otro',version=2 WHERE id=$1", [s.note]);
    const { error, note } = await send({}, 409);
    expect(error.code).toBe('NOTE_CONFLICT');
    expect(note).toMatchObject({ content: 'Otro', version: 2 });
    expect(JSON.stringify(note)).not.toContain('privada');
    expect(await sql('SELECT 1 FROM proposals')).toEqual([]);
  });

  it('sobre una nota que ha cambiado y no tiene texto: la de ahora llega vacía, no nula', async () => {
    await sql('UPDATE notes SET content=NULL,version=2 WHERE id=$1', [s.note]);
    expect((await send({}, 409)).note.content).toBe('');
  });

  it.each([
    ['sin cambios', { content: 'Texto' }],
    ['vacía', { title: ' ', content: '' }],
    ['con una imagen que no está en la nota', { content: `Texto ${IMAGE}` }],
    ['sin versión', { version: undefined }],
    ['con el título demasiado largo', { title: 'x'.repeat(201) }],
    ['con el motivo demasiado largo', { reason: 'x'.repeat(301) }],
    ['con campos de más', { can_edit: true }],
  ])('%s: no', async (_name, over) => {
    await send(over, 400);
    expect(await sql('SELECT 1 FROM proposals')).toEqual([]);
  });

  it('las imágenes que ya están se pueden quedar o quitar', async () => {
    await sql('UPDATE notes SET content=$2 WHERE id=$1', [s.note, `Texto ${IMAGE}`]);
    await send({ content: `Mejor ${IMAGE.toUpperCase().replace('IMG', 'img')}` });
    await send({ content: 'Sin ella' });
  });

  it('enviar otra sustituye la anterior, también si caducó', async () => {
    const first = await sent();
    const second = await sent({ content: 'Texto aún mejor' });
    expect(await kept(first)).toBeUndefined();
    await sql(
      `UPDATE proposals SET created_at=now()-interval '31 days',expires_at=now()-interval '1 day'`
    );
    expect(await waiting()).toEqual([]);
    expect(await mine()).toEqual([]);
    const third = await sent();
    expect(await sql('SELECT id FROM proposals')).toEqual([{ id: third }]);
    expect(second).not.toBe(third);
  });

  it('veinte por hora y persona, y retirar no devuelve el turno', async () => {
    for (let i = 0; i < 20; i++) {
      const id = await sent();
      await call('Reader', 'delete', `/api/proposals/mine/${id}`, { status: 204 });
    }
    expect((await send({}, 429)).error.code).toBe('TOO_MANY_PROPOSALS');
    await sql("UPDATE proposal_asks SET asked_at=asked_at-interval '1 hour'");
    await send();
  });

  it('cincuenta esperando por nota: la siguiente no entra, sustituir la propia sí', async () => {
    await send();
    const people = await sql(
      `INSERT INTO users(username,email,password) SELECT 'persona'||i,'p'||i||'@example.test','x'
      FROM generate_series(1,49) i RETURNING id`
    );
    await sql(
      `INSERT INTO proposals(user_id,author_id,kind,note_id,title,content,base_title,base_content,
        base_version,created_at,expires_at)
      SELECT $1,a,'change',$2,'t','c','b','b',1,now(),now()+interval '1 day'
      FROM unnest($3::uuid[]) a`,
      [s.ids.Owner, s.note, people.map(p => p.id)]
    );
    await shareWith('Stranger');
    expect((await send({}, 409, 'Stranger')).error.code).toBe('TOO_MANY_WAITING');
    await send({ content: 'Otra vez' });
  });
});

describe('la decide el dueño', () => {
  it('la ve firmada por la persona y, al aceptarla, queda en el historial con las dos', async () => {
    const id = await sent({ reason: 'Se entiende mejor' });
    expect(await waiting()).toEqual([
      expect.objectContaining({
        id,
        by: 'person',
        name: 'Reader',
        reason: 'Se entiende mejor',
        content: 'Texto mejor',
        base: { title: 'Sintética', content: 'Texto', version: 1, read: true },
      }),
    ]);
    const { proposal } = await decide(id, 'accept', { version: 1 });
    expect(proposal).toMatchObject({ state: 'accepted', by: 'person', undoable: true });
    expect(await noteNow()).toEqual({ title: 'Sintética', content: 'Texto mejor', version: 2 });
    const { versions } = await call('Owner', 'get', `/api/notes/${s.note}/history`);
    expect(versions[0]).toMatchObject({
      origin: 'proposal',
      author: 'Owner',
      proposedBy: 'Reader',
      byLevel: false,
    });
    await sql("UPDATE users SET username='Marta' WHERE id=$1", [s.ids.Reader]);
    const again = await call('Owner', 'get', `/api/notes/${s.note}/history`);
    expect(again.versions[0].proposedBy).toBe('Marta');
    await decide(id, 'undo');
    expect(await noteNow()).toEqual({ title: 'Sintética', content: 'Texto', version: 3 });
  });

  it('con la nota cambiada no pisa nada: hace falta el texto que se ve', async () => {
    const id = await sent();
    await sql("UPDATE notes SET content='Otro',version=2 WHERE id=$1", [s.note]);
    for (const version of [1, 2]) {
      const { error, note } = await decide(id, 'accept', { version }, 409);
      expect([error.code, note.content]).toEqual(['NOTE_CONFLICT', 'Otro']);
    }
    await decide(id, 'accept', { version: 2, title: 'Sintética', content: 'Otro mejor' });
    expect(await noteNow()).toEqual({ title: 'Sintética', content: 'Otro mejor', version: 3 });
  });

  it('quien propuso ve cómo quedó, y los textos solo mientras espera y ve la nota', async () => {
    const id = await sent();
    expect(await mine()).toEqual([
      expect.objectContaining({
        id,
        state: 'waiting',
        owner: 'Owner',
        title: 'Sintética',
        content: 'Texto mejor',
        note: { id: s.note, ...UNTOUCHED },
      }),
    ]);
    await decide(id, 'reject');
    expect(await mine()).toEqual([
      expect.objectContaining({
        state: 'rejected',
        content: null,
        note: { id: s.note, title: 'Sintética', version: 1, content: null },
      }),
    ]);
    await call('Reader', 'delete', `/api/proposals/mine/${id}`, { status: 409 });
    await call('Owner', 'delete', `/api/notes/${s.note}/permissions/${s.ids.Reader}`, {
      status: 204,
    });
    const [after] = await mine();
    expect(after).toMatchObject({ state: 'rejected', title: null, content: null, note: null });
    expect(JSON.stringify(after)).not.toMatch(/Sint|Texto/);
    await sql("UPDATE proposals SET decided_at=decided_at-interval '31 days'");
    expect(await mine()).toEqual([]);
  });
});

describe('la lista de quien propone', () => {
  it('salen todas las que esperan, y además las cincuenta últimas decididas', async () => {
    await sql(
      `WITH n AS (INSERT INTO notes(title,content,user_id)
        SELECT 'n','b',$1 FROM generate_series(1,55) RETURNING id)
      INSERT INTO proposals(user_id,author_id,kind,note_id,title,content,base_title,base_content,
        base_version,created_at,expires_at)
      SELECT $1,$2,'change',id,'t','c','n','b',1,now()-interval '2 days',now()+interval '1 day' FROM n`,
      [s.ids.Owner, s.ids.Reader]
    );
    await sql(
      `INSERT INTO proposals(user_id,author_id,kind,note_id,title,content,base_title,base_content,
        base_version,created_at,expires_at,state,decided_by,decided_at)
      SELECT $1,$2,'change',$3,'t','c','b','b',1,now()-interval '1 day',now()+interval '1 day',
        'rejected','person',now() FROM generate_series(1,52)`,
      [s.ids.Owner, s.ids.Reader, s.note]
    );
    const states = (await mine()).map((one: { state: string }) => one.state);
    expect(states).toEqual([...Array(55).fill('waiting'), ...Array(50).fill('rejected')]);
  });
});

describe('lo que espera se va cuando deja de tener sentido', () => {
  const permission = () => `/api/notes/${s.note}/permissions/${s.ids.Reader}`;
  it.each<[string, () => Promise<unknown>]>([
    ['quitar el permiso', () => call('Owner', 'delete', permission(), { status: 204 })],
    [
      'dejar la nota',
      () =>
        call('Reader', 'delete', `/api/notes/shared-notes/${s.note}/permission`, { status: 204 }),
    ],
    [
      'dar permiso de editar',
      () => call('Owner', 'patch', permission(), { body: { canEdit: true } }),
    ],
    [
      'compartirla otra vez con permiso de editar',
      () =>
        call('Owner', 'post', '/api/notes/share', {
          body: { noteId: s.note, recipientUserId: s.ids.Reader, canEdit: true },
        }),
    ],
  ])('%s: solo las de esa persona', async (_name, act) => {
    await shareWith('Stranger');
    const [gone, stays] = [await sent(), await sent({}, 'Stranger')];
    await act();
    expect([await kept(gone), await kept(stays)]).toEqual([undefined, { state: 'waiting' }]);
  });

  it('cambiar solo si ve las imágenes la deja', async () => {
    const id = await sent();
    await call('Owner', 'patch', permission(), { body: { includeImages: true } });
    expect(await kept(id)).toEqual({ state: 'waiting' });
  });

  it('tirar la nota se las lleva, y restaurarla no las devuelve', async () => {
    await shareWith('Stranger');
    const ids = [await sent(), await sent({}, 'Stranger')];
    await call('Owner', 'post', '/api/notes/trash', {
      body: { noteIds: [s.note], confirmShared: true },
    });
    expect(await Promise.all(ids.map(kept))).toEqual([undefined, undefined]);
  });

  it('borrar la cuenta de quien propuso borra también su nombre del historial', async () => {
    const id = await sent();
    await decide(id, 'accept', { version: 1 });
    await sent({ version: 2, content: 'Otra' });
    await deleteAccount('Reader');
    expect(await sql('SELECT 1 FROM proposals')).toEqual([]);
    const { versions } = await call('Owner', 'get', `/api/notes/${s.note}/history`);
    expect(versions[0]).toMatchObject({ author: 'Owner', proposedBy: 'Cuenta eliminada' });
    expect(JSON.stringify(await sql('SELECT * FROM note_versions'))).not.toContain('Reader');
  });

  it('borrar la cuenta del dueño se las lleva', async () => {
    await sent();
    await deleteAccount('Owner');
    expect(await sql('SELECT 1 FROM proposals')).toEqual([]);
    expect(await mine()).toEqual([]);
  });
});

describe('a la vez', () => {
  const queued = async () =>
    (
      await sql(
        `SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname=current_database() AND wait_event_type='Lock'`
      )
    )[0].n;
  const until = async (n: number) => {
    for (let i = 0; i < 300 && (await queued()) < n; i++) {
      await new Promise(done => setTimeout(done, 10));
    }
    expect(await queued()).toBeGreaterThanOrEqual(n);
  };
  const raw =
    (who: string, method: Method, url: string, body: object = {}) =>
    () =>
      request(f.app)
        [method](url)
        .set(s.headers[who])
        .send(body)
        .then(r => r.status);
  /** Con la nota retenida se ponen en fila en ese orden, y se sueltan. */
  async function inOrder(...acts: (() => Promise<number>)[]): Promise<number[]> {
    const c: PoolClient = await f.db.pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM notes WHERE id=$1 FOR UPDATE', [s.note]);
      const pending: Promise<number>[] = [];
      for (const act of acts) {
        pending.push(act());
        await until(pending.length);
      }
      await c.query('COMMIT');
      return await Promise.all(pending);
    } finally {
      await c.query('ROLLBACK').catch(() => undefined);
      c.release();
    }
  }
  const accept = (id: string) =>
    raw('Owner', 'post', `/api/proposals/${id}/accept`, { version: 1 });
  const revoke = () => raw('Owner', 'delete', `/api/notes/${s.note}/permissions/${s.ids.Reader}`);
  const allowEdit = () =>
    raw('Owner', 'patch', `/api/notes/${s.note}/permissions/${s.ids.Reader}`, { canEdit: true });

  it('dos Aceptar guardan una vez', async () => {
    const id = await sent();
    expect((await inOrder(accept(id), accept(id))).sort()).toEqual([200, 409]);
    expect((await noteNow()).version).toBe(2);
  });

  it.each([
    ['perder el acceso', revoke, 204],
    ['recibir permiso de editar', allowEdit, 200],
  ])('%s mientras se acepta: gana uno de los dos', async (_name, other, ok) => {
    const first = await sent();
    expect(await inOrder(accept(first), other())).toEqual([200, ok]);
    expect(await kept(first)).toEqual({ state: 'accepted' });
    expect((await noteNow()).version).toBe(2);

    s = await seedSharing(f);
    const second = await sent();
    expect(await inOrder(other(), accept(second))).toEqual([ok, 404]);
    expect(await kept(second)).toBeUndefined();
    expect(await noteNow()).toEqual(UNTOUCHED);
  });

  it('perder el acceso mientras se propone: no queda nada esperando', async () => {
    const propose = raw('Reader', 'post', `/api/proposals/shared/${s.note}`, change());
    expect(await inOrder(revoke(), propose)).toEqual([204, 404]);
    expect(await sql('SELECT 1 FROM proposals')).toEqual([]);
  });

  it('retirarla mientras se acepta: o se guarda o se retira, nunca a medias', async () => {
    const id = await sent();
    const [accepted, withdrawn] = await Promise.all([
      accept(id)(),
      raw('Reader', 'delete', `/api/proposals/mine/${id}`)(),
    ]);
    expect([
      [200, 409],
      [404, 204],
    ]).toContainEqual([accepted, withdrawn]);
    expect(await kept(id)).toEqual(accepted === 200 ? { state: 'accepted' } : undefined);
    expect((await noteNow()).version).toBe(accepted === 200 ? 2 : 1);
  });

  it('dos envíos a la vez dejan una', async () => {
    const propose = (content: string) =>
      raw('Reader', 'post', `/api/proposals/shared/${s.note}`, change({ content }));
    expect(await Promise.all([propose('uno')(), propose('dos')()])).toEqual([201, 201]);
    expect(await sql('SELECT state FROM proposals')).toEqual([{ state: 'waiting' }]);
  });

  it('borrar la cuenta de quien propuso mientras se acepta no se cruza', async () => {
    const id = await sent();
    const c = await f.db.pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM users WHERE id=$1 FOR UPDATE', [s.ids.Reader]);
      const pending = accept(id)();
      await until(1);
      await c.query('DELETE FROM users WHERE id=$1', [s.ids.Reader]);
      await c.query('COMMIT');
      expect(await pending).toBe(404);
    } finally {
      await c.query('ROLLBACK').catch(() => undefined);
      c.release();
    }
    expect(await noteNow()).toEqual(UNTOUCHED);
  });
});

describe('los avisos', () => {
  beforeEach(async () => {
    for (const [name, id] of Object.entries(s.ids)) {
      await sql('INSERT INTO push_settings(user_id,shared_changed) VALUES($1,true)', [id]);
      await sql(
        `INSERT INTO push_devices(user_id,kind,endpoint,p256dh,auth,name) VALUES($1,'web',$2,'p','a',$3)`,
        [id, 'https://fcm.googleapis.com/' + name, name]
      );
    }
  });
  /** Manda lo que haya en la cola dentro de tantos minutos: "a quién: título / cuerpo". */
  async function said(minutes = 0): Promise<string[]> {
    const out: string[] = [];
    const jobs = createPushJobs(f.db.pool, () => new Date(Date.now() + minutes * MINUTE + 1000));
    const send = async ({ endpoint }: { endpoint: string }, payload: string) => {
      const { title, body } = JSON.parse(payload);
      out.push(`${endpoint.split('/').pop()}: ${title} / ${body}`);
      return 'sent' as const;
    };
    while (await runPushJob({ jobs, enabled: () => true, send })) {
      // hasta vaciar la cola
    }
    return out.sort();
  }

  it('uno al dueño y uno a quien propuso, que no recibe además el de la nota', async () => {
    const id = await sent();
    expect(await said()).toEqual([
      'Owner: Reader propone un cambio en una nota / Tócalo para verlo y decidir.',
    ]);
    await decide(id, 'accept', { version: 1 });
    expect(await said()).toEqual(['Reader: Owner ha aceptado tu propuesta / Tócalo para verlo.']);
    // El de la nota cambiada, a la hora, solo para quien no la propuso.
    expect(await said(61)).toEqual(['Editor: Owner ha cambiado una nota / Sintética']);
  });

  it('la rechazada también se dice', async () => {
    const id = await sent();
    await said();
    await decide(id, 'reject');
    expect(await said(61)).toEqual([
      'Reader: Owner no ha aceptado tu propuesta / Tócalo para verlo.',
    ]);
  });

  it('con los títulos apagados no dice quién', async () => {
    await sql('UPDATE push_settings SET show_title=false,shared_changed=false');
    const id = await sent();
    expect(await said()).toEqual(['Owner: Alguien te propone algo / Desbloquea para verlo']);
    await decide(id, 'reject');
    expect(await said()).toEqual(['Reader: Han respondido a tu propuesta / Desbloquea para verlo']);
  });

  it('retirada o decidida antes de salir: no se envía', async () => {
    const withdrawn = await sent();
    await call('Reader', 'delete', `/api/proposals/mine/${withdrawn}`, { status: 204 });
    expect(await said(61)).toEqual([]);
    const decided = await sent();
    await decide(decided, 'reject');
    expect(await said()).toEqual([
      'Reader: Owner no ha aceptado tu propuesta / Tócalo para verlo.',
    ]);
  });
});

it('la 030 se puede repetir con propuestas de personas ya guardadas', async () => {
  const rules = () =>
    sql(
      `SELECT conrelid::regclass::text AS t,conname AS name,pg_get_constraintdef(oid) AS rule FROM pg_constraint
      WHERE conrelid::regclass::text IN ('proposals','proposal_asks','push_jobs','note_versions')
      UNION ALL SELECT tablename,indexname,indexdef FROM pg_indexes
      WHERE tablename IN ('proposals','proposal_asks','push_jobs','note_versions') ORDER BY 1,2,3`
    );
  const id = await sent();
  await decide(id, 'accept', { version: 1 });
  await sent({ version: 2, content: 'Otra' });
  const before = await rules();
  const file = join(__dirname, '../../../migrations/030_propuestas_de_personas.sql');
  await sql(readFileSync(file, 'utf8'));
  expect(await rules()).toEqual(before);
});
