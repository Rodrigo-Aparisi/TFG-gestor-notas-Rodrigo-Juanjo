import { changeMember, transferGroup } from '../../services/groupOperations';
import { searchGroupUsersQuery } from '../../validation/schemas/operations.schema';
import { BodyRequest, queryInput } from '../../middleware/validate';
import * as schema_group from '../../validation/schemas/group.schema';
import { Request, Response, NextFunction } from 'express';
import { pool } from '../../database';
import { ForbiddenError, BadRequestError } from '../../errors/AppError';

/**
 * Controller for Group Member operations
 * Handles member management, invitations, and ownership transfers
 */
export class GroupMemberController {
  // Get group members
  async getGroupMembers(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const groupId = req.params.id;
      const userId = req.user!.id;

      // Verify user is a member of the group
      const memberCheckResult = await pool.query(
        `
        SELECT EXISTS(
          SELECT 1 FROM group_members
          WHERE group_id = $1 AND user_id = $2
        ) as is_member
      `,
        [groupId, userId]
      );

      const isMember = memberCheckResult.rows[0].is_member;

      if (!isMember) {
        return next(new ForbiddenError('No tienes acceso a este grupo'));
      }

      // Get group members
      const result = await pool.query(
        `
        SELECT
          gm.id,
          gm.user_id,
          u.username,
          u.profile_image,
          gm.role,
          gm.joined_at
        FROM group_members gm
        JOIN users u ON gm.user_id = u.id
        WHERE gm.group_id = $1
        ORDER BY
          CASE
            WHEN gm.role = 'owner' THEN 1
            WHEN gm.role = 'admin' THEN 2
            ELSE 3
          END,
          u.username
      `,
        [groupId]
      );

      res.json({ members: result.rows });
    } catch (error) {
      next(error);
    }
  }

  // Add a member to the group
  async addGroupMember(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const member = await changeMember(
        req.user?.id ?? '',
        req.params.id,
        req.body.recipientUserId,
        'add',
        req.body.role ?? 'member'
      );
      res.status(201).json({ message: 'Miembro añadido correctamente', member });
    } catch (e) {
      next(e);
    }
  }

  // Remove a member from the group
  async removeGroupMember(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await changeMember(req.user?.id ?? '', req.params.id, req.params.userId, 'remove');
      res.json({ message: 'Miembro eliminado correctamente' });
    } catch (e) {
      next(e);
    }
  }

  // Update member role
  async updateMemberRole(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const member = await changeMember(
        req.user?.id ?? '',
        req.params.id,
        req.params.userId,
        'role',
        req.body.role
      );
      res.json({ message: 'Rol actualizado correctamente', member });
    } catch (e) {
      next(e);
    }
  }

  // Invite user by email
  async inviteUserByEmail(
    req: BodyRequest<typeof schema_group.inviteByEmailSchema>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    const memberReq = req as BodyRequest<typeof schema_group.addGroupMemberSchema>;
    memberReq.body = { ...req.body, role: 'member' };
    await this.addGroupMember(memberReq, res, next);
  }

  // Search users to add to group
  async searchUsers(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!searchGroupUsersQuery.safeParse(req.query).success) {
        throw new BadRequestError('Nombre de usuario inválido');
      }
      const { q: query } = queryInput(req, searchGroupUsersQuery);
      const groupId = req.params.id;
      const membership = await pool.query(
        'SELECT EXISTS(SELECT 1 FROM group_members WHERE group_id=$1 AND user_id=$2) AS is_member',
        [groupId, req.user!.id]
      );
      if (!membership.rows[0]?.is_member) {
        throw new ForbiddenError('No tienes acceso a este grupo');
      }
      const result = await pool.query(
        'SELECT u.id, u.username FROM users u WHERE u.username_key = lower(btrim($1)) ' +
          'AND NOT EXISTS (SELECT 1 FROM group_members m WHERE m.group_id=$2 AND m.user_id=u.id) LIMIT 1',
        [query, groupId]
      );
      res.json({
        users: result.rows.slice(0, 1).map(row => ({ id: row.id, username: row.username })),
      });
    } catch (error) {
      next(error);
    }
  }

  // Leave group
  async leaveGroup(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await changeMember(req.user?.id ?? '', req.params.id, req.user?.id ?? '', 'remove');
      res.json({ message: 'Has abandonado el grupo correctamente' });
    } catch (e) {
      next(e);
    }
  }

  // Transfer group ownership
  // B4.7: All validation queries are moved inside the transaction to avoid race conditions
  async transferOwnership(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await transferGroup(
        req.user?.id ?? '',
        req.params.id,
        req.body.newOwnerId,
        req.body.password
      );
      res.json({ message: 'Propiedad del grupo transferida correctamente' });
    } catch (e) {
      next(e);
    }
  }
}
