import { Pool, PoolClient } from 'pg';
import { pool } from '../database';
import { UnauthorizedError } from '../errors/AppError';
import { noteName } from '../export/noteFile';
import { PathBook, safeName } from '../export/names';
import { visibleAttachments } from '../media/registry';
import { FOLDER_SEEN, KeyScope, NOTE_SEEN, TRASH_SEEN } from '../noteAccess';
import { sessionClock } from '../services/sessionCredentials';
import { withTransaction } from '../utils/db';

export const STATEMENT_MS = 8000;
/** En la bóveda es la carpeta de las imágenes: ninguna de notas puede llamarse igual. */
export const IMAGES_FOLDER = 'Imágenes';

/** Cambia con todo lo que se ve en el archivo: texto, color, carpetas e imágenes. */
export const REV = `md5(concat_ws('|',n.version,n.color,
  (SELECT string_agg(i.group_id::text,',' ORDER BY i.group_id)
    FROM note_group_items i WHERE i.note_id=n.id),
  (SELECT string_agg(a.attachment_id::text,',' ORDER BY a.position,a.attachment_id)
    FROM note_attachments a WHERE a.note_id=n.id)))`;

export const keyGone = () =>
  new UnauthorizedError('Esta llave no vale o ha caducado', 'READ_KEY_INVALID');

/**
 * Todo lo que se lee es de un mismo instante. Una llave borrada a mitad es un error y no una lista
 * vacía: quien la recibe creería que se han borrado todas las notas.
 */
async function reading<T>(
  scope: KeyScope,
  work: (c: PoolClient, allNotes: boolean) => Promise<T>,
  db: Pick<Pool, 'connect'>
): Promise<T> {
  return withTransaction(async c => {
    await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await c.query(`SET LOCAL statement_timeout=${STATEMENT_MS}`);
    const key = await c.query<{ all_notes: boolean }>(
      'SELECT all_notes FROM read_keys WHERE id=$1 AND user_id=$2',
      [scope.keyId, scope.userId]
    );
    if (!key.rows.length) {
      throw keyGone();
    }
    return work(c, key.rows[0].all_notes);
  }, db);
}

/** Qué notas hay, dónde van y cómo se llaman, sin sus textos. */
export const listVault = (scope: KeyScope, db: Pick<Pool, 'connect'> = pool) =>
  reading(
    scope,
    async (c, allNotes) => {
      const who = [scope.keyId, scope.userId];
      const folders = await c.query<{ id: number; name: string }>(
        `SELECT g.id,g.name FROM note_groups g WHERE ${FOLDER_SEEN} ORDER BY g.id`,
        who
      );
      // Una nota sin título se llama como su primera línea: basta con el principio del texto.
      const notes = await c.query<{
        id: string;
        rev: string;
        title: string;
        start: string;
        folderIds: number[];
      }>(
        `SELECT n.id,${REV} AS rev,n.title,
          CASE WHEN n.title ~ '\\S' THEN '' ELSE COALESCE(left(n.content,4000),'') END AS start,
          ARRAY(SELECT g.id FROM note_group_items i JOIN note_groups g ON g.id=i.group_id
            WHERE i.note_id=n.id AND ${FOLDER_SEEN} ORDER BY g.id) AS "folderIds"
        FROM notes n WHERE ${NOTE_SEEN} ORDER BY n.id`,
        who
      );
      const trash = await c.query<{ id: string }>(
        `SELECT n.id FROM notes n WHERE ${TRASH_SEEN} ORDER BY n.id`,
        who
      );
      const titles = new Map(notes.rows.map(n => [n.id, n.title]));
      const book = new PathBook();
      book.take('', IMAGES_FOLDER);
      return {
        /** Para que una llave de otra cuenta no se use por error con la bóveda de esta. */
        account: scope.userId,
        scope: allNotes ? ('all' as const) : ('folders' as const),
        folders: folders.rows.map(g => ({
          id: g.id,
          name: g.name,
          file: book.take('', safeName(g.name, 'Carpeta')),
        })),
        notes: notes.rows.map(({ id, rev, title, start, folderIds }) => ({
          id,
          rev,
          folderIds,
          file: safeName(
            noteName({ title, content: start }, other => titles.get(other)),
            'Nota'
          ),
        })),
        trash: trash.rows.map(n => n.id),
      };
    },
    db
  );

/** Los textos tal como están guardados. Las que no se ven, simplemente no salen. */
export const readVaultNotes = (scope: KeyScope, ids: string[], db: Pick<Pool, 'connect'> = pool) =>
  reading(
    scope,
    async c => {
      const found = await c.query<{
        id: string;
        rev: string;
        title: string;
        content: string;
        color: string | null;
        created: Date;
      }>(
        `SELECT n.id,${REV} AS rev,n.title,COALESCE(n.content,'') AS content,n.color,
          n.created_at AS created
        FROM notes n WHERE ${NOTE_SEEN} AND n.id=ANY($3::uuid[]) ORDER BY n.id`,
        [scope.keyId, scope.userId, ids]
      );
      const notes = [];
      for (const note of found.rows) {
        const images = await visibleAttachments(
          c,
          scope.userId,
          'notes',
          note.id,
          sessionClock.now()
        );
        notes.push({ ...note, images: images.map(({ id, format }) => ({ id, format })) });
      }
      return { notes };
    },
    db
  );

/** La imagen de una nota que ve la llave. */
export const findVaultImage = (scope: KeyScope, id: string, db: Pick<Pool, 'connect'> = pool) =>
  reading(
    scope,
    async c => {
      const owner = await c.query<{ id: string }>(
        `SELECT n.id FROM note_attachments a JOIN notes n ON n.id=a.note_id
        WHERE a.attachment_id=$3 AND ${NOTE_SEEN} LIMIT 1`,
        [scope.keyId, scope.userId, id]
      );
      if (!owner.rows.length) {
        return undefined;
      }
      const images = await visibleAttachments(
        c,
        scope.userId,
        'notes',
        owner.rows[0].id,
        sessionClock.now()
      );
      return images.find(image => image.id === id);
    },
    db
  );
