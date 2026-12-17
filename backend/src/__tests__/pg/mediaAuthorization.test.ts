import request from 'supertest';
import fs from 'fs/promises';
import path from 'path';
import { mediaFixture, MediaFixture, syntheticPng } from '../helpers/mediaFixture';
let f: MediaFixture;
beforeEach(async () => {
  f = await mediaFixture();
});
afterEach(() => f.close());
const get = (url: string, who = 'Owner') => request(f.app).get(url).set('Cookie', f.cookies[who]);
it.each(['get', 'head', 'conditional'] as const)(
  '%s autoriza antes del disco y del rango',
  async method => {
    await fs.unlink(path.join(f.root, 'objects', f.noteImage.key));
    const files = await import('../../media/files');
    const opened = jest.spyOn(files, 'openCanonical');
    const send = (who: string) => {
      const r =
        method === 'head' ? request(f.app).head(f.urls.note) : request(f.app).get(f.urls.note);
      return r.set('Cookie', f.cookies[who]).set('If-None-Match', '*').set('Range', 'bytes=0-1');
    };
    expect((await send('Stranger')).status).toBe(404);
    expect((await send('Owner')).status).toBe(416);
    expect((await request(f.app).get(f.urls.note).set('Range', 'bytes=0-1')).status).toBe(401);
    expect(opened).not.toHaveBeenCalled();
    opened.mockRestore();
  }
);
it.each(['note', 'group', 'profile', 'pending', 'groupPending'] as const)(
  'propietario lee %s',
  async kind => {
    const r = await get(f.urls[kind]);
    expect(r.status).toBe(200);
    expect(r.body).toEqual(syntheticPng);
    expect(r.headers).toMatchObject({
      'cache-control': 'private, no-store',
      'content-type': 'image/png',
      'x-content-type-options': 'nosniff',
      'cross-origin-resource-policy': 'same-origin',
    });
    expect(r.headers.etag).toBeUndefined();
    expect(r.headers['last-modified']).toBeUndefined();
  }
);
it('HEAD y condicionales válidos nunca producen 304 ni Set-Cookie', async () => {
  for (const method of ['get', 'head'] as const) {
    const r = await request(f.app)
      [method](f.urls.note)
      .set('Cookie', f.cookies.Owner)
      .set('If-None-Match', '*')
      .set('If-Modified-Since', 'Fri, 01 Jan 2100 00:00:00 GMT');
    expect(r.status).toBe(200);
    expect(r.headers['set-cookie']).toBeUndefined();
    if (method === 'head') {
      expect(r.headers['content-length']).toBe(String(syntheticPng.length));
    }
  }
});
it.each(['Stranger', 'Revoked'])('deniega ajeno o revocado %s', async who => {
  expect((await get(f.urls.note, who)).status).toBe(404);
});
it('concesión sin imágenes no habilita el adjunto', async () => {
  expect((await get(f.urls.note, 'Reader')).status).toBe(200);
  await f.db.pool.query('UPDATE shared_notes SET include_images=false WHERE shared_with_id=$1', [
    f.ids.Reader,
  ]);
  expect((await get(f.urls.note, 'Reader')).status).toBe(404);
});
it('papelera queda visible solo al propietario', async () => {
  expect((await get(f.urls.note, 'Reader')).status).toBe(200);
  await f.db.pool.query('UPDATE notes SET is_deleted=true,deleted_at=$2 WHERE id=$1', [
    f.note,
    f.now(),
  ]);
  expect((await get(f.urls.note)).status).toBe(200);
  expect((await get(f.urls.note, 'Reader')).status).toBe(404);
});
it('expulsión retira grupo aunque el lector sea autor', async () => {
  await f.db.pool.query('UPDATE group_notes SET user_id=$1 WHERE id=$2', [
    f.ids.Reader,
    f.groupNote,
  ]);
  expect((await get(f.urls.group, 'Reader')).status).toBe(200);
  await f.db.pool.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2', [
    f.group,
    f.ids.Reader,
  ]);
  expect((await get(f.urls.group, 'Reader')).status).toBe(404);
});
it('cambiar contexto o id no reutiliza la asociación', async () => {
  expect((await get(f.urls.note.replace(f.note, f.groupNote))).status).toBe(404);
  expect((await get(f.urls.note.replace(f.noteImage.id, f.pending.id))).status).toBe(404);
  const scope = (
    await f.db.pool.query(
      "INSERT INTO attachment_scopes(kind,user_id) VALUES('personal',$1) RETURNING id",
      [f.ids.Stranger]
    )
  ).rows[0].id;
  const foreign = await f.object(scope, 'active', true, f.ids.Stranger);
  await f.db.pool.query('INSERT INTO profile_attachments VALUES($1,$2,0)', [
    f.ids.Stranger,
    foreign.id,
  ]);
  const foreignUrl = `/api/media/profiles/${f.ids.Stranger}/attachments/${foreign.id}`;
  expect((await get(foreignUrl, 'Stranger')).status).toBe(200);
  expect((await get(foreignUrl)).status).toBe(404);
  expect((await get(f.urls.note.replace(f.noteImage.id, foreign.id))).status).toBe(404);
});
it('perfil requiere colaboración actual en cualquiera de los dos sentidos', async () => {
  expect((await get(f.urls.profile, 'Editor')).status).toBe(200);
  await f.db.pool.query('DELETE FROM shared_notes WHERE shared_with_id=$1', [f.ids.Editor]);
  expect((await get(f.urls.profile, 'Editor')).status).toBe(404);
  const n = (
    await f.db.pool.query("INSERT INTO notes(title,user_id) VALUES('Inversa',$1) RETURNING id", [
      f.ids.Editor,
    ])
  ).rows[0].id;
  await f.db.pool.query(
    'INSERT INTO shared_notes(note_id,owner_id,shared_with_id,can_edit,include_images) VALUES($1,$2,$3,false,false)',
    [n, f.ids.Editor, f.ids.Owner]
  );
  expect((await get(f.urls.profile, 'Editor')).status).toBe(200);
});
it('perfil por grupo común pierde acceso al salir; búsqueda no concede', async () => {
  await f.db.pool.query('DELETE FROM shared_notes WHERE shared_with_id=$1', [f.ids.Reader]);
  expect((await get(f.urls.profile, 'Reader')).status).toBe(200);
  await f.db.pool.query('DELETE FROM group_members WHERE user_id=$1', [f.ids.Reader]);
  expect((await get(f.urls.profile, 'Reader')).status).toBe(404);
  expect((await get(f.urls.profile, 'Stranger')).status).toBe(404);
});
it('pendientes solo propios y con membresía actual', async () => {
  await f.db.pool.query(
    `WITH old AS (
 UPDATE group_members SET role='admin' WHERE group_id=$1 AND user_id=$2 RETURNING group_id
), next AS (
 UPDATE group_members SET role='owner' WHERE group_id IN(SELECT group_id FROM old) AND user_id=$3
) UPDATE user_groups SET owner_id=$3 WHERE id=$1`,
    [f.group, f.ids.Owner, f.ids.Reader]
  );
  expect((await get(f.urls.pending, 'Reader')).status).toBe(404);
  await f.db.pool.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2', [
    f.group,
    f.ids.Owner,
  ]);
  expect((await get(f.urls.groupPending)).status).toBe(404);
});
it.each(['reserved', 'quarantine', 'deletion_pending', 'deleted'] as const)(
  'estado %s nunca se sirve',
  async state => {
    if (state === 'reserved') {
      const a = await f.object(f.personal, state, false);
      expect((await get(`/api/media/pending/${a.id}/attachments/${a.id}`)).status).toBe(404);
    } else {
      await f.db.pool.query("UPDATE attachments SET state='deletion_pending' WHERE id=$1", [
        f.noteImage.id,
      ]);
      if (state === 'deleted') {
        await f.db.pool.query("UPDATE attachments SET state='deleted' WHERE id=$1", [
          f.noteImage.id,
        ]);
      }
      if (state === 'quarantine') {
        const a = await f.object(f.personal, state, false);
        expect((await get(`/api/media/pending/${a.id}/attachments/${a.id}`)).status).toBe(404);
      }
      expect((await get(f.urls.note)).status).toBe(404);
    }
  }
);
it('cuarentena retira acceso a un adjunto que sigue asociado', async () => {
  expect((await get(f.urls.note)).status).toBe(200);
  await f.db.pool.query("UPDATE attachments SET state='quarantine',updated_at=$2 WHERE id=$1", [
    f.noteImage.id,
    f.now(),
  ]);
  expect(
    (
      await f.db.pool.query(
        'SELECT attachment_id FROM note_attachments WHERE note_id=$1 AND attachment_id=$2',
        [f.note, f.noteImage.id]
      )
    ).rowCount
  ).toBe(1);
  expect((await get(f.urls.note)).status).toBe(404);
});
it('pendiente sin canónico o vencido no se sirve', async () => {
  await f.db.pool.query('UPDATE attachments SET canonical_ready=false WHERE id=$1', [f.pending.id]);
  expect((await get(f.urls.pending)).status).toBe(404);
  await f.db.pool.query(
    "UPDATE attachments SET canonical_ready=true,created_at=$2,pending_expires_at=$2::timestamptz+interval '24 hours' WHERE id=$1",
    [f.pending.id, new Date(f.now().getTime() - 86400000)]
  );
  expect((await get(f.urls.pending)).status).toBe(404);
});
it('una revocación SQL concurrente confirmada impide la siguiente recuperación', async () => {
  const c = await f.db.pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('UPDATE auth_sessions SET revoked_at=$1 WHERE user_id=$2', [
      f.now(),
      f.ids.Owner,
    ]);
    expect((await get(f.urls.note)).status).toBe(200);
    await c.query('COMMIT');
    expect((await get(f.urls.note)).status).toBe(401);
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
});
