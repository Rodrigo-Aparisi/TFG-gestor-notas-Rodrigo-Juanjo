import request from 'supertest';
import { mediaFixture, MediaFixture } from '../helpers/mediaFixture';
let f: MediaFixture;
beforeEach(async () => {
  f = await mediaFixture();
});
afterEach(() => f.close());
it('nota devuelve descriptor completo, relativo y sin clave', async () => {
  const r = await request(f.app).get('/api/notes').set(f.headers.Owner);
  expect(r.status).toBe(200);
  const n = r.body.notes.find((row: { id: string }) => row.id === f.note);
  expect(n.attachments).toEqual([
    { id: f.noteImage.id, width: 8, height: 8, type: 'image/png', url: f.urls.note },
  ]);
  expect(n.images).toEqual([f.urls.note]);
  expect(JSON.stringify(r.body)).not.toContain(f.noteImage.key);
  expect(JSON.stringify(r.body)).not.toContain('/uploads/');
});
it('compartidas sin permiso de imágenes no proyectan adjuntos', async () => {
  await f.db.pool.query('UPDATE shared_notes SET include_images=false WHERE shared_with_id=$1', [
    f.ids.Reader,
  ]);
  const r = await request(f.app).get('/api/notes/shared-notes').set(f.headers.Reader);
  expect(r.status).toBe(200);
  expect(r.body.sharedNotes[0].attachments).toEqual([]);
});
it('grupo y perfil usan el contexto de la asociación', async () => {
  const r = await request(f.app).get(`/api/user-groups/${f.group}/notes`).set(f.headers.Reader);
  expect(r.body.notes[0].attachments[0].url).toBe(f.urls.group);
  const members = await request(f.app)
    .get(`/api/user-groups/${f.group}/members`)
    .set(f.headers.Reader);
  expect(
    members.body.members.find((m: { user_id: string }) => m.user_id === f.ids.Owner)
      .profile_attachment.url
  ).toBe(f.urls.profile);
});
it('un path histórico no crea asociación ni descriptor', async () => {
  await f.db.pool.query('DELETE FROM note_attachments WHERE note_id=$1', [f.note]);
  const r = await request(f.app).get('/api/notes').set(f.headers.Owner);
  const n = r.body.notes.find((row: { id: string }) => row.id === f.note);
  expect(n.attachments).toEqual([]);
  expect(n.images).toEqual([]);
});
it('retirar la asociación confirmado invalida una URL ya entregada', async () => {
  const c = await f.db.pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('DELETE FROM note_attachments WHERE note_id=$1', [f.note]);
    expect((await request(f.app).get(f.urls.note).set('Cookie', f.cookies.Owner)).status).toBe(200);
    await c.query('COMMIT');
    expect((await request(f.app).get(f.urls.note).set('Cookie', f.cookies.Owner)).status).toBe(404);
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
});
