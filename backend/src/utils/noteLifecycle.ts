import { PoolClient } from 'pg';
import { purgeTargets } from '../attachments/purge';
import { dropWaiting } from '../proposals/cleanup';
import { lockPrincipals } from '../services/groupLocks';
import { lockStorage } from '../attachments/repository';
import { sessionClock } from '../services/sessionCredentials';
import { withTransaction } from './db';
import { dayFree } from './diary';
import { ConflictError, NotFoundError } from '../errors/AppError';
export const trashNotice =
  'Enviar a la papelera revoca los permisos. Al restaurar tendrás que compartir de nuevo.';
/** `check` se llama con todo ya bloqueado: si falla, no se toca nada. */
export async function mutateOwnedNotes(
  userId: string,
  ids: string[] | undefined,
  action: 'delete' | 'trash' | 'restore' | 'empty',
  confirmShared = false,
  check?: (client: PoolClient) => Promise<void>
) {
  return withTransaction(async client => {
    await lockPrincipals(client, [userId]);
    await lockStorage(
      client,
      (await client.query('SELECT id FROM attachment_scopes WHERE user_id=$1', [userId])).rows.map(
        s => s.id
      )
    );
    const selected = await client.query(
      `SELECT id,is_deleted FROM notes WHERE user_id=$1
      ${ids ? 'AND id=ANY($2::uuid[])' : 'AND is_deleted IS TRUE'} ORDER BY id FOR UPDATE`,
      ids ? [userId, ids] : [userId]
    );
    if (ids && selected.rows.length !== ids.length) {
      throw new NotFoundError('Nota no encontrada');
    }
    if (action === 'restore' && selected.rows.some(n => n.is_deleted !== true)) {
      throw new NotFoundError('Nota no encontrada en papelera');
    }
    await check?.(client);
    // 'trash' solo mueve: las que ya están en la papelera se dejan como están.
    const all = selected.rows
      .filter(n => action !== 'trash' || n.is_deleted !== true)
      .map(n => n.id);
    if (!all.length) {
      return { notes: [], permanent: false };
    }
    if (action === 'trash' && !confirmShared) {
      // Las notas ya están bloqueadas: nadie puede compartirlas entre esta consulta y el borrado.
      const shared = await client.query(
        'SELECT 1 FROM shared_notes WHERE note_id=ANY($1::uuid[]) LIMIT 1',
        [all]
      );
      if (shared.rows.length) {
        throw new ConflictError('Esta nota está compartida', 'NOTE_SHARED');
      }
    }
    await client.query('DELETE FROM shared_notes WHERE note_id=ANY($1::uuid[])', [all]);
    if (action === 'restore') {
      const restored = await client.query(
        // Su día puede tener ya otra nota, o vuelven dos del mismo: una se lo queda y las demás
        // siguen en Diario como notas normales.
        `UPDATE notes n SET is_deleted=false,deleted_at=NULL,is_marked=false,
           diary_day=CASE WHEN ${dayFree('n.diary_day', 'n.user_id', 'n.id')} AND NOT EXISTS(
             SELECT 1 FROM notes t WHERE t.id=ANY($1::uuid[]) AND t.user_id=n.user_id
               AND t.diary_day=n.diary_day AND (t.updated_at,t.id)>(n.updated_at,n.id)
           ) THEN n.diary_day END
         WHERE id=ANY($1::uuid[]) RETURNING *`,
        [all]
      );
      return { notes: restored.rows, permanent: false };
    }
    const permanent =
      action === 'trash' ? [] : selected.rows.filter(n => n.is_deleted === true).map(n => n.id);
    const active =
      action === 'trash' ? all : selected.rows.filter(n => n.is_deleted === false).map(n => n.id);
    if (permanent.length) {
      await purgeTargets(client, sessionClock.now(), { personal: permanent });

      await client.query('DELETE FROM notes WHERE id=ANY($1::uuid[])', [permanent]);
    }
    if (active.length) {
      await dropWaiting(client, active);
      await client.query(
        'UPDATE notes SET is_deleted=true,deleted_at=NOW() WHERE id=ANY($1::uuid[])',
        [active]
      );
    }
    return { notes: [], permanent: all.length === permanent.length };
  });
}
export async function expireTrash(): Promise<void> {
  await withTransaction(async client => {
    await lockStorage(client);
    const result = await client.query(
      'SELECT id FROM notes WHERE is_deleted IS TRUE AND deleted_at<$1 ORDER BY id FOR UPDATE',
      [new Date(+sessionClock.now() - 30 * 86400000)]
    );
    const ids = result.rows.map(n => n.id);
    if (!ids.length) {
      return;
    }
    await client.query('DELETE FROM shared_notes WHERE note_id=ANY($1::uuid[])', [ids]);
    await purgeTargets(client, sessionClock.now(), { personal: ids });
    await client.query('DELETE FROM notes WHERE id=ANY($1::uuid[]) AND is_deleted IS TRUE', [ids]);
  });
}
