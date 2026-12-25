import { PoolClient } from 'pg';

/**
 * Lo que una persona propuso se va en la misma transacción que le quita la nota, la tira o le deja
 * editarla. Quien llama tiene ya la nota bloqueada, igual que quien acepta: gana uno de los dos.
 */
export async function dropWaiting(
  c: PoolClient,
  noteIds: string[],
  authorId: string | null = null
): Promise<void> {
  await c.query(
    `DELETE FROM proposals WHERE note_id=ANY($1::uuid[]) AND state='waiting'
      AND author_id IS NOT NULL AND ($2::uuid IS NULL OR author_id=$2)`,
    [noteIds, authorId]
  );
}

/**
 * Lo mismo al salir de un grupo. Poder editar ya sus notas no quita las que esperan: en un grupo se
 * sigue pudiendo proponer. Quien llama tiene el grupo bloqueado, igual que quien propone y decide.
 */
export async function dropWaitingInGroup(
  c: PoolClient,
  groupId: string,
  authorId: string
): Promise<void> {
  await c.query(
    `DELETE FROM proposals WHERE state='waiting' AND author_id=$2
      AND group_note_id IN (SELECT id FROM group_notes WHERE group_id=$1)`,
    [groupId, authorId]
  );
}
