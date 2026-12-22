import { beforeAll, beforeEach, afterAll, it, expect } from '@jest/globals';
import request from 'supertest';
import { openSharingFixture, seedSharing, SharingFixture } from '../helpers/sharingFixture';
let f: SharingFixture, s: Awaited<ReturnType<typeof seedSharing>>;
beforeAll(async () => {
  f = await openSharingFixture();
});
beforeEach(async () => {
  s = await seedSharing(f);
});
afterAll(async () => {
  if (f) {
    await f.close();
  }
});
it.each(['Owner', 'Reader', 'Editor', 'Stranger', 'Revoked'])(
  'proyección y escritura efectiva de %s',
  async role => {
    const list = await request(f.app).get('/api/notes/shared-notes').set(s.headers[role]);
    expect(list.status).toBe(200);
    expect(list.body.sharedNotes).toHaveLength(['Reader', 'Editor'].includes(role) ? 1 : 0);
    const edit = await request(f.app)
      .put('/api/notes/shared-notes/' + s.note)
      .set(s.headers[role])
      .send({ title: 'Editada' });
    expect(edit.status).toBe(role === 'Editor' ? 200 : 403);
    for (const row of [
      ...list.body.sharedNotes,
      ...(edit.status === 200 ? [edit.body.note] : []),
    ]) {
      expect(Object.keys(row).sort()).toEqual(
        [
          'id',
          'version',
          'title',
          'content',
          'color',
          'images',
          'attachments',
          'shared_by',
          'can_edit',
          'include_images',
          'created_at',
        ].sort()
      );
      expect(row.images).toEqual([]);
      expect(row.attachments).toEqual([]);
      expect(JSON.stringify(row)).not.toContain('privada.png');
    }
  }
);
it.each(['Reader', 'Editor', 'Stranger'])('solo el propietario administra: %s', async role => {
  expect(
    (
      await request(f.app)
        .get(s.root + '/permissions')
        .set(s.headers[role])
    ).status
  ).toBe(404);
  expect(
    (
      await request(f.app)
        .post(s.root + '/permissions')
        .set(s.headers[role])
        .send({ recipientUserId: s.ids.Revoked })
    ).status
  ).toBe(404);
  expect(
    (
      await request(f.app)
        .patch(s.root + '/permissions/' + s.ids.Reader)
        .set(s.headers[role])
        .send({ canEdit: true })
    ).status
  ).toBe(403);
  expect(
    (
      await request(f.app)
        .delete(s.root + '/permissions/' + s.ids.Reader)
        .set(s.headers[role])
    ).status
  ).toBe(404);
});
it('el propietario lista, concede, modifica y revoca idempotentemente por id', async () => {
  const url = s.root + '/permissions';
  const list = await request(f.app).get(url).set(s.headers.Owner);
  expect(list.status).toBe(200);
  expect(list.body.permissions).toEqual(
    expect.arrayContaining([
      { recipientUserId: s.ids.Reader, username: 'Reader', canEdit: false, includeImages: false },
    ])
  );
  expect(JSON.stringify(list.body)).not.toContain('example.test');
  expect(
    (
      await request(f.app)
        .post(url)
        .set(s.headers.Owner)
        .send({ recipientUserId: s.ids.Revoked, canEdit: true, includeImages: false })
    ).status
  ).toBe(200);
  expect(
    (
      await request(f.app)
        .patch(url + '/' + s.ids.Editor)
        .set(s.headers.Owner)
        .send({ includeImages: true })
    ).status
  ).toBe(200);
  const edited = await request(f.app)
    .put('/api/notes/shared-notes/' + s.note)
    .set(s.headers.Editor)
    .send({ content: 'Texto nuevo' });
  expect(edited.body.note.images).toEqual([]);
  expect(edited.body.note.attachments).toEqual([]);
  for (let i = 0; i < 2; i++) {
    expect(
      (
        await request(f.app)
          .delete(url + '/' + s.ids.Editor)
          .set(s.headers.Owner)
      ).status
    ).toBe(204);
  }
  expect(
    (
      await request(f.app)
        .put('/api/notes/shared-notes/' + s.note)
        .set(s.headers.Editor)
        .send({ title: 'Denegada' })
    ).status
  ).toBe(403);
});
it('salir elimina exclusivamente la concesión del actor y es repetible', async () => {
  const url = '/api/notes/shared-notes/' + s.note + '/permission';
  for (let i = 0; i < 2; i++) {
    expect((await request(f.app).delete(url).set(s.headers.Reader)).status).toBe(204);
  }
  expect(
    (await f.db.pool.query('SELECT shared_with_id FROM shared_notes ORDER BY shared_with_id')).rows
  ).toEqual([{ shared_with_id: s.ids.Editor }]);
  expect(
    (await request(f.app).get('/api/notes/shared-notes').set(s.headers.Reader)).body.sharedNotes
  ).toEqual([]);
});
it('los alias rechazan destinatarios por nombre y cuerpo ambiguo', async () => {
  expect(
    (
      await request(f.app)
        .post('/api/notes/share')
        .set(s.headers.Owner)
        .send({ noteId: s.note, username: 'Reader' })
    ).status
  ).toBe(400);
  expect(
    (
      await request(f.app)
        .put(s.root + '/share-permissions')
        .set(s.headers.Owner)
        .send({ recipientUserId: s.ids.Reader, canEdit: true, email: 'reader@example.test' })
    ).status
  ).toBe(400);
});
it('los contratos nuevos son cerrados, incluido un editor de imágenes', async () => {
  for (const body of [{}, { canEdit: 'true' }, { canEdit: true, recipientUserId: s.ids.Reader }]) {
    expect(
      (
        await request(f.app)
          .patch(s.root + '/permissions/' + s.ids.Reader)
          .set(s.headers.Owner)
          .send(body)
      ).status
    ).toBe(400);
  }
  for (const field of ['images', 'user_id', 'is_deleted', 'color']) {
    expect(
      (
        await request(f.app)
          .put('/api/notes/shared-notes/' + s.note)
          .set(s.headers.Editor)
          .send({ title: 'x', [field]: 'x' })
      ).status
    ).toBe(400);
  }
  expect(
    (
      await request(f.app)
        .delete(s.root + '/permissions/no-uuid')
        .set(s.headers.Owner)
    ).status
  ).toBe(400);
});
it('el anónimo no lista ni abandona permisos', async () => {
  expect((await request(f.app).get(s.root + '/permissions')).status).toBe(401);
  expect(
    (
      await request(f.app)
        .delete('/api/notes/shared-notes/' + s.note + '/permission')
        .set('Origin', 'http://localhost:3000')
        .set('X-Requested-With', 'XMLHttpRequest')
    ).status
  ).toBe(401);
});
it('ninguna ruta administra una nota en papelera', async () => {
  await f.db.pool.query('UPDATE notes SET is_deleted=true,deleted_at=NOW() WHERE id=$1', [s.note]);
  expect(
    (
      await request(f.app)
        .get(s.root + '/permissions')
        .set(s.headers.Owner)
    ).status
  ).toBe(404);
  expect(
    (
      await request(f.app)
        .post('/api/notes/share')
        .set(s.headers.Owner)
        .send({ noteId: s.note, recipientUserId: s.ids.Reader })
    ).status
  ).toBe(404);
  expect(
    (
      await request(f.app)
        .put(s.root + '/share-permissions')
        .set(s.headers.Owner)
        .send({ recipientUserId: s.ids.Reader, canEdit: true })
    ).status
  ).toBe(403);
});
