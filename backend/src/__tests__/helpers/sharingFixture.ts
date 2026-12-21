import { jest } from '@jest/globals';
import { Express } from 'express';
import { Pool } from 'pg';
import { mint } from '../../services/sessionCredentials';
import { randomUUID } from 'crypto';
import { createTestDb, TestDb } from './testDb';
export interface SharingFixture {
  db: TestDb;
  app: Express;
  close(): Promise<void>;
}
export async function openSharingFixture(): Promise<SharingFixture> {
  const db = await createTestDb();
  const previous = process.env.DB_NAME;
  process.env.DB_NAME = db.name;
  jest.resetModules();
  let appPool: Pool | undefined;
  try {
    appPool = (await import('../../database')).pool;
    const app = (await import('../../app')).createApp();
    return {
      db,
      app,
      close: async () => {
        await appPool!.end();
        await db.drop();
        if (previous === undefined) {
          delete process.env.DB_NAME;
        } else {
          process.env.DB_NAME = previous;
        }
      },
    };
  } catch (e) {
    if (appPool) {
      await appPool.end();
    }
    await db.drop();
    if (previous === undefined) {
      delete process.env.DB_NAME;
    } else {
      process.env.DB_NAME = previous;
    }
    throw e;
  }
}
export async function seedSharing(f: SharingFixture) {
  await f.db.pool.query('TRUNCATE users CASCADE');
  const ids: Record<string, string> = {},
    headers: Record<string, Record<string, string>> = {};
  for (const name of ['Owner', 'Reader', 'Editor', 'Stranger', 'Revoked']) {
    const email = name.toLowerCase() + '@example.test';
    ids[name] = (
      await f.db.pool.query(
        'INSERT INTO users(username,email,password) VALUES($1,$2,$3) RETURNING id',
        [name, email, 'sintetica']
      )
    ).rows[0].id;
    const now = new Date();
    const session = (
      await f.db.pool.query(
        'INSERT INTO auth_sessions(id,user_id,auth_version,created_at,expires_at) VALUES($1,$2,1,$3,$4) RETURNING *',
        [randomUUID(), ids[name], now, new Date(now.getTime() + 604800000)]
      )
    ).rows[0];
    headers[name] = {
      Origin: 'http://localhost:3000',
      'X-Requested-With': 'XMLHttpRequest',
      Authorization: 'Bearer ' + mint(session, now, 'access'),
    };
  }
  const note = (
    await f.db.pool.query(
      "INSERT INTO notes(title,content,user_id,images) VALUES('Sintética','Texto',$1,ARRAY['/uploads/note-images/privada.png']) RETURNING id",
      [ids.Owner]
    )
  ).rows[0].id as string;
  for (const name of ['Reader', 'Editor', 'Revoked']) {
    await f.db.pool.query(
      'INSERT INTO shared_notes(note_id,owner_id,shared_with_id,can_edit,include_images) VALUES($1,$2,$3,$4,false)',
      [note, ids.Owner, ids[name], name === 'Editor']
    );
  }
  await f.db.pool.query('DELETE FROM shared_notes WHERE note_id=$1 AND shared_with_id=$2', [
    note,
    ids.Revoked,
  ]);
  return { ids, headers, note, root: '/api/notes/' + note };
}
