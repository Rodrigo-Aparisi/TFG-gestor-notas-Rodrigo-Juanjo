import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { createApp } from '../app';
import { createNoteSchema } from '../validation/schemas/note.schema';
import { groupNoteCreateBody } from '../validation/schemas/operations.schema';
jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
const aliases = [
  '/uploads/a.png',
  '/note-images/a.png',
  '/profile-images/a.png',
  '/group-note-images/a.png',
  '/api/uploads/a.png',
  '/api/note-images/a.png',
];
it.each(['get', 'head'] as const)('los alias no sirven ni HTML por %s', async method => {
  const app = createApp();
  for (const url of aliases) {
    const r = await request(app)[method](url);
    expect(r.status).toBe(404);
    expect(r.headers['content-type'] || '').not.toContain('text/html');
  }
});
it('los esquemas no conservan compatibilidad de rutas', () => {
  for (const value of [...aliases, 'https://localhost/uploads/a.png']) {
    expect(createNoteSchema.safeParse({ title: 'T', images: [value] }).success).toBe(false);
    expect(groupNoteCreateBody.safeParse({ title: 'T', images: [value] }).success).toBe(false);
  }
});
it('Express no monta archivos estáticos', () => {
  const source = fs.readFileSync(path.join(__dirname, '../app.ts'), 'utf8');
  expect(source).not.toMatch(/express\.static\s*\(/);
});
it('nginx excluye los alias antes del fallback', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../../frontend/nginx.conf'), 'utf8');
  expect(source).toContain('uploads|note-images|profile-images|group-note-images');
  expect(source).toContain('location /api/media');
  expect(source).not.toMatch(/alias\s+.*uploads/);
});
it('monta medios y no habilita subidas anteriores al pipeline', async () => {
  const app = createApp();
  for (const url of [
    '/api/notes/upload-image',
    '/api/account/upload-profile-image',
    '/api/user-groups/11111111-1111-4111-8111-111111111111/notes/upload-image',
  ]) {
    const r = await request(app)
      .post(url)
      .set('Origin', 'http://localhost:3000')
      .set('X-Requested-With', 'XMLHttpRequest');
    expect(r.status).toBe(401);
    expect(r.body.code).not.toBe('MEDIA_PIPELINE_PENDING');
  }
});
