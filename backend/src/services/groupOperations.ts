import bcrypt from 'bcrypt';
import { PoolClient } from 'pg';
import { attachmentRepository } from '../attachments/runtime';
import { dropWaitingInGroup } from '../proposals/cleanup';
import { lockPrincipals } from './groupLocks';
import { checkPassword } from './passwordAttempts';
import { TextChange, saveNoteText } from './noteHistory';
import { BadRequestError, ForbiddenError, NotFoundError, ConflictError } from '../errors/AppError';
export async function reauthenticate(userId: string, hash: string, password: unknown) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new BadRequestError('La contraseña actual es obligatoria');
  }
  if (!(await checkPassword(userId, () => bcrypt.compare(password, hash)))) {
    throw new ForbiddenError('Contraseña incorrecta', 'REAUTH_FAILED');
  }
}
export async function membership(c: PoolClient, group: string, actor: string) {
  const m = (
    await c.query('SELECT role FROM group_members WHERE group_id=$1 AND user_id=$2', [group, actor])
  ).rows[0];
  if (!m) {
    throw new ForbiddenError('No tienes acceso a este grupo');
  }
  return m.role as 'owner' | 'admin' | 'member';
}
export async function groupTransaction<T>(
  actor: string,
  group: string,
  others: string[],
  work: (c: PoolClient, role: string, owner: string, hash: string) => Promise<T>
) {
  return attachmentRepository().tx(async c => {
    const p = await lockPrincipals(c, [actor, ...others], [group]);
    const user = p.users.find(u => u.id === actor);
    if (!user || !p.groups.length) {
      throw new ForbiddenError('No tienes acceso a este grupo');
    }
    const role = await membership(c, group, actor);
    return work(c, role, p.groups[0].owner_id, user.password);
  });
}
export async function transferGroup(
  actor: string,
  group: string,
  target: string,
  password: unknown
) {
  if (!target || target === actor) {
    throw new BadRequestError('Selecciona otro miembro activo');
  }
  return groupTransaction(actor, group, [target], async (c, role, owner, hash) => {
    if (role !== 'owner' || owner !== actor) {
      throw new ForbiddenError('Solo el propietario puede transferir la propiedad');
    }
    await reauthenticate(actor, hash, password);
    if (
      !(
        await c.query('SELECT 1 FROM group_members WHERE group_id=$1 AND user_id=$2', [
          group,
          target,
        ])
      ).rowCount
    ) {
      throw new BadRequestError('El nuevo propietario debe ser miembro activo');
    }
    await c.query("UPDATE group_members SET role='admin' WHERE group_id=$1 AND user_id=$2", [
      group,
      actor,
    ]);
    await c.query("UPDATE group_members SET role='owner' WHERE group_id=$1 AND user_id=$2", [
      group,
      target,
    ]);
    await c.query('UPDATE user_groups SET owner_id=$1 WHERE id=$2', [target, group]);
    await dropWaitingInGroup(c, group, target);
  });
}
/** Salida y cesión bajo los mismos bloqueos de usuarios y grupo. */
export async function leaveGroup(
  actor: string,
  group: string,
  successor?: { id: string; password: string }
) {
  return groupTransaction(
    actor,
    group,
    successor ? [successor.id] : [],
    async (c, role, owner, hash) => {
      if (role === 'owner' || owner === actor) {
        if (!successor) {
          throw new ConflictError(
            'Elige a quién ceder el grupo antes de salir',
            'GROUP_SUCCESSOR_REQUIRED'
          );
        }
        if (successor.id === actor) {
          throw new BadRequestError('Selecciona otro miembro activo');
        }
        await reauthenticate(actor, hash, successor.password);
        if (
          !(
            await c.query('SELECT 1 FROM group_members WHERE group_id=$1 AND user_id=$2', [
              group,
              successor.id,
            ])
          ).rowCount
        ) {
          throw new BadRequestError('El nuevo propietario debe ser miembro activo');
        }
        await c.query("UPDATE group_members SET role='admin' WHERE group_id=$1 AND user_id=$2", [
          group,
          actor,
        ]);
        await c.query("UPDATE group_members SET role='owner' WHERE group_id=$1 AND user_id=$2", [
          group,
          successor.id,
        ]);
        await c.query('UPDATE user_groups SET owner_id=$1 WHERE id=$2', [successor.id, group]);
        await dropWaitingInGroup(c, group, successor.id);
      } else if (successor) {
        throw new ForbiddenError('Solo el propietario puede ceder el grupo');
      }
      await c.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2', [group, actor]);
      await dropWaitingInGroup(c, group, actor);
    }
  );
}
export async function changeMember(
  actor: string,
  group: string,
  target: string,
  action: 'remove' | 'role',
  wanted: string = 'member'
) {
  if (!target || !['admin', 'member'].includes(wanted) || !['remove', 'role'].includes(action)) {
    throw new BadRequestError('Miembro o rol inválido');
  }
  return groupTransaction(actor, group, [target], async (c, role, owner) => {
    const existing = (
      await c.query('SELECT role FROM group_members WHERE group_id=$1 AND user_id=$2', [
        group,
        target,
      ])
    ).rows[0];
    if (!existing) {
      throw new NotFoundError('Miembro no encontrado');
    }
    if (target === owner || existing.role === 'owner') {
      throw new ForbiddenError('Transfiere la propiedad o elimina el grupo antes de salir');
    }
    if (action === 'role') {
      if (role !== 'owner' || actor !== owner) {
        throw new ForbiddenError('Solo el propietario puede cambiar roles');
      }
      await c.query('UPDATE group_members SET role=$3 WHERE group_id=$1 AND user_id=$2', [
        group,
        target,
        wanted,
      ]);
      if (wanted === 'admin') {
        await dropWaitingInGroup(c, group, target);
      }
    } else {
      if (
        target !== actor &&
        role !== 'owner' &&
        !(role === 'admin' && existing.role === 'member')
      ) {
        throw new ForbiddenError('No puedes eliminar a este miembro');
      }
      await c.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2', [group, target]);
      await dropWaitingInGroup(c, group, target);
      return null;
    }
    return (
      await c.query(
        `SELECT gm.id,gm.user_id,gm.role,gm.joined_at,u.username,u.profile_image
      FROM group_members gm JOIN users u ON u.id=gm.user_id WHERE gm.group_id=$1 AND gm.user_id=$2`,
        [group, target]
      )
    ).rows[0];
  });
}
export async function patchGroup(
  actor: string,
  group: string,
  fields: { name?: string; description?: string }
) {
  return groupTransaction(actor, group, [], async (c, role) => {
    if (!['owner', 'admin'].includes(role)) {
      throw new ForbiddenError('No puedes modificar este grupo');
    }
    return (
      await c.query(
        `UPDATE user_groups SET name=coalesce($2,name),description=coalesce($3,description)
      WHERE id=$1 RETURNING *`,
        [group, fields.name, fields.description]
      )
    ).rows[0];
  });
}
/** Una nota de grupo como la recibe quien puede editarla. */
export async function groupNoteRow(c: PoolClient, id: string) {
  const found = await c.query(
    `SELECT gn.*,true AS can_edit,coalesce(u.username,'Cuenta eliminada') AS created_by_username
      FROM group_notes gn LEFT JOIN users u ON u.id=gn.user_id WHERE gn.id=$1`,
    [id]
  );
  return found.rows[0];
}
export async function writeGroupNote(
  actor: string,
  group: string,
  id: string,
  fields: TextChange & { color?: string | null },
  pin = false
) {
  const repo = attachmentRepository();
  return repo.tx(async c => {
    await repo.target(c, actor, { kind: 'group', groupId: group, id });
    if ((await saveNoteText(c, { kind: 'group', id }, actor, fields)) === 'conflict') {
      return { conflict: true, note: await groupNoteRow(c, id) };
    }
    await c.query(
      `UPDATE group_notes SET color=CASE WHEN $2 THEN $3 ELSE color END,
      is_pinned=CASE WHEN $4 THEN NOT is_pinned ELSE is_pinned END WHERE id=$1`,
      [id, 'color' in fields, fields.color, pin]
    );
    return { conflict: false, note: await groupNoteRow(c, id) };
  });
}
