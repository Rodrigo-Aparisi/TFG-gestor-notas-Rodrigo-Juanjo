import bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import { PoolClient } from 'pg';
import request from 'supertest';
import { createPushJobs } from '../../push/jobs';
import { runPushJob } from '../../push/worker';
import { openSharingFixture, seedSharing, SharingFixture } from '../helpers/sharingFixture';

const MINUTE = 60_000;
const PASSWORD = 'Clave-sintetica-1';
const IMAGE = `![[img:${randomUUID()}]]`;
let f: SharingFixture, s: Awaited<ReturnType<typeof seedSharing>>;
let group: string, note: string;

const sql = async (text: string, values: unknown[] = []) =>
  (await f.db.pool.query(text, values)).rows;
/** En el grupo: su dueña, un administrador, quien creó la nota y dos miembros. Fuera queda Fuera. */
const PEOPLE = {
  Duena: 'Owner',
  Admin: 'Editor',
  Autora: 'Revoked',
  Marta: 'Reader',
  Fuera: 'Stranger',
};
const newGroup = async (name: string, owner: string): Promise<string> =>
  (
    await sql(
      `WITH g AS (INSERT INTO user_groups(name,owner_id) VALUES($1,$2) RETURNING id),
        m AS (INSERT INTO group_members(group_id,user_id,role) SELECT id,$2,'owner' FROM g)
      SELECT id FROM g`,
      [name, owner]
    )
  )[0].id;
async function seed() {
  s = await seedSharing(f);
  const hash = await bcrypt.hash(PASSWORD, 4);
  for (const [name, was] of Object.entries(PEOPLE)) {
    await sql('UPDATE users SET username=$2,password=$3 WHERE id=$1', [s.ids[was], name, hash]);
    s.ids[name] = s.ids[was];
    s.headers[name] = s.headers[was];
    delete s.ids[was];
  }
  group = await newGroup('Familia', s.ids.Duena);
  for (const [name, role] of [
    ['Admin', 'admin'],
    ['Autora', 'member'],
    ['Marta', 'member'],
  ]) {
    await join(name, role);
  }
  note = (
    await sql(
      "INSERT INTO group_notes(group_id,user_id,title,content) VALUES($1,$2,'Compra','Pan') RETURNING id",
      [group, s.ids.Autora]
    )
  )[0].id;
}
const join = (who: string, role = 'member') =>
  sql('INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,$3)', [
    group,
    s.ids[who],
    role,
  ]);
beforeAll(async () => {
  f = await openSharingFixture();
});
afterAll(async () => {
  await f?.close();
});
beforeEach(seed);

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
  title: 'Compra',
  content: 'Pan y leche',
  ...over,
});
const send = (over: object = {}, status = 201, who = 'Marta', id = note) =>
  call(who, 'post', `/api/proposals/group/${id}`, { body: change(over), status });
const sent = async (over: object = {}, who = 'Marta') =>
  (await send(over, 201, who)).proposal.id as string;
const decide = (id: string, what: string, body: object = {}, status = 200, who = 'Autora') =>
  call(who, 'post', `/api/proposals/${id}/${what}`, { body, status });
const mine = async (who = 'Marta') => (await call(who, 'get', '/api/proposals/mine')).proposals;
const listed = (who: string) => call(who, 'get', '/api/proposals');
const noteNow = async () =>
  (await sql('SELECT title,content,version FROM group_notes WHERE id=$1', [note]))[0];
const UNTOUCHED = { title: 'Compra', content: 'Pan', version: 1 };
const kept = async (id: string) => (await sql('SELECT state FROM proposals WHERE id=$1', [id]))[0];
const deleteAccount = async (who: string) => {
  const { deleteAccountSafely } = await import('../../services/accountDeletion');
  await deleteAccountSafely(s.ids[who], PASSWORD);
};
const url = (path: string) => `/api/user-groups/${group}/${path}`;

describe('quién puede proponer', () => {
  it('quien no está en el grupo recibe lo mismo exista o no la nota', async () => {
    const answers = [
      await send({}, 404, 'Fuera'),
      await send({}, 404, 'Fuera', randomUUID()),
      await send({}, 404, 'Marta', randomUUID()),
    ];
    // Una nota de grupo no entra por el camino de las compartidas, ni al revés.
    answers.push(
      await call('Marta', 'post', `/api/proposals/shared/${note}`, { body: change(), status: 404 }),
      await send({}, 404, 'Admin', s.note)
    );
    for (const { error } of answers) {
      expect({ code: error.code, message: error.message }).toEqual({
        code: 'NOTE_NOT_FOUND',
        message: 'Nota no encontrada',
      });
    }
    expect(await sql('SELECT 1 FROM proposals')).toEqual([]);
  });

  it.each([
    ['quien creó la nota', 'Autora', 'Admin'],
    ['un administrador', 'Admin', 'Autora'],
    ['la dueña', 'Duena', 'Admin'],
  ])('%s también propone, y la decide otra persona', async (_name, who, other) => {
    const id = await sent({}, who);
    await decide(id, 'accept', { version: 1 }, 404, who);
    await decide(id, 'reject', {}, 404, who);
    expect(await listed(who)).toEqual({ waiting: [], done: [] });
    expect(await noteNow()).toEqual(UNTOUCHED);
    expect((await listed(other)).waiting).toEqual([expect.objectContaining({ id, name: who })]);
    await decide(id, 'accept', { version: 1 }, 200, other);
    await decide(id, 'undo', {}, 404, who);
    expect((await noteNow()).content).toBe('Pan y leche');
    expect(await mine(who)).toEqual([expect.objectContaining({ id, owner: other })]);
  });

  it('a quien creó la nota no se le dice que decide ella', async () => {
    await sent({}, 'Autora');
    expect((await mine('Autora'))[0]).toMatchObject({ owner: null, group: { name: 'Familia' } });
  });

  it('si nadie más puede decidirla, no se guarda y se dice', async () => {
    await sql('UPDATE group_notes SET user_id=$1', [s.ids.Duena]);
    await sql("UPDATE group_members SET role='member' WHERE user_id=$1", [s.ids.Admin]);
    const { error } = await send({}, 409, 'Duena');
    expect([error.code, error.message]).toEqual([
      'NO_ONE_TO_DECIDE',
      'Nadie más puede decidir sobre esta nota: cámbiala tú',
    ]);
    expect(await sql('SELECT 1 FROM proposals')).toEqual([]);
    await sent();
  });

  it('proponer no deja editar por otro camino ni decidir la propia', async () => {
    const id = await sent();
    await call('Marta', 'put', url(`notes/${note}`), {
      body: { title: 'x', content: 'x', version: 1 },
      status: 404,
    });
    await join('Fuera');
    for (const what of ['accept', 'reject', 'undo']) {
      for (const who of ['Marta', 'Fuera']) {
        await decide(id, what, { ...(what === 'accept' && { version: 1 }) }, 404, who);
      }
    }
    expect(await listed('Fuera')).toEqual({ waiting: [], done: [] });
    expect(await noteNow()).toEqual(UNTOUCHED);
    expect(await kept(id)).toEqual({ state: 'waiting' });
  });
});

describe('qué se puede proponer', () => {
  it('sobre una nota que ha cambiado y quedó sin texto: la de ahora llega vacía', async () => {
    await sql('UPDATE group_notes SET content=NULL,version=2 WHERE id=$1', [note]);
    const { error, note: now } = await send({}, 409);
    expect(error.code).toBe('NOTE_CONFLICT');
    expect(now).toEqual({ id: note, title: 'Compra', content: '', version: 2 });
  });

  it.each([
    ['sin cambios', { content: 'Pan' }],
    ['vacía', { title: ' ', content: '' }],
    ['con una imagen que no está en la nota', { content: `Pan ${IMAGE}` }],
  ])('%s: no', async (_name, over) => {
    await send(over, 400);
    expect(await sql('SELECT 1 FROM proposals')).toEqual([]);
  });

  it('enviar otra sustituye la anterior, y no la de otra persona', async () => {
    await join('Fuera');
    const [first, other] = [await sent(), await sent({}, 'Fuera')];
    const second = await sent({ content: 'Pan y huevos' });
    expect(await kept(first)).toBeUndefined();
    expect([await kept(second), await kept(other)]).toEqual([
      { state: 'waiting' },
      { state: 'waiting' },
    ]);
  });

  it('el tope por hora es el mismo que en las compartidas, y el de la nota es suyo', async () => {
    await sql(
      `INSERT INTO proposal_asks(author_id,asked_at) SELECT $1,now() FROM generate_series(1,20)`,
      [s.ids.Marta]
    );
    expect((await send({}, 429)).error.code).toBe('TOO_MANY_PROPOSALS');
    await sql('DELETE FROM proposal_asks');
    const people = await sql(
      `INSERT INTO users(username,email,password) SELECT 'persona'||i,'p'||i||'@example.test','x'
      FROM generate_series(1,50) i RETURNING id`
    );
    await sql(
      `INSERT INTO proposals(author_id,kind,group_note_id,title,content,base_title,base_content,
        base_version,created_at,expires_at)
      SELECT a,'change',$1,'t','c','b','b',1,now(),now()+interval '1 day' FROM unnest($2::uuid[]) a`,
      [note, people.map(p => p.id)]
    );
    expect((await send({}, 409)).error.code).toBe('TOO_MANY_WAITING');
  });
});

describe('la decide quien puede editar la nota', () => {
  it.each(['Autora', 'Admin', 'Duena'])('%s la ve con su grupo y la acepta', async who => {
    const id = await sent({ reason: 'Falta' });
    expect((await listed(who)).waiting).toEqual([
      expect.objectContaining({
        id,
        by: 'person',
        name: 'Marta',
        reason: 'Falta',
        content: 'Pan y leche',
        base: { title: 'Compra', content: 'Pan', version: 1, read: true },
        note: { id: note, title: 'Compra', version: 1, content: 'Pan', trashed: false },
        group: { id: group, name: 'Familia' },
        decider: null,
      }),
    ]);
    const { proposal } = await decide(id, 'accept', { version: 1 }, 200, who);
    // Quien decidió no lee su propio nombre.
    expect(proposal).toMatchObject({ state: 'accepted', undoable: true, decider: null });
    expect(await noteNow()).toEqual({ title: 'Compra', content: 'Pan y leche', version: 2 });
    const { versions } = await call('Autora', 'get', url(`notes/${note}/history`));
    expect(versions[0]).toMatchObject({ origin: 'proposal', author: who, proposedBy: 'Marta' });
    expect(await mine()).toEqual([
      expect.objectContaining({ id, state: 'accepted', owner: who, content: null }),
    ]);
  });

  it('cuando decide una persona, a las demás les sale ya decidida y ven quién fue', async () => {
    const id = await sent();
    await decide(id, 'accept', { version: 1 }, 200, 'Admin');
    for (const what of ['accept', 'reject']) {
      const { error } = await decide(id, what, what === 'accept' ? { version: 1 } : {}, 409);
      expect([error.code, error.message]).toEqual([
        'PROPOSAL_DECIDED',
        'Esta propuesta ya está decidida',
      ]);
    }
    expect((await listed('Duena')).done).toEqual([
      expect.objectContaining({ id, decider: 'Admin' }),
    ]);
  });

  it('la deshace otra persona que puede editar, y queda como suya', async () => {
    const id = await sent();
    await decide(id, 'accept', { version: 1 }, 200, 'Admin');
    await decide(id, 'undo', {}, 200, 'Duena');
    expect(await noteNow()).toEqual({ title: 'Compra', content: 'Pan', version: 3 });
    const { versions } = await call('Autora', 'get', url(`notes/${note}/history`));
    expect(versions[0]).toMatchObject({ origin: 'restore', author: 'Duena' });
    expect((await listed('Admin')).done[0]).toMatchObject({ state: 'undone', decider: 'Duena' });
  });

  it('con la nota cambiada no pisa nada: hace falta el texto que se ve', async () => {
    const id = await sent();
    await call('Autora', 'put', url(`notes/${note}`), {
      body: { title: 'Compra', content: 'Vino', version: 1 },
    });
    const { note: now } = await decide(id, 'accept', { version: 1 }, 409, 'Admin');
    expect(now).toEqual({ id: note, title: 'Compra', content: 'Vino', version: 2 });
    await decide(id, 'accept', { version: 2 }, 409, 'Admin');
    expect((await noteNow()).content).toBe('Vino');
    const final = { version: 2, title: 'Compra', content: 'Vino y leche' };
    await decide(id, 'accept', final, 200, 'Admin');
    expect((await noteNow()).content).toBe('Vino y leche');
  });

  it('quien creó la nota y salió del grupo ya no decide', async () => {
    const id = await sent();
    await call('Autora', 'post', url('leave'));
    await decide(id, 'accept', { version: 1 }, 404, 'Autora');
    expect((await listed('Autora')).waiting).toEqual([]);
    expect((await mine())[0]).toMatchObject({ owner: null, group: { name: 'Familia' } });
    await decide(id, 'accept', { version: 1 }, 200, 'Admin');
  });

  it('ascender no deja decidir ni deshacer lo que una propuso', async () => {
    const id = await sent();
    await sql("UPDATE group_members SET role='admin' WHERE user_id=$1", [s.ids.Marta]);
    await decide(id, 'accept', { version: 1 }, 404, 'Marta');
    await decide(id, 'reject', {}, 404, 'Marta');
    await decide(id, 'accept', { version: 1 });
    await decide(id, 'undo', {}, 404, 'Marta');
    expect(await listed('Marta')).toEqual({ waiting: [], done: [] });
  });

  it('retirarla la quita de todas las listas', async () => {
    const id = await sent();
    await call('Admin', 'delete', `/api/proposals/mine/${id}`, { status: 404 });
    await call('Marta', 'delete', `/api/proposals/mine/${id}`, { status: 204 });
    expect((await listed('Autora')).waiting).toEqual([]);
  });
});

describe('lo que espera se va cuando deja de tener sentido', () => {
  const role = (wanted: string) =>
    call('Duena', 'put', url(`members/${s.ids.Marta}/role`), { body: { role: wanted } });
  it.each<[string, () => Promise<unknown>]>([
    ['salir', () => call('Marta', 'post', url('leave'))],
    ['ser expulsada', () => call('Admin', 'delete', url(`members/${s.ids.Marta}`))],
    ['borrar su cuenta', () => deleteAccount('Marta')],
  ])('%s: solo las de esa persona', async (_name, act) => {
    await join('Fuera');
    const [gone, stays] = [await sent(), await sent({}, 'Fuera')];
    await act();
    expect([await kept(gone), await kept(stays)]).toEqual([undefined, { state: 'waiting' }]);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['ascender a administradora', () => role('admin')],
    [
      'recibir el grupo',
      () =>
        call('Duena', 'post', url('transfer-ownership'), {
          body: { newOwnerId: s.ids.Marta, password: PASSWORD },
        }),
    ],
    [
      'recibir el grupo de quien sale',
      () =>
        call('Duena', 'post', url('leave'), {
          body: { successorId: s.ids.Marta, password: PASSWORD },
        }),
    ],
  ])('%s: la suya sigue esperando', async (_name, act) => {
    const id = await sent();
    await act();
    expect(await kept(id)).toEqual({ state: 'waiting' });
    await decide(id, 'accept', { version: 1 }, 200, 'Admin');
  });

  it('salir de otro grupo no toca las de este', async () => {
    const id = await sent();
    const other = await newGroup('Otro', s.ids.Duena);
    await sql("INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,'member')", [
      other,
      s.ids.Marta,
    ]);
    await call('Marta', 'post', `/api/user-groups/${other}/leave`);
    expect(await kept(id)).toEqual({ state: 'waiting' });
  });

  it.each([
    ['la nota', () => `notes/${note}`],
    ['la cuenta de quien aceptó', null],
  ])('borrar %s', async (_name, path) => {
    const id = await sent();
    if (path) {
      const response = await request(f.app).delete(url(path())).set(s.headers.Autora).send({});
      expect(response.status).toBeLessThan(300);
      expect(await kept(id)).toBeUndefined();
      return;
    }
    await decide(id, 'accept', { version: 1 }, 200, 'Admin');
    await deleteAccount('Admin');
    expect((await mine())[0]).toMatchObject({ state: 'accepted', owner: 'Cuenta eliminada' });
    expect((await listed('Duena')).done[0]).toMatchObject({ decider: 'Cuenta eliminada' });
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
    (who: string, method: Method, path: string, body: object = {}) =>
    () =>
      request(f.app)
        [method](path)
        .set(s.headers[who])
        .send(body)
        .then(r => r.status);
  /** Con el grupo retenido se ponen en fila en ese orden, y se sueltan. */
  async function inOrder(...acts: (() => Promise<number>)[]): Promise<number[]> {
    const c: PoolClient = await f.db.pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM user_groups WHERE id=$1 FOR UPDATE', [group]);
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
  const accept = (id: string, who = 'Autora') =>
    raw(who, 'post', `/api/proposals/${id}/accept`, { version: 1 });
  const leave = () => raw('Marta', 'post', url('leave'));
  const expel = () => raw('Admin', 'delete', url(`members/${s.ids.Marta}`));
  const promote = () => raw('Duena', 'put', url(`members/${s.ids.Marta}/role`), { role: 'admin' });

  it('dos personas aceptan y se guarda una vez', async () => {
    const id = await sent();
    const both = await inOrder(accept(id), accept(id, 'Admin'));
    expect(both).toEqual([200, 409]);
    expect((await noteNow()).version).toBe(2);
  });

  it.each([
    ['salir', leave],
    ['ser expulsada', expel],
  ])('%s mientras se acepta: gana uno de los dos', async (_name, other) => {
    const first = await sent();
    const [accepted, moved] = await inOrder(accept(first), other());
    expect(accepted).toBe(200);
    expect(moved).toBeLessThan(300);
    expect(await kept(first)).toEqual({ state: 'accepted' });
    expect((await noteNow()).version).toBe(2);

    await seed();
    const second = await sent();
    expect((await inOrder(other(), accept(second)))[1]).toBe(404);
    expect(await kept(second)).toBeUndefined();
    expect(await noteNow()).toEqual(UNTOUCHED);
  });

  it.each([true, false])('ascender mientras se acepta no estorba (antes: %s)', async first => {
    const id = await sent();
    const both = [promote(), accept(id)];
    expect(await inOrder(...(first ? both : both.reverse()))).toEqual([200, 200]);
    expect((await noteNow()).version).toBe(2);
  });

  it('perder a la única otra persona que decide mientras se propone: no se guarda', async () => {
    await sql('UPDATE group_notes SET user_id=$1', [s.ids.Duena]);
    const demote = raw('Duena', 'put', url(`members/${s.ids.Admin}/role`), { role: 'member' });
    const propose = raw('Duena', 'post', `/api/proposals/group/${note}`, change());
    expect(await inOrder(demote, propose)).toEqual([200, 409]);
    expect(await sql('SELECT 1 FROM proposals')).toEqual([]);
  });

  it('perder el permiso de decidir mientras se acepta: no se guarda', async () => {
    const id = await sent();
    const demote = raw('Duena', 'put', url(`members/${s.ids.Admin}/role`), { role: 'member' });
    expect(await inOrder(demote, accept(id, 'Admin'))).toEqual([200, 404]);
    expect(await noteNow()).toEqual(UNTOUCHED);
    expect(await kept(id)).toEqual({ state: 'waiting' });
  });

  it('aceptar antes de que acabe el ascenso que da permiso: no se decide sin bloquear el grupo', async () => {
    const id = await sent();
    const role = 'UPDATE group_members SET role=$3 WHERE group_id=$1 AND user_id=$2';
    await sql(role, [group, s.ids.Admin, 'member']);
    const c: PoolClient = await f.db.pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM users WHERE id=$1 FOR UPDATE', [s.ids.Admin]);
      await c.query(role, [group, s.ids.Admin, 'admin']);
      let answered = false;
      const answer = accept(id, 'Admin')().finally(() => {
        answered = true;
      });
      while (!answered && !(await queued())) {
        await new Promise(done => setTimeout(done, 10));
      }
      await c.query('COMMIT');
      expect(await answer).toBe(404);
    } finally {
      await c.query('ROLLBACK').catch(() => undefined);
      c.release();
    }
    expect(await noteNow()).toEqual(UNTOUCHED);
    expect(await accept(id, 'Admin')()).toBe(200);
  });

  it('salir mientras se propone: no queda nada esperando', async () => {
    const propose = raw('Marta', 'post', `/api/proposals/group/${note}`, change());
    expect((await inOrder(leave(), propose))[1]).toBe(404);
    expect(await sql('SELECT 1 FROM proposals')).toEqual([]);
  });

  it('retirarla mientras se acepta: o se guarda o se retira, nunca a medias', async () => {
    const id = await sent();
    const [accepted, withdrawn] = await Promise.all([
      accept(id)(),
      raw('Marta', 'delete', `/api/proposals/mine/${id}`)(),
    ]);
    expect([
      [200, 409],
      [404, 204],
    ]).toContainEqual([accepted, withdrawn]);
    expect((await noteNow()).version).toBe(accepted === 200 ? 2 : 1);
  });

  it('dos envíos a la vez dejan una', async () => {
    const propose = (content: string) =>
      raw('Marta', 'post', `/api/proposals/group/${note}`, change({ content }));
    expect(await Promise.all([propose('uno')(), propose('dos')()])).toEqual([201, 201]);
    expect(await sql('SELECT state FROM proposals')).toEqual([{ state: 'waiting' }]);
  });

  it('proponer mientras sale quien administra no se cruza', async () => {
    await call('Autora', 'post', url('leave'));
    await sql('INSERT INTO push_settings(user_id) VALUES($1)', [s.ids.Admin]);
    await sql(
      `INSERT INTO push_devices(user_id,kind,endpoint,p256dh,auth,name)
      VALUES($1,'web','https://fcm.googleapis.com/a','p','a','a')`,
      [s.ids.Admin]
    );
    const propose = raw('Marta', 'post', `/api/proposals/group/${note}`, change());
    const [left, proposed] = await inOrder(raw('Admin', 'post', url('leave')), propose);
    expect(left).toBeLessThan(300);
    expect(proposed).toBe(201);
    expect(await sql("SELECT 1 FROM push_jobs WHERE kind='proposals'")).toEqual([]);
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
  async function said(minutes = 0): Promise<string[]> {
    const out: string[] = [];
    const jobs = createPushJobs(f.db.pool, () => new Date(Date.now() + minutes * MINUTE + 1000));
    const push = async ({ endpoint }: { endpoint: string }, payload: string) => {
      const { title, body } = JSON.parse(payload);
      out.push(`${endpoint.split('/').pop()}: ${title} / ${body}`);
      return 'sent' as const;
    };
    while (await runPushJob({ jobs, enabled: () => true, send: push })) {
      // hasta vaciar la cola
    }
    return out.sort();
  }

  it('uno a quien creó la nota y otro a quien propuso, con el nombre de quien decidió', async () => {
    const id = await sent();
    expect(await said()).toEqual([
      'Autora: Marta propone un cambio en una nota / Tócalo para verlo y decidir.',
    ]);
    await decide(id, 'accept', { version: 1 }, 200, 'Admin');
    expect(await said()).toEqual(['Marta: Admin ha aceptado tu propuesta / Tócalo para verlo.']);
    // El de la nota cambiada no le llega además a quien la propuso.
    expect((await said(61)).join()).not.toContain('Marta:');
  });

  it('sin quien la creó, uno a cada persona que administra y a la dueña', async () => {
    await call('Autora', 'post', url('leave'));
    await sent();
    expect(await said()).toEqual([
      'Admin: Marta propone un cambio en una nota / Tócalo para verlo y decidir.',
      'Duena: Marta propone un cambio en una nota / Tócalo para verlo y decidir.',
    ]);
  });

  const TOLD = (who: string, by: string) =>
    `${who}: ${by} propone un cambio en una nota / Tócalo para verlo y decidir.`;
  it('nunca a quien propone: si creó la nota, a quienes administran', async () => {
    await sent({}, 'Autora');
    expect(await said()).toEqual([TOLD('Admin', 'Autora'), TOLD('Duena', 'Autora')]);
    await sent({}, 'Admin');
    expect(await said()).toEqual([TOLD('Autora', 'Admin')]);
    await call('Autora', 'post', url('leave'));
    await sent({}, 'Admin');
    expect(await said()).toEqual([TOLD('Duena', 'Admin')]);
  });

  it('retirada, decidida o sin permiso ya para decidir: no se envía', async () => {
    const withdrawn = await sent();
    await call('Marta', 'delete', `/api/proposals/mine/${withdrawn}`, { status: 204 });
    expect(await said()).toEqual([]);
    const decided = await sent();
    await decide(decided, 'reject', {}, 200, 'Admin');
    expect(await said()).toEqual(['Marta: Admin no ha aceptado tu propuesta / Tócalo para verlo.']);
    await sent();
    await call('Autora', 'post', url('leave'));
    expect(await said()).toEqual([]);
  });

  it('con los títulos apagados no dice quién', async () => {
    await sql('UPDATE push_settings SET show_title=false,shared_changed=false');
    const id = await sent();
    expect(await said()).toEqual(['Autora: Alguien te propone algo / Desbloquea para verlo']);
    await decide(id, 'reject');
    expect(await said()).toEqual(['Marta: Han respondido a tu propuesta / Desbloquea para verlo']);
  });
});
