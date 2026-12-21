import request from 'supertest';
import fs from 'fs/promises';
import { storageFixture, storageEnv } from '../helpers/storageFixture';
import { synthetic } from '../helpers/syntheticImages';
let f: Awaited<ReturnType<typeof storageFixture>>, previous: NodeJS.ProcessEnv;
beforeEach(async () => {
  previous = { ...process.env };
  Object.assign(process.env, storageEnv);
  f = await storageFixture();
});
afterEach(async () => {
  await f.close();
  process.env = previous;
});
const post = (url: string, who = 'Owner') => request(f.app).post(url).set(f.headers[who]);
it.each(['/api/notes/upload-image', '/api/account/upload-profile-image', 'group'])(
  'sube un canónico en %s',
  async route => {
    const url = route === 'group' ? `/api/user-groups/${f.group}/notes/upload-image` : route;
    const input = await synthetic('png'),
      r = await post(url).attach('image', input, 'synthetic.png');
    expect(r.status).toBe(201);
    expect(r.body.attachment.id).toMatch(/^[a-f0-9-]{36}$/);
    expect(r.body.attachment.url).toMatch(/^\/api\/media\/pending\//);
    const a = (
      await f.db.pool.query('SELECT * FROM attachments WHERE id=$1', [r.body.attachment.id])
    ).rows[0];
    expect(a.canonical_ready).toBe(true);
    expect(a.state).toBe('pending');
    expect(await fs.readdir(f.root + '/tmp')).toEqual([]);
    expect((await fs.readFile(f.root + '/objects/' + a.object_key)).equals(input)).toBe(false);
  }
);
it('rechaza anónimo antes de reservar o parsear', async () => {
  const r = await request(f.app)
    .post('/api/notes/upload-image')
    .set('Origin', 'http://localhost:3000')
    .set('X-Requested-With', 'XMLHttpRequest')
    .attach('image', Buffer.from('x'), 'x');
  expect(r.status).toBe(401);
  expect((await f.db.pool.query('SELECT count(*) n FROM attachment_reservations')).rows[0].n).toBe(
    '0'
  );
});
it('rechaza destino ajeno antes del parser', async () => {
  const r = await post('/api/notes/upload-image?noteId=' + f.note, 'Stranger').attach(
    'image',
    Buffer.alloc(10485761),
    'x'
  );
  expect(r.status).toBe(404);
  expect((await f.db.pool.query('SELECT count(*) n FROM attachment_reservations')).rows[0].n).toBe(
    '0'
  );
});
it('rechaza formato y conserva la reserva hasta limpieza', async () => {
  const r = await post('/api/notes/upload-image').attach(
    'image',
    Buffer.from('<svg/>'),
    'image.png'
  );
  expect(r.status).toBe(400);
  expect(r.body.code).toBe('ATTACHMENT_FORMAT');
  expect(
    (await f.db.pool.query("SELECT count(*) n FROM file_deletion_jobs WHERE state='pending'"))
      .rows[0].n
  ).toBe('1');
});
it('límite multipart devuelve categoría cerrada', async () => {
  const r = await post('/api/notes/upload-image').attach('image', Buffer.alloc(10485761), 'x.png');
  expect(r.status).toBe(413);
  expect(r.body.code).toBe('ATTACHMENT_LIMIT');
});
it('creación reclama pendientes propios sin escribir images', async () => {
  const r = await post('/api/notes').send({
    title: 'Nueva',
    content: 'Texto',
    attachmentIds: [f.pending.id],
  });
  expect(r.status).toBe(201);
  expect(r.body.note.attachments[0].id).toBe(f.pending.id);
  expect(
    (await f.db.pool.query('SELECT images FROM notes WHERE id=$1', [r.body.note.id])).rows[0]
      .images || []
  ).toEqual([]);
});
it('creación con pendiente ajeno revierte también la nota', async () => {
  const r = await post('/api/notes').send({
    title: 'Revertida',
    attachmentIds: [f.groupPending.id],
  });
  expect(r.status).toBe(404);
  expect(
    (await f.db.pool.query("SELECT count(*) n FROM notes WHERE title='Revertida'")).rows[0].n
  ).toBe('0');
});
it('el cliente no envía paths, URL ni índice para asociar', async () => {
  for (const body of [
    { attachmentId: '/tmp/a' },
    { attachmentId: 'https://x/a' },
    { imageIndex: 0 },
    { attachmentId: f.pending.id, path: '/tmp/a' },
  ]) {
    expect((await post(`/api/notes/${f.note}/attachments`).send(body)).status).toBe(400);
  }
  expect(
    (await request(f.app).delete(`/api/groups/notes/${f.groupNote}/images/0`).set(f.headers.Owner))
      .status
  ).toBe(404);
});
it('borrar por id deniega el medio antes del worker', async () => {
  await f.repo.add(f.ids.Owner, f.personalTarget, f.pending.id);
  const url = `/api/media/notes/${f.note}/attachments/${f.pending.id}`;
  expect(
    (
      await request(f.app)
        .delete(`/api/notes/${f.note}/attachments/${f.pending.id}`)
        .set(f.headers.Owner)
    ).status
  ).toBe(204);
  expect((await request(f.app).get(url).set('Cookie', f.cookies.Owner)).status).toBe(404);
});
it('grupo expulsado no puede reclamar y alias sin contexto no existe', async () => {
  await f.db.pool.query(
    `WITH old AS (
 UPDATE group_members SET role='admin' WHERE group_id=$1 AND user_id=$2 RETURNING group_id
), next AS (
 UPDATE group_members SET role='owner' WHERE group_id IN(SELECT group_id FROM old) AND user_id=$3
) UPDATE user_groups SET owner_id=$3 WHERE id=$1`,
    [f.group, f.ids.Owner, f.ids.Reader]
  );
  await f.db.pool.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2', [
    f.group,
    f.ids.Owner,
  ]);
  expect(
    (
      await post(`/api/user-groups/${f.group}/notes/${f.groupNote}/attachments`).send({
        attachmentId: f.groupPending.id,
      })
    ).status
  ).toBe(404);
  expect(
    (await post('/api/uploads/group-note-image').attach('image', await synthetic('png'), 'x.png'))
      .status
  ).toBe(404);
});
it('autor expulsado no alcanza multipart', async () => {
  await f.db.pool.query(
    `WITH old AS (
 UPDATE group_members SET role='admin' WHERE group_id=$1 AND user_id=$2 RETURNING group_id
), next AS (
 UPDATE group_members SET role='owner' WHERE group_id IN(SELECT group_id FROM old) AND user_id=$3
) UPDATE user_groups SET owner_id=$3 WHERE id=$1`,
    [f.group, f.ids.Owner, f.ids.Reader]
  );
  await f.db.pool.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2', [
    f.group,
    f.ids.Owner,
  ]);
  const r = await post(`/api/user-groups/${f.group}/notes/upload-image`).attach(
    'image',
    Buffer.alloc(10485761),
    'synthetic.png'
  );
  expect(r.status).toBe(404);
  expect((await f.db.pool.query('SELECT count(*) n FROM attachment_reservations')).rows[0].n).toBe(
    '0'
  );
  expect(await fs.readdir(f.root)).toEqual(['objects']);
});
it('miembro actual sube por la ruta con grupo', async () => {
  const r = await post(`/api/user-groups/${f.group}/notes/upload-image`, 'Reader').attach(
    'image',
    await synthetic('png'),
    'synthetic.png'
  );
  expect(r.status).toBe(201);
  const a = (
    await f.db.pool.query(
      `SELECT a.state,a.uploader_id,s.kind,s.group_id FROM attachments a JOIN attachment_scopes s ON s.id=a.scope_id WHERE a.id=$1`,
      [r.body.attachment.id]
    )
  ).rows[0];
  expect(a).toEqual({
    state: 'pending',
    uploader_id: f.ids.Reader,
    kind: 'group',
    group_id: f.group,
  });
});
