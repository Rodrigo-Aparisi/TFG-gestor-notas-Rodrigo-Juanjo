import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { randomUUID } from 'crypto';
import { openSharingFixture, seedSharing } from './sharingFixture';
export const syntheticPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mM4ISeHFTEMLQkAkL9BAc9woTwAAAAASUVORK5CYII=',
  'base64'
);
export async function mediaFixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'b11-media-'));
  const previous = process.env.UPLOADS_DIR;
  process.env.UPLOADS_DIR = root;
  const f = await openSharingFixture();
  const s = await seedSharing(f);
  const credentials = await import('../../services/sessionCredentials');
  let now = new Date('2030-01-01T00:00:00Z');
  const spy = jest.spyOn(credentials.sessionClock, 'now').mockImplementation(() => now);
  await f.db.pool.query('UPDATE auth_sessions SET created_at=$1,expires_at=$2', [
    new Date(now.getTime() - 3600000),
    new Date(now.getTime() + 518400000),
  ]);
  const cookies: Record<string, string> = {};
  for (const [name, id] of Object.entries(s.ids)) {
    const row = (await f.db.pool.query('SELECT * FROM auth_sessions WHERE user_id=$1', [id]))
      .rows[0];
    cookies[name] = 'media_token=' + credentials.mint(row, now, 'media');
    s.headers[name].Authorization = 'Bearer ' + credentials.mint(row, now, 'access');
  }
  const group = (
    await f.db.pool.query(
      "INSERT INTO user_groups(name,owner_id) VALUES('Grupo sintético',$1) RETURNING id",
      [s.ids.Owner]
    )
  ).rows[0].id;
  for (const name of ['Owner', 'Reader']) {
    await f.db.pool.query('INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,$3)', [
      group,
      s.ids[name],
      name === 'Owner' ? 'owner' : 'member',
    ]);
  }
  const groupNote = (
    await f.db.pool.query(
      "INSERT INTO group_notes(title,content,user_id,group_id) VALUES('Sintética','Texto',$1,$2) RETURNING id",
      [s.ids.Owner, group]
    )
  ).rows[0].id;
  const personal = (
    await f.db.pool.query(
      "INSERT INTO attachment_scopes(kind,user_id) VALUES('personal',$1) RETURNING id",
      [s.ids.Owner]
    )
  ).rows[0].id;
  const grouped = (
    await f.db.pool.query(
      "INSERT INTO attachment_scopes(kind,group_id) VALUES('group',$1) RETURNING id",
      [group]
    )
  ).rows[0].id;
  await fs.mkdir(path.join(root, 'objects'));
  async function object(scope: string, state = 'active', ready = true, uploader = s.ids.Owner) {
    const id = randomUUID(),
      key = randomUUID();
    await f.db.pool.query(
      `INSERT INTO attachments(id,object_key,scope_id,uploader_id,bytes,format,width,height,state,canonical_ready,created_at,updated_at)
      VALUES($1,$2,$3,$4,$5,'png',8,8,$6,$7,$8,$8)`,
      [id, key, scope, uploader, syntheticPng.length, state, ready, now]
    );
    await fs.writeFile(path.join(root, 'objects', key), syntheticPng);
    return { id, key };
  }
  const note = await object(personal),
    groupedImage = await object(grouped),
    pending = await object(personal, 'pending'),
    groupPending = await object(grouped, 'pending');
  await f.db.pool.query('INSERT INTO note_attachments VALUES($1,$2,0)', [s.note, note.id]);
  await f.db.pool.query('INSERT INTO profile_attachments VALUES($1,$2,0)', [s.ids.Owner, note.id]);
  await f.db.pool.query('INSERT INTO group_note_attachments VALUES($1,$2,0)', [
    groupNote,
    groupedImage.id,
  ]);
  await f.db.pool.query('UPDATE shared_notes SET include_images=true WHERE note_id=$1', [s.note]);
  const urls = {
    note: `/api/media/notes/${s.note}/attachments/${note.id}`,
    group: `/api/media/group-notes/${groupNote}/attachments/${groupedImage.id}`,
    profile: `/api/media/profiles/${s.ids.Owner}/attachments/${note.id}`,
    pending: `/api/media/pending/${pending.id}/attachments/${pending.id}`,
    groupPending: `/api/media/pending/${groupPending.id}/attachments/${groupPending.id}`,
  };
  return {
    ...f,
    ...s,
    root,
    cookies,
    group,
    groupNote,
    noteImage: note,
    pending,
    groupPending,
    urls,
    object,
    personal,
    now: () => now,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
    close: async () => {
      spy.mockRestore();
      await f.close();
      await fs.rm(root, { recursive: true, force: true });
      if (previous === undefined) {
        delete process.env.UPLOADS_DIR;
      } else {
        process.env.UPLOADS_DIR = previous;
      }
    },
  };
}
export type MediaFixture = Awaited<ReturnType<typeof mediaFixture>>;
