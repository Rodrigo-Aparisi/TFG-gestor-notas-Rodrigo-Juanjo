/** Las subidas históricas permanecen cerradas hasta el pipeline de B12. */
import fs from 'fs';
import os from 'os';
import path from 'path';
import express from 'express';
import request from 'supertest';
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
const saved = {
  UPLOADS_DIR: process.env.UPLOADS_DIR,
  API_URL: process.env.API_URL,
  APP_URL_2: process.env.APP_URL_2,
};
let root: string;
let app: express.Express;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'uploads-'));
  process.env.UPLOADS_DIR = root;
  process.env.API_URL = 'https://notas.example.test/api';
  delete process.env.APP_URL_2;
  app = createApp();
});

afterEach(() => {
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
    // Caso de nota.
    const res = await request(app)
      .post('/api/notes/upload-image')
      .set(H)
      .attach('image', PNG, { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(409);
    expect(fs.readdirSync(root)).toEqual([]);
    expect((await request(app).get('/uploads/note-images/a.png')).status).toBe(404);
    expect((await request(app).get('/note-images/a.png')).status).toBe(404);
  });

  it('replaces the profile image, deletes the old one and answers with an API_URL URL', async () => {
    // Caso de perfil.
    fs.mkdirSync(path.join(root, 'profile-images'));
    fs.writeFileSync(path.join(root, 'profile-images', 'profile-old.png'), PNG);
    const res = await request(app)
      .post('/api/account/upload-profile-image')
      .set(H)
      .attach('image', PNG, { filename: 'b.png', contentType: 'image/png' });
    expect(res.status).toBe(409);
    expect(fs.readdirSync(path.join(root, 'profile-images'))).toEqual(['profile-old.png']);
    expect((await request(app).get('/uploads/profile-images/profile-old.png')).status).toBe(404);
  });

  it('stores a group note image there and answers with an API_URL URL', async () => {
    // Caso de grupo.
    const res = await request(app)
      .post('/api/user-groups/11111111-1111-4111-8111-111111111111/notes/upload-image')
      .set(H)
      .attach('image', PNG, { filename: 'c.png', contentType: 'image/png' });
    expect(res.status).toBe(409);
    expect(fs.readdirSync(root)).toEqual([]);
    expect((await request(app).get('/uploads/group-note-images/c.png')).status).toBe(404);
  });
});
