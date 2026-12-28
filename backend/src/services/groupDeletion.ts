import { groupTransaction, reauthenticate } from './groupOperations';
import { ForbiddenError, BadRequestError } from '../errors/AppError';
import { dropEmptyScopes, lockStorage } from '../attachments/repository';
import { purgeTargets } from '../attachments/purge';
import { sessionClock } from './sessionCredentials';
export async function deleteGroupSafely(
  actor: string,
  group: string,
  password: unknown,
  confirmed: unknown
) {
  return groupTransaction(actor, group, [], async (c, role, owner, hash) => {
    if (role !== 'owner' || owner !== actor) {
      throw new ForbiddenError('Solo el propietario puede eliminar el grupo');
    }
    await reauthenticate(actor, hash, password);
    if (confirmed !== true) {
      throw new BadRequestError('Confirma que se elimina el contenido de todos los miembros');
    }
    await c.query('DELETE FROM group_invitations WHERE group_id=$1', [group]);
    const scopes = (
      await c.query('SELECT id FROM attachment_scopes WHERE group_id=$1', [group])
    ).rows.map(r => r.id);
    await lockStorage(c, scopes);
    const ids = (
      await c.query('SELECT id FROM group_notes WHERE group_id=$1 ORDER BY id', [group])
    ).rows.map(r => r.id);
    await purgeTargets(c, sessionClock.now(), { group: ids }, scopes);
    await c.query('DELETE FROM group_notes WHERE group_id=$1', [group]);
    await c.query('DELETE FROM user_groups WHERE id=$1', [group]);
    await dropEmptyScopes(c, scopes);
  });
}
