import { beforeAll, beforeEach, afterEach, afterAll, it, expect } from '@jest/globals';
import request from 'supertest';
import { PoolClient } from 'pg';
import { openSharingFixture, seedSharing, SharingFixture } from '../helpers/sharingFixture';
let f: SharingFixture, s: Awaited<ReturnType<typeof seedSharing>>;
let expireTrash: () => Promise<void>;
beforeAll(async () => {
  f = await openSharingFixture();
  expireTrash = async () => {
    const lifecycle = jest.requireActual('../../utils/noteLifecycle') as {
      expireTrash(): Promise<void>;
    };
    await lifecycle.expireTrash();
  };
});
beforeEach(async () => {
  s = await seedSharing(f);
});
afterEach(async () => {
  await f.db.pool.query(
    'DROP TRIGGER IF EXISTS b6_pause ON notes; DROP TRIGGER IF EXISTS b6_pause ON shared_notes; DROP FUNCTION IF EXISTS b6_pause()'
  );
});
afterAll(async () => {
  if (f) {
    await f.close();
  }
});
async function blockedBy(pid: number): Promise<number> {
  const end = Date.now() + 5000;
  while (Date.now() < end) {
    const r = await f.db.pool.query(
      'SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))',
      [pid]
    );
    if (r.rows.length) {
      return r.rows[0].pid;
    }
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error('No apareció el bloqueo esperado');
}
async function holder(): Promise<{ client: PoolClient; pid: number }> {
  const client = await f.db.pool.connect();
  const pid = (await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  return { client, pid };
}
async function pause(table: 'notes' | 'shared_notes', event: 'UPDATE OF title' | 'DELETE') {
  await f.db.pool.query(`CREATE FUNCTION b6_pause() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN PERFORM pg_advisory_xact_lock(6006);
    IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW; END $$;
    CREATE TRIGGER b6_pause BEFORE ${event} ON ${table} FOR EACH ROW EXECUTE FUNCTION b6_pause()`);
}
const edit = () =>
  request(f.app)
    .put('/api/notes/shared-notes/' + s.note)
    .set(s.headers.Editor)
    .send({ title: 'Editada' })
    .then(r => r);
const revoke = () =>
  request(f.app)
    .delete(s.root + '/permissions/' + s.ids.Editor)
    .set(s.headers.Owner)
    .then(r => r);
it.each(['revoke', 'trash'])(
  'la edición autorizada termina antes de %s que espera su nota',
  async action => {
    await pause('notes', 'UPDATE OF title');
    const h = await holder();
    let a: ReturnType<typeof edit> | undefined, b: ReturnType<typeof revoke> | undefined;
    try {
      await h.client.query('SELECT pg_advisory_lock(6006)');
      a = edit();
      const editorPid = await blockedBy(h.pid);
      b =
        action === 'revoke'
          ? revoke()
          : request(f.app)
              .delete(s.root)
              .set(s.headers.Owner)
              .then(r => r);
      await blockedBy(editorPid);
      await h.client.query('SELECT pg_advisory_unlock(6006)');
      expect((await a).status).toBe(200);
      expect((await b).status).toBe(action === 'revoke' ? 204 : 200);
      expect((await edit()).status).toBe(403);
    } finally {
      await h.client.query('SELECT pg_advisory_unlock_all()');
      h.client.release();
      await Promise.allSettled([a, b].filter(Boolean));
    }
  }
);
it.each(['revoke', 'trash'])(
  'la edición que espera %s vuelve a comprobar y no escribe',
  async action => {
    await pause('shared_notes', 'DELETE');
    const h = await holder();
    let a: ReturnType<typeof revoke> | undefined, b: ReturnType<typeof edit> | undefined;
    try {
      await h.client.query('SELECT pg_advisory_lock(6006)');
      a =
        action === 'revoke'
          ? revoke()
          : request(f.app)
              .delete(s.root)
              .set(s.headers.Owner)
              .then(r => r);
      const revokerPid = await blockedBy(h.pid);
      b = edit();
      await blockedBy(revokerPid);
      await h.client.query('SELECT pg_advisory_unlock(6006)');
      expect((await a).status).toBe(action === 'revoke' ? 204 : 200);
      expect((await b).status).toBe(403);
      expect(
        (await f.db.pool.query('SELECT title FROM notes WHERE id=$1', [s.note])).rows[0].title
      ).toBe('Sintética');
    } finally {
      await h.client.query('SELECT pg_advisory_unlock_all()');
      h.client.release();
      await Promise.allSettled([a, b].filter(Boolean));
    }
  }
);
it.each([
  'grant',
  'change',
  'revoke',
  'leave',
  'edit',
  'delete',
  'restore',
  'bulk',
  'empty',
  'expire',
])('%s espera la misma fila de nota', async action => {
  if (['restore', 'empty', 'expire'].includes(action)) {
    await f.db.pool.query(
      "UPDATE notes SET is_deleted=true,deleted_at=NOW()-INTERVAL '31 days' WHERE id=$1",
      [s.note]
    );
  }
  const h = await holder();
  let pending: Promise<{ status: number }> | undefined;
  try {
    await h.client.query('BEGIN');
    await h.client.query('SELECT id FROM notes WHERE id=$1 FOR UPDATE', [s.note]);
    const calls: Record<string, () => Promise<{ status: number }>> = {
      grant: () =>
        request(f.app)
          .post(s.root + '/permissions')
          .set(s.headers.Owner)
          .send({ recipientUserId: s.ids.Revoked })
          .then(r => r),
      change: () =>
        request(f.app)
          .patch(s.root + '/permissions/' + s.ids.Editor)
          .set(s.headers.Owner)
          .send({ canEdit: false })
          .then(r => r),
      revoke,
      edit,
      leave: () =>
        request(f.app)
          .delete('/api/notes/shared-notes/' + s.note + '/permission')
          .set(s.headers.Editor)
          .then(r => r),
      delete: () =>
        request(f.app)
          .delete(s.root)
          .set(s.headers.Owner)
          .then(r => r),
      restore: () =>
        request(f.app)
          .post('/api/notes/trash/' + s.note + '/restore')
          .set(s.headers.Owner)
          .then(r => r),
      bulk: () =>
        request(f.app)
          .post('/api/notes/bulk-delete')
          .set(s.headers.Owner)
          .send({ noteIds: [s.note] })
          .then(r => r),
      empty: () =>
        request(f.app)
          .delete('/api/notes/trash/empty')
          .set(s.headers.Owner)
          .then(r => r),
      expire: () => expireTrash().then(() => ({ status: 200 })),
    };
    pending = calls[action]();
    await blockedBy(h.pid);
    await h.client.query('COMMIT');
    expect([200, 204]).toContain((await pending).status);
    if (['change', 'revoke', 'leave', 'delete', 'bulk', 'empty', 'expire'].includes(action)) {
      expect((await edit()).status).toBe(403);
    }
  } finally {
    await h.client.query('ROLLBACK');
    h.client.release();
    if (pending) {
      await Promise.allSettled([pending]);
    }
  }
});
it('borrar después de una restauración concurrente vuelve a leer el estado bajo bloqueo', async () => {
  await f.db.pool.query('UPDATE notes SET is_deleted=true,deleted_at=NOW() WHERE id=$1', [s.note]);
  const h = await holder();
  let pending: Promise<{ status: number }> | undefined;
  try {
    await h.client.query('BEGIN');
    await h.client.query('SELECT id FROM notes WHERE id=$1 FOR UPDATE', [s.note]);
    pending = request(f.app)
      .delete(s.root)
      .set(s.headers.Owner)
      .then(r => r);
    await blockedBy(h.pid);
    await h.client.query('UPDATE notes SET is_deleted=false,deleted_at=NULL WHERE id=$1', [s.note]);
    await h.client.query('COMMIT');
    expect((await pending).status).toBe(200);
    expect(
      (await f.db.pool.query('SELECT id,is_deleted FROM notes WHERE id=$1', [s.note])).rows
    ).toEqual([{ id: s.note, is_deleted: true }]);
  } finally {
    await h.client.query('ROLLBACK');
    h.client.release();
    if (pending) {
      await Promise.allSettled([pending]);
    }
  }
});
it('papelera individual y restauración nunca recuperan concesiones', async () => {
  expect((await request(f.app).delete(s.root).set(s.headers.Owner)).status).toBe(200);
  expect((await f.db.pool.query('SELECT * FROM shared_notes')).rows).toEqual([]);
  expect(
    (
      await request(f.app)
        .post('/api/notes/trash/' + s.note + '/restore')
        .set(s.headers.Owner)
    ).status
  ).toBe(200);
  expect(
    (await request(f.app).get('/api/notes/shared-notes').set(s.headers.Editor)).body.sharedNotes
  ).toEqual([]);
  expect((await edit()).status).toBe(403);
  expect(
    (
      await request(f.app)
        .get(s.root + '/permissions')
        .set(s.headers.Owner)
    ).body.permissions
  ).toEqual([]);
});
it('un lote revoca activas y elimina las que ya estaban en papelera', async () => {
  const old = (
    await f.db.pool.query(
      "INSERT INTO notes(title,user_id,is_deleted,deleted_at) VALUES('Antigua',$1,true,NOW()) RETURNING id",
      [s.ids.Owner]
    )
  ).rows[0].id;
  expect(
    (
      await request(f.app)
        .post('/api/notes/bulk-delete')
        .set(s.headers.Owner)
        .send({ noteIds: [old, s.note] })
    ).status
  ).toBe(200);
  expect((await f.db.pool.query('SELECT id,is_deleted FROM notes')).rows).toEqual([
    { id: s.note, is_deleted: true },
  ]);
  expect((await f.db.pool.query('SELECT * FROM shared_notes')).rows).toEqual([]);
});
it('un id ajeno o repetido no produce un lote parcial', async () => {
  const foreign = (
    await f.db.pool.query("INSERT INTO notes(title,user_id) VALUES('Ajena',$1) RETURNING id", [
      s.ids.Stranger,
    ])
  ).rows[0].id;
  expect(
    (
      await request(f.app)
        .post('/api/notes/bulk-delete')
        .set(s.headers.Owner)
        .send({ noteIds: [s.note, foreign] })
    ).status
  ).toBe(404);
  expect(
    (
      await request(f.app)
        .post('/api/notes/bulk-delete')
        .set(s.headers.Owner)
        .send({ noteIds: [s.note, s.note] })
    ).status
  ).toBe(400);
  expect(
    (await f.db.pool.query('SELECT is_deleted FROM notes WHERE id=$1', [s.note])).rows[0].is_deleted
  ).toBe(false);
  expect((await f.db.pool.query('SELECT * FROM shared_notes')).rows).toHaveLength(2);
});
it.each(['create', 'add'])(
  'la asociación %s verifica propiedad después de esperar dentro de la transacción',
  async action => {
    const note = (
      await f.db.pool.query(
        "INSERT INTO notes(title,user_id) VALUES('Sin concesión',$1) RETURNING id",
        [s.ids.Owner]
      )
    ).rows[0].id;
    const group = (
      await f.db.pool.query(
        "INSERT INTO note_groups(name,user_id) VALUES('Personal',$1) RETURNING id",
        [s.ids.Owner]
      )
    ).rows[0].id;
    const h = await holder();
    let pending: Promise<{ status: number }> | undefined;
    try {
      await h.client.query('BEGIN');
      await h.client.query('UPDATE notes SET user_id=$1 WHERE id=$2', [s.ids.Stranger, note]);
      pending =
        action === 'create'
          ? request(f.app)
              .post('/api/groups')
              .set(s.headers.Owner)
              .send({ name: 'Nueva', noteIds: [s.note, note] })
              .then(r => r)
          : request(f.app)
              .post('/api/groups/add-note')
              .set(s.headers.Owner)
              .send({ groupId: group, noteId: note })
              .then(r => r);
      await blockedBy(h.pid);
      await h.client.query('COMMIT');
      expect((await pending).status).toBe(400);
      expect((await f.db.pool.query('SELECT * FROM note_group_items')).rows).toEqual([]);
      expect((await f.db.pool.query('SELECT * FROM note_groups')).rows).toHaveLength(1);
    } finally {
      await h.client.query('ROLLBACK');
      h.client.release();
      if (pending) {
        await Promise.allSettled([pending]);
      }
    }
  }
);
it('quitar asociación exige ambas propiedades dentro de la transacción', async () => {
  const group = (
    await f.db.pool.query(
      "INSERT INTO note_groups(name,user_id) VALUES('Personal',$1) RETURNING id",
      [s.ids.Owner]
    )
  ).rows[0].id;
  await f.db.pool.query('INSERT INTO note_group_items(group_id,note_id) VALUES($1,$2)', [
    group,
    s.note,
  ]);
  const url = '/api/groups/' + group + '/notes/' + s.note;
  expect((await request(f.app).delete(url).set(s.headers.Stranger)).status).toBe(400);
  expect((await f.db.pool.query('SELECT * FROM note_group_items')).rows).toHaveLength(1);
  expect((await request(f.app).delete(url).set(s.headers.Owner)).status).toBe(200);
  expect((await f.db.pool.query('SELECT * FROM note_group_items')).rows).toEqual([]);
});
it('un fallo después de revocar revierte todo y libera el bloqueo', async () => {
  await f.db.pool
    .query(`CREATE FUNCTION b6_pause() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo_sintetico' USING ERRCODE='23514'; END $$;
    CREATE TRIGGER b6_pause BEFORE UPDATE ON notes FOR EACH ROW EXECUTE FUNCTION b6_pause()`);
  expect((await request(f.app).delete(s.root).set(s.headers.Owner)).status).toBe(500);
  expect((await f.db.pool.query('SELECT * FROM shared_notes')).rows).toHaveLength(2);
  const c = await f.db.pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT id FROM notes WHERE id=$1 FOR UPDATE NOWAIT', [s.note]);
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
});
it('la API informa antes de enviar a papelera', async () => {
  const result = await request(f.app).get('/api/notes/trash-policy').set(s.headers.Owner);
  expect(result.status).toBe(200);
  expect(result.body).toEqual({
    message:
      'Enviar a la papelera revoca los permisos. Al restaurar tendrás que compartir de nuevo.',
    restoreIsPrivate: true,
  });
});
