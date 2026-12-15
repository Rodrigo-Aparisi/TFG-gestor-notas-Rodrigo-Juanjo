/**
 * La app entera (createApp) contra una base Postgres real creada con el ejecutor: el arnés con
 * el que B y C escriben sus tests HTTP (spec A 3.6, K-33). Los ficheros subidos van a un
 * UPLOADS_DIR temporal propio.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import type { Express } from 'express';
import type { Pool } from 'pg';
import { TestDb, createTestDb } from '../helpers/testDb';

let db: TestDb;
let app: Express;
let appPool: Pool;
let uploads: string;
const saved = { DB_NAME: process.env.DB_NAME, UPLOADS_DIR: process.env.UPLOADS_DIR };

beforeAll(async () => {
  db = await createTestDb();
  uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'uploads-pg-'));
  process.env.UPLOADS_DIR = uploads;
  // database.ts construye el pool al importarse: con DB_NAME apuntando a la base de este fichero
  // y los módulos cargados de nuevo.
  process.env.DB_NAME = db.name;
  jest.resetModules();
  ({ pool: appPool } = await import('../../database'));
  const { createApp } = await import('../../app');
  app = createApp();
});

afterAll(async () => {
  await appPool.end();
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  fs.rmSync(uploads, { recursive: true, force: true });
  await db.drop();
});

const H = { 'X-Requested-With': 'XMLHttpRequest' };
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

/** Registra y entra; devuelve la cabecera de autorización y el id del usuario. */
async function signUp(name: string): Promise<{ auth: { Authorization: string }; id: string }> {
  const email = `${name}@example.test`;
  const register = await request(app)
    .post('/api/auth/register')
    .set(H)
    .send({ username: name, email, password: 'Prueba123' });
  expect(register.status).toBe(201);
  const login = await request(app)
    .post('/api/auth/login')
    .set(H)
    .send({ email, password: 'Prueba123' });
  expect(login.status).toBe(200);
  const { rows } = await db.pool.query('SELECT id FROM users WHERE email = $1', [email]);
  return { auth: { Authorization: `Bearer ${login.body.token}` }, id: rows[0].id };
}

const uploadProfileImage = (auth: { Authorization: string }) =>
  request(app)
    .post('/api/account/upload-profile-image')
    .set(H)
    .set(auth)
    .attach('image', PNG, { filename: 'a.png', contentType: 'image/png' });

/** La foto de perfil guardada en la base y si su fichero está en UPLOADS_DIR. */
async function profileImage(id: string): Promise<{ stored: string | null; onDisk: boolean }> {
  const { rows } = await db.pool.query('SELECT profile_image FROM users WHERE id = $1', [id]);
  const stored: string | null = rows[0]?.profile_image ?? null;
  const onDisk =
    stored !== null && fs.existsSync(path.join(uploads, stored.replace('/uploads/', '')));
  return { stored, onDisk };
}

describe('app against real PostgreSQL', () => {
  it('GET /api/health answers 200 with the database up', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('registers a user, logs in and reads the profile', async () => {
    const register = await request(app)
      .post('/api/auth/register')
      .set(H)
      .send({ username: 'ana_pg', email: 'ana_pg@example.test', password: 'Prueba123' });
    expect(register.status).toBe(201);

    const login = await request(app)
      .post('/api/auth/login')
      .set(H)
      .send({ email: 'ana_pg@example.test', password: 'Prueba123' });
    expect(login.status).toBe(200);

    const profile = await request(app)
      .get('/api/account/profile')
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(profile.status).toBe(200);
    expect(profile.body.user.username).toBe('ana_pg');

    const { rows } = await db.pool.query('SELECT count(*)::int AS n FROM refresh_tokens');
    expect(rows[0].n).toBe(1);
  });

  it('replaces the profile image: the row points to the new file and the old one leaves UPLOADS_DIR', async () => {
    const { auth, id } = await signUp('luis_pg');
    expect((await uploadProfileImage(auth)).status).toBe(200);
    const first = await profileImage(id);
    expect(first.stored).toMatch(/^\/uploads\/profile-images\/profile-\d+-\d+\.png$/);
    expect(first.onDisk).toBe(true);

    expect((await uploadProfileImage(auth)).status).toBe(200);
    const second = await profileImage(id);
    expect(second.stored).not.toBe(first.stored);
    expect(second.onDisk).toBe(true);
    expect(fs.existsSync(path.join(uploads, first.stored!.replace('/uploads/', '')))).toBe(false);
  });

  it('deletes the account only with its password: the row, its sessions and its image go', async () => {
    const { auth, id } = await signUp('eva_pg');
    expect((await uploadProfileImage(auth)).status).toBe(200);
    const image = await profileImage(id);
    expect(image.onDisk).toBe(true);
    const sessions = async () =>
      (
        await db.pool.query('SELECT count(*)::int AS n FROM refresh_tokens WHERE user_id = $1', [
          id,
        ])
      ).rows[0].n;
    expect(await sessions()).toBe(1);

    const wrong = await request(app)
      .delete('/api/account/delete')
      .set(H)
      .set(auth)
      .send({ password: 'otra' });
    expect(wrong.status).toBe(401);
    expect(await profileImage(id)).toEqual(image);

    const res = await request(app)
      .delete('/api/account/delete')
      .set(H)
      .set(auth)
      .send({ password: 'Prueba123' });
    expect(res.status).toBe(200);
    const { rows } = await db.pool.query('SELECT count(*)::int AS n FROM users WHERE id = $1', [
      id,
    ]);
    expect(rows[0].n).toBe(0);
    expect(await sessions()).toBe(0);
    expect(fs.existsSync(path.join(uploads, image.stored!.replace('/uploads/', '')))).toBe(false);
  });
});
