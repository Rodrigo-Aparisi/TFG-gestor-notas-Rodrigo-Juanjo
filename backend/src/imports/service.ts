import { PoolClient } from 'pg';
import { attachmentRepository } from '../attachments/runtime';
import { pool } from '../database';
import { ConflictError, NotFoundError } from '../errors/AppError';
import { lockPrincipals } from '../services/groupLocks';
import { startHistory } from '../services/noteHistory';

import { addFolder, folderNamed } from '../utils/ownedFolders';
import { ImportedNote, OpenImport } from '../validation/schemas/import.schema';
import { stableId } from './ids';

/**
 * `new`: acaba de entrar. `mine`: ya la había puesto esta misma importación, que siguió tras un corte.
 * `exists`: la cuenta ya la tenía de antes.
 */
export type NoteState = 'new' | 'mine' | 'exists';
export interface ImportRow {
  id: string;
  source: OpenImport['source'];
  folder_id: number | null;
  undone_at: Date | null;
}
/** Los ids posibles de una nota. Solo se pasa al siguiente si otra cuenta ocupa el anterior. */
const TRIES = [0, 1, 2];
const FOLDER_COLOR = '#ffc600';

/** Todo lo que hace una importación va detrás del turno de la cuenta: nada se cruza. */
const inOrder = <T>(userId: string, work: (c: PoolClient) => Promise<T>) =>
  attachmentRepository().tx(async c => {
    await lockPrincipals(c, [userId]);
    return work(c);
  });

/** La ajena y la que no existe se contestan igual. */
export async function ownImport(c: PoolClient, userId: string, id: string): Promise<ImportRow> {
  const found = await c.query<ImportRow>(
    'SELECT id,source,folder_id,undone_at FROM imports WHERE id=$1 AND user_id=$2 FOR UPDATE',
    [id, userId]
  );
  if (!found.rows[0]) {
    throw new NotFoundError('Importación no encontrada');
  }
  return found.rows[0];
}
export function assertOpen(row: ImportRow): void {
  if (row.undone_at) {
    throw new ConflictError('Esta importación ya se deshizo', 'IMPORT_UNDONE');
  }
}

async function newFolder(c: PoolClient, userId: string, wanted: string): Promise<number> {
  const base = wanted.trim();
  let name = base;
  for (let n = 2; (await folderNamed(c, userId, name)) !== undefined; n++) {
    name = `${base} (${n})`;
  }
  return (await addFolder(c, userId, name, FOLDER_COLOR)).id;
}

/** Abre una importación. La del mismo archivo, si no se deshizo, se sigue donde estaba. */
export const openImport = (userId: string, { source, folder, fingerprint }: OpenImport) =>
  inOrder(userId, async c => {
    const open = (
      await c.query<ImportRow>(
        `SELECT id,folder_id FROM imports
         WHERE user_id=$1 AND source=$2 AND fingerprint=$3 AND undone_at IS NULL FOR UPDATE`,
        [userId, source, fingerprint]
      )
    ).rows[0];
    if (open?.folder_id) {
      return { id: open.id, folderId: open.folder_id };
    }
    const folderId = await newFolder(c, userId, folder);
    if (open) {
      await c.query('UPDATE imports SET folder_id=$2 WHERE id=$1', [open.id, folderId]);
      return { id: open.id, folderId };
    }
    const made = await c.query<{ id: string }>(
      'INSERT INTO imports(user_id,source,fingerprint,folder_id) VALUES($1,$2,$3,$4) RETURNING id',
      [userId, source, fingerprint, folderId]
    );
    return { id: made.rows[0].id, folderId };
  });

async function insertNote(c: PoolClient, userId: string, id: string, note: ImportedNote) {
  // Sin fechas del futuro y sin cambios anteriores a la creación: descolocarían la lista.
  const added = await c.query(
    `INSERT INTO notes(id,title,content,user_id,is_pinned,created_at,updated_at)
     SELECT $1,$2,$3,$4,$5,d.made,GREATEST(d.made,LEAST($7::timestamptz,now()))
     FROM (SELECT LEAST($6::timestamptz,now()) AS made) d
     ON CONFLICT (id) DO NOTHING RETURNING id,title,content`,
    [id, note.title, note.content, userId, note.pinned, note.created, note.updated]
  );
  return added.rows[0];
}

/** Guarda un lote entero o nada. No avisa a nadie: ni notificaciones ni correos. */
export const importNotes = (userId: string, importId: string, notes: ImportedNote[]) =>
  inOrder(userId, async c => {
    const row = await ownImport(c, userId, importId);
    assertOpen(row);
    const wanted = notes.map(note => ({
      note,
      ids: TRIES.map(n => stableId(userId, row.source, note.key, n)),
    }));
    const had = new Map(
      (
        await c.query<{ id: string; mine: boolean }>(
          `SELECT n.id,EXISTS(
             SELECT 1 FROM import_notes i WHERE i.note_id=n.id AND i.import_id=$3
           ) AS mine FROM notes n WHERE n.user_id=$1 AND n.id=ANY($2::uuid[])`,
          [userId, wanted.flatMap(w => w.ids), importId]
        )
      ).rows.map(n => [n.id, n.mine])
    );
    const out: { key: string; id: string; state: NoteState }[] = [];
    for (const { note, ids } of wanted) {
      const old = ids.find(id => had.has(id));
      if (old) {
        out.push({ key: note.key, id: old, state: had.get(old) ? 'mine' : 'exists' });
        continue;
      }
      let added;
      for (const id of ids) {
        added = await insertNote(c, userId, id, note);
        if (added) {
          break;
        }
      }
      if (!added) {
        throw new ConflictError('No se pudo guardar una nota', 'IMPORT_NOTE_FAILED');
      }
      await startHistory(c, { kind: 'personal', id: added.id }, userId, added);
      if (row.folder_id) {
        await c.query('INSERT INTO note_group_items(group_id,note_id) VALUES($1,$2)', [
          row.folder_id,
          added.id,
        ]);
      }
      await c.query(
        `INSERT INTO import_notes(import_id,note_id,version,updated_at,is_pinned)
         SELECT $1,id,version,updated_at,is_pinned FROM notes WHERE id=$2`,
        [importId, added.id]
      );
      out.push({ key: note.key, id: added.id, state: 'new' });
    }
    return out;
  });

/** Como entró: ni el texto, ni fijada, ni compartida nunca, ni con aviso, ni movida, ni otras imágenes. */
const UNTOUCHED = `n.version=i.version AND n.updated_at=i.updated_at
  AND n.is_pinned IS NOT DISTINCT FROM i.is_pinned AND n.inbox IS NOT TRUE AND n.diary_day IS NULL
  AND NOT i.was_shared AND NOT EXISTS (SELECT 1 FROM shared_notes s WHERE s.note_id=n.id)
  AND NOT EXISTS (SELECT 1 FROM reminders r WHERE r.note_id=n.id)
  AND NOT EXISTS (
    SELECT 1 FROM note_group_items g WHERE g.note_id=n.id AND g.group_id IS DISTINCT FROM $2
  )
  AND ($2::integer IS NULL OR EXISTS (
    SELECT 1 FROM note_group_items g WHERE g.note_id=n.id AND g.group_id=$2
  ))
  AND i.images <@ ARRAY(SELECT a.attachment_id FROM note_attachments a WHERE a.note_id=n.id)
  AND i.images @> ARRAY(SELECT a.attachment_id FROM note_attachments a WHERE a.note_id=n.id)`;

/** A la papelera lo que nadie tocó desde que entró. Lo demás se queda, y se dice cuánto. */
export const undoImport = (userId: string, importId: string) =>
  inOrder(userId, async c => {
    const row = await ownImport(c, userId, importId);
    const live = (
      await c.query<{ id: string }>(
        `SELECT n.id FROM notes n JOIN import_notes i ON i.note_id=n.id
         WHERE i.import_id=$1 AND n.is_deleted IS NOT TRUE ORDER BY n.id FOR UPDATE OF n`,
        [importId]
      )
    ).rows.map(n => n.id);
    // Ya deshecha: lo que se haya sacado luego de la papelera es decisión de la persona.
    if (row.undone_at) {
      return { trashed: 0, kept: live.length };
    }
    // Consulta aparte, con las notas ya bloqueadas: ve lo último que se guardó en ellas.
    const gone = await c.query(
      `UPDATE notes SET is_deleted=true,deleted_at=NOW() WHERE id IN (
         SELECT n.id FROM notes n JOIN import_notes i ON i.note_id=n.id
         WHERE i.import_id=$1 AND n.id=ANY($3::uuid[]) AND ${UNTOUCHED})`,
      [importId, row.folder_id, live]
    );
    await c.query('UPDATE imports SET undone_at=now() WHERE id=$1', [importId]);
    const trashed = gone.rowCount ?? 0;
    return { trashed, kept: live.length - trashed };
  });

/** Las últimas que aún se pueden deshacer. */
export async function listImports(userId: string) {
  const found = await pool.query(
    `SELECT m.id,m.source,m.created_at AS "createdAt",g.name AS folder,count(n.id)::int AS notes
     FROM imports m
     LEFT JOIN note_groups g ON g.id=m.folder_id
     JOIN import_notes i ON i.import_id=m.id
     JOIN notes n ON n.id=i.note_id AND n.is_deleted IS NOT TRUE
     WHERE m.user_id=$1 AND m.undone_at IS NULL
     GROUP BY m.id,g.name ORDER BY m.created_at DESC,m.id LIMIT 10`,
    [userId]
  );
  return found.rows;
}
