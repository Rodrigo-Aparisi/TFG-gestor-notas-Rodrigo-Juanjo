import { PoolClient } from 'pg';
import { ConflictError, ForbiddenError, NotFoundError } from '../errors/AppError';
import { FOLDER_SEEN, KeyScope, NOTE_SEEN } from '../noteAccess';
import { lockPrincipals } from '../services/groupLocks';
import { saveNoteText, startHistory } from '../services/noteHistory';
import { sessionClock } from '../services/sessionCredentials';
import { withTransaction } from '../utils/db';
import { mutateOwnedNotes } from '../utils/noteLifecycle';
import { settleDiary } from '../utils/diary';
import { addFolder, folderNamed } from '../utils/ownedFolders';
import { ObsidianChange, ObsidianCreate } from '../validation/schemas/obsidian.schema';
import { keyGone, REV, STATEMENT_MS } from './read';

const changed = () => new ConflictError('La nota ha cambiado mientras tanto', 'NOTE_CHANGED');

/** Mientras dura el cambio nadie puede borrar la llave. Devuelve si ve todas las notas. */
async function holdKey(c: PoolClient, scope: KeyScope): Promise<boolean> {
  const key = await c.query<{ all_notes: boolean }>(
    `SELECT all_notes FROM read_keys
    WHERE id=$1 AND user_id=$2 AND purpose='obsidian' AND expires_at>$3 FOR KEY SHARE`,
    [scope.keyId, scope.userId, sessionClock.now()]
  );
  if (!key.rows.length) {
    throw keyGone();
  }
  return key.rows[0].all_notes;
}

/** Los bloqueos van siempre en el mismo orden: cuenta, llave, nota y carpeta. */
export const writing = <T>(
  scope: KeyScope,
  work: (c: PoolClient, allNotes: boolean) => Promise<T>
) =>
  withTransaction(async c => {
    await c.query(`SET LOCAL statement_timeout=${STATEMENT_MS}`);
    await lockPrincipals(c, [scope.userId]);
    return work(c, await holdKey(c, scope));
  });

export async function revOf(
  c: PoolClient,
  scope: KeyScope,
  id: string
): Promise<string | undefined> {
  const seen = await c.query<{ rev: string }>(
    `SELECT ${REV} AS rev FROM notes n WHERE n.id=$3 AND ${NOTE_SEEN}`,
    [scope.keyId, scope.userId, id]
  );
  return seen.rows[0]?.rev;
}

/** La nota ya está bloqueada: aquí se decide con lo que hay de verdad. */
async function assertRev(c: PoolClient, scope: KeyScope, id: string, rev: string) {
  const current = await revOf(c, scope, id);
  if (current === undefined) {
    throw new NotFoundError('Nota no encontrada');
  }
  if (current !== rev) {
    throw changed();
  }
}

/** Una llave de carpetas no puede dejar una nota donde ella misma no la ve: se deshace todo. */
export async function stillSeen(c: PoolClient, scope: KeyScope, id: string) {
  const rev = await revOf(c, scope, id);
  if (rev === undefined) {
    throw new ForbiddenError('Esta llave solo llega a sus carpetas', 'OUT_OF_REACH');
  }
  return { id, rev };
}

async function putInFolder(c: PoolClient, scope: KeyScope, noteId: string, folderId: number) {
  const folder = await c.query(
    `SELECT 1 FROM note_groups g WHERE g.id=$3 AND ${FOLDER_SEEN} FOR KEY SHARE OF g`,
    [scope.keyId, scope.userId, folderId]
  );
  if (!folder.rows.length) {
    throw new NotFoundError('Esa carpeta no existe', 'FOLDER_NOT_FOUND');
  }
  await c.query(
    'INSERT INTO note_group_items(group_id,note_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
    [folderId, noteId]
  );
}

/**
 * El id lo pone quien crea la nota. Si la respuesta se pierde y la petición se repite, no salen
 * dos: con el mismo texto es la misma nota.
 */
export const createVaultNote = (scope: KeyScope, id: string, note: ObsidianCreate) =>
  writing(scope, async c => {
    const added = await c.query(
      `INSERT INTO notes(id,title,content,user_id) VALUES($1,$2,$3,$4)
      ON CONFLICT (id) DO NOTHING RETURNING id`,
      [id, note.title, note.content, scope.userId]
    );
    if (!added.rows.length) {
      const same = await c.query(
        `SELECT 1 FROM notes n WHERE n.id=$3 AND ${NOTE_SEEN}
        AND n.title=$4 AND n.content IS NOT DISTINCT FROM $5`,
        [scope.keyId, scope.userId, id, note.title, note.content]
      );
      if (!same.rows.length) {
        throw new ConflictError('Ese id ya está usado', 'NOTE_ID_TAKEN');
      }
      return stillSeen(c, scope, id);
    }
    await startHistory(c, { kind: 'personal', id }, scope.userId, note);
    if (note.folderId !== null) {
      await putInFolder(c, scope, id, note.folderId);
      await settleDiary(c, scope.userId, id);
    }
    return stillSeen(c, scope, id);
  });

/** Texto y carpeta cambian juntos o no cambia nada. */
export const changeVaultNote = (scope: KeyScope, id: string, change: ObsidianChange) =>
  writing(scope, async c => {
    await c.query('SELECT 1 FROM notes WHERE id=$1 AND user_id=$2 FOR UPDATE', [id, scope.userId]);
    await assertRev(c, scope, id, change.rev);
    const { title, content, move } = change;
    if (title !== undefined || content !== undefined) {
      await saveNoteText(c, { kind: 'personal', id }, scope.userId, { title, content });
    }
    if (move && move.from !== move.to) {
      if (move.from !== null) {
        const left = await c.query(
          `DELETE FROM note_group_items i USING note_groups g
          WHERE g.id=i.group_id AND i.group_id=$3 AND i.note_id=$4 AND ${FOLDER_SEEN}`,
          [scope.keyId, scope.userId, move.from, id]
        );
        if (!left.rowCount) {
          throw changed();
        }
      }
      if (move.to !== null) {
        await putInFolder(c, scope, id, move.to);
      }
    }
    if (title !== undefined || move) {
      await settleDiary(c, scope.userId, id);
    }
    return stillSeen(c, scope, id);
  });

/** Solo a la papelera, y nunca una que otra persona esté viendo. */
export async function trashVaultNote(scope: KeyScope, id: string, rev: string): Promise<void> {
  await mutateOwnedNotes(scope.userId, [id], 'trash', false, async c => {
    await holdKey(c, scope);
    await assertRev(c, scope, id, rev);
  });
}

/** La carpeta con ese nombre: la que ya había o una nueva. */
export const vaultFolder = (scope: KeyScope, name: string) =>
  writing(scope, async (c, allNotes) => {
    if (!allNotes) {
      throw new ForbiddenError('Esta llave no puede crear carpetas', 'OUT_OF_REACH');
    }
    const clean = name.trim();
    const id =
      (await folderNamed(c, scope.userId, clean)) ??
      ((await addFolder(c, scope.userId, clean, '#ffc600')).id as number);
    return { id };
  });
