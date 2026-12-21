import { PoolClient } from 'pg';
import { pool } from '../database';
import { attachmentRepository } from '../attachments/runtime';
import { groupTransaction, membership } from './groupOperations';
import { lockPrincipals } from './groupLocks';
import { sessionClock } from './sessionCredentials';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors/AppError';
export type InvitationState = 'pendiente' | 'aceptada' | 'rechazada' | 'revocada' | 'vencida';
type Invitation = {
  id: string;
  group_id: string;
  inviter_id: string;
  recipient_id: string;
  created_at: Date;
  expires_at: Date;
  answered_at: Date | null;
  state: InvitationState;
};
const manager = (role: string) => {
  if (!['owner', 'admin'].includes(role)) {
    throw new ForbiddenError('Solo los gestores pueden invitar o revocar');
  }
};
const effective = (i: Invitation, now: Date): InvitationState =>
  i.state === 'pendiente' && i.expires_at <= now ? 'vencida' : i.state;
async function finish(c: PoolClient, id: string, state: InvitationState, now: Date) {
  return (
    await c.query<Invitation>(
      'UPDATE group_invitations SET state=$2,answered_at=$3 WHERE id=$1 RETURNING *',
      [id, state, now]
    )
  ).rows[0];
}
export async function createInvitation(actor: string, group: string, recipient: string) {
  if (!recipient || actor === recipient) {
    throw new BadRequestError('Selecciona otro usuario');
  }
  return groupTransaction(actor, group, [recipient], async (c, role) => {
    manager(role);
    if (!(await c.query('SELECT 1 FROM users WHERE id=$1', [recipient])).rowCount) {
      throw new NotFoundError('Usuario no encontrado');
    }
    if (
      (
        await c.query('SELECT 1 FROM group_members WHERE group_id=$1 AND user_id=$2', [
          group,
          recipient,
        ])
      ).rowCount
    ) {
      throw new BadRequestError('El usuario ya es miembro');
    }
    const now = sessionClock.now();
    await c.query(
      "UPDATE group_invitations SET state='vencida',answered_at=$3 WHERE group_id=$1 AND recipient_id=$2 AND state='pendiente' AND expires_at<=$3",
      [group, recipient, now]
    );
    if (
      (
        await c.query(
          "SELECT 1 FROM group_invitations WHERE group_id=$1 AND recipient_id=$2 AND state='pendiente'",
          [group, recipient]
        )
      ).rowCount
    ) {
      throw new ConflictError('Ya hay una invitación pendiente', 'INVITATION_PENDING');
    }
    return (
      await c.query<Invitation>(
        "INSERT INTO group_invitations(group_id,inviter_id,recipient_id,created_at,expires_at) VALUES($1,$2,$3,$4,$4::timestamptz+interval '168 hours') RETURNING *",
        [group, actor, recipient, now]
      )
    ).rows[0];
  });
}
export async function answerInvitation(
  actor: string,
  id: string,
  action: 'accept' | 'reject' | 'revoke',
  group?: string
) {
  const result = await attachmentRepository().tx(async c => {
    const seed = (await c.query<Invitation>('SELECT * FROM group_invitations WHERE id=$1', [id]))
      .rows[0];
    if (!seed || (action === 'revoke' ? seed.group_id !== group : seed.recipient_id !== actor)) {
      throw new NotFoundError('Invitación no disponible');
    }
    const p = await lockPrincipals(c, [actor, seed.inviter_id, seed.recipient_id], [seed.group_id]);
    const i = (
      await c.query<Invitation>('SELECT * FROM group_invitations WHERE id=$1 FOR UPDATE', [id])
    ).rows[0];
    if (
      !i ||
      !p.groups.length ||
      !p.users.some(u => u.id === actor) ||
      i.group_id !== seed.group_id ||
      i.inviter_id !== seed.inviter_id ||
      i.recipient_id !== seed.recipient_id
    ) {
      throw new NotFoundError('Invitación no disponible');
    }
    if (action === 'revoke') {
      manager(await membership(c, i.group_id, actor));
    } else if (i.recipient_id !== actor) {
      throw new NotFoundError('Invitación no disponible');
    }
    const now = sessionClock.now(),
      state = effective(i, now);
    if (state === 'vencida') {
      if (i.state === 'pendiente') {
        await finish(c, id, 'vencida', now);
      }
      return { error: new ConflictError('La invitación ha vencido', 'INVITATION_EXPIRED') };
    }
    if (state !== 'pendiente') {
      return {
        error: new ConflictError(
          state === 'revocada' ? 'La invitación fue revocada' : 'La invitación ya fue respondida',
          state === 'revocada' ? 'INVITATION_REVOKED' : 'INVITATION_ANSWERED'
        ),
      };
    }
    if (action === 'accept') {
      const authority = (
        await c.query('SELECT role FROM group_members WHERE group_id=$1 AND user_id=$2', [
          i.group_id,
          i.inviter_id,
        ])
      ).rows[0]?.role;
      if (!['owner', 'admin'].includes(authority)) {
        await finish(c, id, 'revocada', now);
        return {
          error: new ConflictError(
            'El invitador ya no tiene autorización',
            'INVITATION_UNAUTHORIZED'
          ),
        };
      }
      if (
        (
          await c.query('SELECT 1 FROM group_members WHERE group_id=$1 AND user_id=$2', [
            i.group_id,
            actor,
          ])
        ).rowCount
      ) {
        await finish(c, id, 'revocada', now);
        return { error: new ConflictError('La invitación fue revocada', 'INVITATION_REVOKED') };
      }
      await c.query("INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,'member')", [
        i.group_id,
        actor,
      ]);
    }
    return {
      invitation: await finish(
        c,
        id,
        action === 'accept' ? 'aceptada' : action === 'reject' ? 'rechazada' : 'revocada',
        now
      ),
    };
  });
  if (result.error) {
    throw result.error;
  }
  return result.invitation;
}
export async function listIncoming(actor: string) {
  return (
    await pool.query(
      `SELECT i.id,i.group_id,g.name AS group_name,i.created_at,i.expires_at,
 CASE WHEN i.state='pendiente' AND i.expires_at<=$2 THEN 'vencida' ELSE i.state END AS state
 FROM group_invitations i JOIN user_groups g ON g.id=i.group_id
 WHERE i.recipient_id=$1 AND ((i.state='pendiente' AND i.expires_at>$2) OR i.created_at>=$2::timestamptz-interval '30 days')
 ORDER BY (i.state='pendiente' AND i.expires_at>$2) DESC,i.created_at DESC,i.id LIMIT 100`,
      [actor, sessionClock.now()]
    )
  ).rows;
}
export async function listManaged(actor: string, group: string) {
  return groupTransaction(actor, group, [], async (c, role) => {
    manager(role);
    return (
      await c.query(
        `SELECT i.id,i.group_id,u.username AS recipient_username,i.created_at,i.expires_at,i.state
      FROM group_invitations i JOIN users u ON u.id=i.recipient_id
      WHERE i.group_id=$1 AND i.state='pendiente' AND i.expires_at>$2 ORDER BY i.created_at,i.id`,
        [group, sessionClock.now()]
      )
    ).rows;
  });
}
