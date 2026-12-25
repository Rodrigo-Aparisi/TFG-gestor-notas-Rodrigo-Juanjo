import { PoolClient } from 'pg';
import { attachmentRepository } from '../attachments/runtime';
import { dropEmptyScopes, lockStorage } from '../attachments/repository';
import { purgeTargets } from '../attachments/purge';
import { ConflictError, NotFoundError } from '../errors/AppError';
import { lockAccountGroups } from './groupLocks';
import { reauthenticate } from './groupOperations';
import { sessionClock } from './sessionCredentials';
export type OwnedGroup = { id: string; name: string; actions: ['transferir', 'eliminar'] };
export class OwnedGroupsError extends ConflictError {
  constructor(public groups: OwnedGroup[]) {
    super('Transfiere o elimina tus grupos antes de dar de baja la cuenta', 'OWNED_GROUPS_PENDING');
    Object.setPrototypeOf(this, OwnedGroupsError.prototype);
  }
}
async function inspectLocked(
  c: PoolClient,
  userId: string,
  password: unknown
): Promise<OwnedGroup[]> {
  const p = await lockAccountGroups(c, userId);
  const u = p.users[0];
  if (!u) {
    throw new NotFoundError('Usuario no encontrado');
  }
  await reauthenticate(userId, u.password, password);
  return (
    await c.query<{ id: string; name: string }>(
      'SELECT id,name FROM user_groups WHERE owner_id=$1 ORDER BY id',
      [userId]
    )
  ).rows.map<OwnedGroup>(g => ({ ...g, actions: ['transferir', 'eliminar'] }));
}
export async function previewAccountDeletion(userId: string, password: unknown) {
  return attachmentRepository().tx(c => inspectLocked(c, userId, password));
}
export async function deleteAccountSafely(userId: string, password: unknown): Promise<null> {
  return attachmentRepository().tx(async c => {
    const groups = await inspectLocked(c, userId, password);
    if (groups.length) {
      throw new OwnedGroupsError(groups);
    }
    await c.query('DELETE FROM group_invitations WHERE inviter_id=$1 OR recipient_id=$1', [userId]);
    const scopes = (
      await c.query('SELECT id FROM attachment_scopes WHERE user_id=$1', [userId])
    ).rows.map(r => r.id);
    const affected = (
      await c.query(
        `SELECT id FROM attachment_scopes WHERE user_id=$1
      OR id IN(SELECT scope_id FROM attachments WHERE uploader_id=$1) ORDER BY id`,
        [userId]
      )
    ).rows.map(r => r.id);
    await lockStorage(c, affected);
    const personal = (
      await c.query('SELECT id FROM notes WHERE user_id=$1 ORDER BY id', [userId])
    ).rows.map(r => r.id);
    await purgeTargets(c, sessionClock.now(), { personal, profile: [userId] }, scopes, userId);
    await c.query('DELETE FROM shared_notes WHERE owner_id=$1 OR shared_with_id=$1', [userId]);
    await c.query('DELETE FROM group_members WHERE user_id=$1', [userId]);
    await c.query('DELETE FROM notes WHERE user_id=$1', [userId]);
    await c.query('DELETE FROM group_tasks WHERE user_id=$1', [userId]);
    await c.query('DELETE FROM group_tasks_gone WHERE user_id=$1', [userId]);
    await c.query('DELETE FROM users WHERE id=$1', [userId]);
    await dropEmptyScopes(c, scopes);
    return null;
  });
}
