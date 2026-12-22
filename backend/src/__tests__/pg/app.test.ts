import { AttachmentRepository } from '../../attachments/repository';
import { runDeletionBatch } from '../../attachments/worker';
import { synthetic } from '../helpers/syntheticImages';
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
const saved = {
  DB_NAME: process.env.DB_NAME,
  UPLOADS_DIR: process.env.UPLOADS_DIR,
  ATTACHMENTS_BUDGET_BYTES: process.env.ATTACHMENTS_BUDGET_BYTES,
  ATTACHMENTS_FREE_RESERVE_BYTES: process.env.ATTACHMENTS_FREE_RESERVE_BYTES,
  ATTACHMENTS_BACKUP_SAME_DEVICE: process.env.ATTACHMENTS_BACKUP_SAME_DEVICE,
};

beforeAll(async () => {
  db = await createTestDb();
  uploads = fs.mkdtempSync(path.join(os.tmpdir(), 'uploads-pg-'));
  process.env.UPLOADS_DIR = uploads;
  // database.ts construye el pool al importarse: con DB_NAME apuntando a la base de este fichero
  // y los módulos cargados de nuevo.
  process.env.DB_NAME = db.name;
  jest.resetModules();
  ({ pool: appPool } = await import('../../database'));
  Object.assign(process.env, {
    ATTACHMENTS_BUDGET_BYTES: '10737418240',
    ATTACHMENTS_FREE_RESERVE_BYTES: '1048576',
    ATTACHMENTS_BACKUP_SAME_DEVICE: 'false',
  });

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

const H = { Origin: 'http://localhost:3000', 'X-Requested-With': 'XMLHttpRequest' };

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

const uploadProfileImage = async (auth: { Authorization: string }) =>
  request(app)
    .post('/api/account/upload-profile-image')
    .set(H)
    .set(auth)
    .attach('image', await synthetic('png'), {
      filename: 'synthetic.png',
      contentType: 'image/png',
    });
async function attachProfile(auth: { Authorization: string }) {
  const upload = await uploadProfileImage(auth);
  expect(upload.status).toBe(201);
  const associated = await request(app)
    .post('/api/account/attachments')
    .set(H)
    .set(auth)
    .send({ attachmentId: upload.body.attachment.id });
  expect(associated.status).toBe(200);
  return associated.body.items[0] as { id: string; url: string };
}
async function registeredProfile(id: string) {
  return (
    (
      await db.pool.query(
        `SELECT a.id,a.object_key,a.state FROM profile_attachments p
  JOIN attachments a ON a.id=p.attachment_id WHERE p.user_id=$1`,
        [id]
      )
    ).rows[0] || null
  );
}

/** La foto de perfil guardada en la base y si su fichero está en UPLOADS_DIR. */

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

    const { rows } = await db.pool.query('SELECT count(*)::int AS n FROM auth_sessions');
    expect(rows[0].n).toBe(1);
  });

  it('replaces the profile image: the row points to the new file and the old one leaves UPLOADS_DIR', async () => {
    const { auth, id } = await signUp('luis_pg');
    const first = await attachProfile(auth),
      firstRow = await registeredProfile(id);
    expect(firstRow.id).toBe(first.id);
    expect(firstRow.state).toBe('active');
    const second = await attachProfile(auth),
      secondRow = await registeredProfile(id);
    expect(second.id).not.toBe(first.id);
    expect(secondRow.id).toBe(second.id);
    expect(fs.existsSync(path.join(uploads, 'objects', secondRow.object_key))).toBe(true);
    expect(
      (await db.pool.query('SELECT profile_image FROM users WHERE id=$1', [id])).rows[0]
        .profile_image
    ).toBeNull();
    expect(
      (await db.pool.query('SELECT state FROM attachments WHERE id=$1', [first.id])).rows[0].state
    ).toBe('deletion_pending');
    expect(
      (
        await db.pool.query('SELECT state FROM file_deletion_jobs WHERE attachment_id=$1', [
          first.id,
        ])
      ).rows[0].state
    ).toBe('pending');
    expect(fs.existsSync(path.join(uploads, 'objects', firstRow.object_key))).toBe(true);
    await drainUploads();
    expect(fs.existsSync(path.join(uploads, 'objects', firstRow.object_key))).toBe(false);
    expect(
      (
        await db.pool.query('SELECT state FROM file_deletion_jobs WHERE attachment_id=$1', [
          first.id,
        ])
      ).rows[0].state
    ).toBe('done');
  });

  it('deletes the account only with its password: the row, its sessions and its image go', async () => {
    const { auth, id } = await signUp('eva_pg');
    const image = await attachProfile(auth),
      row = await registeredProfile(id);
    const sessions = async () =>
      (await db.pool.query('SELECT count(*)::int AS n FROM auth_sessions WHERE user_id=$1', [id]))
        .rows[0].n;
    expect(await sessions()).toBe(1);
    const wrong = await request(app)
      .delete('/api/account/delete')
      .set(H)
      .set(auth)
      .send({ password: 'otra' });
    expect(wrong.status).toBe(403);
    expect(wrong.body.error.code).toBe('REAUTH_FAILED');
    expect(await registeredProfile(id)).toEqual(row);
    const deleted = await request(app)
      .delete('/api/account/delete')
      .set(H)
      .set(auth)
      .send({ password: 'Prueba123' });
    expect(deleted.status).toBe(200);
    expect(
      (await db.pool.query('SELECT count(*)::int n FROM users WHERE id=$1', [id])).rows[0].n
    ).toBe(0);
    expect(await sessions()).toBe(0);
    expect(await registeredProfile(id)).toBeNull();
    expect(
      (
        await db.pool.query('SELECT state FROM file_deletion_jobs WHERE attachment_id=$1', [
          image.id,
        ])
      ).rows[0].state
    ).toBe('pending');
    expect(fs.existsSync(path.join(uploads, 'objects', row.object_key))).toBe(true);
    await drainUploads();
    expect(fs.existsSync(path.join(uploads, 'objects', row.object_key))).toBe(false);
    expect(
      (
        await db.pool.query('SELECT state FROM file_deletion_jobs WHERE attachment_id=$1', [
          image.id,
        ])
      ).rows[0].state
    ).toBe('done');
  });
});

const drainUploads = () =>
  runDeletionBatch(
    new AttachmentRepository(
      db.pool,
      process.env,
      () => new Date(),
      async () => 10737418240n
    ),
    uploads
  );

it.each([
  ['json', 400, 'INVALID_JSON'],
  ['tamaño', 413, 'PAYLOAD_TOO_LARGE'],
  ['origen', 403, 'ORIGIN_DENIED'],
])('rechaza %s con un error estructurado', async (kind, status, code) => {
  const r = await request(app)
    .post('/api/auth/login')
    .set(H)
    .set('Origin', kind === 'origen' ? 'https://otro.example' : H.Origin)
    .set('Content-Type', 'application/json')
    .send(
      kind === 'json' ? '{' : JSON.stringify({ email: 'x'.repeat(kind === 'tamaño' ? 200000 : 1) })
    );
  expect(r.status).toBe(status);
  expect(r.body.error).toEqual({ message: expect.any(String), code });
});
