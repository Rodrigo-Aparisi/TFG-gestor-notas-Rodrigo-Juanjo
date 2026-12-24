import { PoolClient } from 'pg';
import { z } from 'zod';
import { addFolder, folderNamed } from './ownedFolders';

export const diaryDaySchema = z.iso.date('Día inválido');

/**
 * La carpeta Diario de esa persona. La crea la primera nota del día; si ya tenía una con ese nombre,
 * pasa a ser esa: no puede haber dos con el mismo. Quien llama ya tiene bloqueada la cuenta.
 */
export async function diaryFolder(c: PoolClient, userId: string): Promise<number> {
  const found = await c.query<{ id: number }>(
    "SELECT id FROM note_groups WHERE user_id=$1 AND kind='diary'",
    [userId]
  );
  if (found.rows[0]) {
    return found.rows[0].id;
  }
  const id =
    (await folderNamed(c, userId, 'Diario')) ??
    ((await addFolder(c, userId, 'Diario', '#ffc600')).id as number);
  await c.query("UPDATE note_groups SET kind='diary' WHERE id=$1", [id]);
  return id;
}

export async function putInDiary(c: PoolClient, userId: string, noteId: string): Promise<void> {
  await c.query(
    'INSERT INTO note_group_items(group_id,note_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
    [await diaryFolder(c, userId), noteId]
  );
}

/** Condición SQL: ninguna otra nota viva de esa cuenta ocupa ya ese día. */
export const dayFree = (day: string, userId: string, noteId: string) =>
  `NOT EXISTS(SELECT 1 FROM notes o WHERE o.user_id=${userId} AND o.diary_day=${day}
    AND o.is_deleted IS NOT TRUE AND o.id<>${noteId})`;

/**
 * Tras un cambio hecho en Obsidian: es la nota de un día si está en Diario y se llama como la fecha.
 * Con el día ya ocupado se queda como una nota más de la carpeta.
 */
export async function settleDiary(c: PoolClient, userId: string, noteId: string): Promise<void> {
  const { rows } = await c.query<{ title: string }>(
    `SELECT n.title FROM notes n JOIN note_group_items i ON i.note_id=n.id
     JOIN note_groups g ON g.id=i.group_id AND g.kind='diary' WHERE n.id=$1 AND n.user_id=$2`,
    [noteId, userId]
  );
  const day = diaryDaySchema.safeParse(rows[0]?.title).data ?? null;
  await c.query(
    `UPDATE notes SET diary_day=CASE WHEN ${dayFree('$3::date', '$2', '$1')} THEN $3::date END
     WHERE id=$1 AND user_id=$2 AND diary_day IS DISTINCT FROM $3::date`,
    [noteId, userId, day]
  );
}
