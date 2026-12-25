import { randomBytes } from 'crypto';
import { digest } from '../../services/sessionCredentials';
import { mediaFixture } from './mediaFixture';

/** Notas, carpetas y llaves puestas a mano en la base, para probar qué ve cada llave. */
export async function readKeyFixture() {
  const f = await mediaFixture();
  const one = async (text: string, values: unknown[]) =>
    (await f.db.pool.query(text, values)).rows[0].id;
  const note = (
    title: string,
    { content = '', who = 'Owner', at = '2029-05-01 10:00', deleted = false } = {}
  ): Promise<string> =>
    one(
      `INSERT INTO notes(title,content,user_id,created_at,updated_at,is_deleted,deleted_at)
      VALUES($1,$2,$3,$4,$4,$5,CASE WHEN $5 THEN now() END) RETURNING id`,
      [title, content, f.ids[who], at, deleted]
    );
  const folder = async (name: string, notes: string[] = [], who = 'Owner'): Promise<number> => {
    const id = await one('INSERT INTO note_groups(name,user_id) VALUES($1,$2) RETURNING id', [
      name,
      f.ids[who],
    ]);
    for (const n of notes) {
      await f.db.pool.query('INSERT INTO note_group_items(group_id,note_id) VALUES($1,$2)', [
        id,
        n,
      ]);
    }
    return id;
  };
  /** Sin carpetas, la llave ve todas las notas. */
  const key = async ({
    folders,
    reminders = true,
    who = 'Owner',
    purpose = 'asistente',
    autonomy = 'lee',
  }: {
    folders?: number[];
    reminders?: boolean;
    who?: string;
    purpose?: string;
    autonomy?: string;
  } = {}) => {
    const token = 'olk_' + randomBytes(32).toString('base64url');
    const keyId: string = await one(
      `INSERT INTO read_keys(user_id,name,digest,all_notes,reminders,created_at,expires_at,purpose,autonomy)
      VALUES($1,'Prueba',$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [
        f.ids[who],
        digest(token),
        !folders,
        reminders && purpose === 'asistente',
        f.now(),
        new Date(f.now().getTime() + 86_400_000),
        purpose,
        autonomy,
      ]
    );
    for (const id of folders ?? []) {
      await f.db.pool.query(
        'INSERT INTO read_key_folders(key_id,folder_id,owner_id) VALUES($1,$2,$3)',
        [keyId, id, f.ids[who]]
      );
    }
    return { token, keyId, userId: f.ids[who] };
  };
  return { ...f, addNote: note, addFolder: folder, addKey: key };
}
export type ReadKeyFixture = Awaited<ReturnType<typeof readKeyFixture>>;
