/**
 * Ficheros subidos con la app entera (createApp, K-10, K-20): se escriben y se sirven bajo
 * UPLOADS_DIR, el reemplazo de la foto de perfil borra la anterior en esa misma raíz y las URLs
 * nuevas de perfil y de grupo salen con API_URL. Base de datos y autenticación simuladas.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import request from 'supertest';
import { pool } from '../database';
import { createApp } from '../app';

jest.mock('../database', () => ({ pool: { query: jest.fn() } }));
jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.user = { id: 'u-1', email: 'ana@example.test' };
    next();
  },
}));

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);
const H = { 'X-Requested-With': 'XMLHttpRequest' };
const query = pool.query as jest.Mock;
const saved = {
  UPLOADS_DIR: process.env.UPLOADS_DIR,
  API_URL: process.env.API_URL,
  APP_URL_2: process.env.APP_URL_2,
};
let root: string;
let app: express.Express;

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'uploads-'));
  process.env.UPLOADS_DIR = root;
  process.env.API_URL = 'https://notas.example.test/api';
  delete process.env.APP_URL_2;
  app = createApp();
});

afterAll(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  fs.rmSync(root, { recursive: true, force: true });
});

describe('uploads under UPLOADS_DIR', () => {
  it('stores a note image there and serves it at /uploads and /note-images', async () => {
    const res = await request(app)
      .post('/api/notes/upload-image')
      .set(H)
      .attach('image', PNG, { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(200);
    const url: string = res.body.data.imageUrl;
    expect(url).toMatch(/^\/uploads\/note-images\/\d+-\d+\.png$/);
    expect(fs.existsSync(path.join(root, url.replace('/uploads/', '')))).toBe(true);

    const viaUploads = await request(app).get(url);
    expect(viaUploads.status).toBe(200);
    expect(viaUploads.headers['content-type']).toBe('image/png');
    expect((await request(app).get(url.replace('/uploads', ''))).status).toBe(200);
  });

  it('replaces the profile image, deletes the old one and answers with an API_URL URL', async () => {
    fs.mkdirSync(path.join(root, 'profile-images'), { recursive: true });
    fs.writeFileSync(path.join(root, 'profile-images', 'profile-old.png'), PNG);
    query
      .mockResolvedValueOnce({
        rows: [{ profile_image: '/uploads/profile-images/profile-old.png' }],
      })
      .mockImplementationOnce(async (_sql: string, [image]: string[]) => ({
        rows: [{ id: 'u-1', username: 'ana', email: 'ana@example.test', profile_image: image }],
      }));

    const res = await request(app)
      .post('/api/account/upload-profile-image')
      .set(H)
      .attach('image', PNG, { filename: 'b.png', contentType: 'image/png' });
    expect(res.status).toBe(200);
    expect(res.body.profile_image).toMatch(
      /^https:\/\/notas\.example\.test\/uploads\/profile-images\/profile-\d+-\d+\.png$/
    );
    expect(fs.existsSync(path.join(root, 'profile-images', 'profile-old.png'))).toBe(false);
    const stored = new URL(res.body.profile_image).pathname;
    expect((await request(app).get(stored)).status).toBe(200);
  });

  it('stores a group note image there and answers with an API_URL URL', async () => {
    // requireGroupMember comprueba la pertenencia al grupo antes de la subida.
    query.mockResolvedValueOnce({ rows: [{ role: 'member' }] });
    const res = await request(app)
      .post('/api/user-groups/11111111-1111-4111-8111-111111111111/notes/upload-image')
      .set(H)
      .attach('image', PNG, { filename: 'c.png', contentType: 'image/png' });
    expect(res.status).toBe(200);
    const url: string = res.body.data.imageUrl;
    expect(url).toMatch(
      /^https:\/\/notas\.example\.test\/uploads\/group-note-images\/\d+-\d+\.png$/
    );
    expect((await request(app).get(new URL(url).pathname)).status).toBe(200);
  });
});
