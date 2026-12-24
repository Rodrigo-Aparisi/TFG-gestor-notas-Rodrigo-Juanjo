import { codedError } from '../../middleware/errorHandler';
import { purgeTargets } from '../../attachments/purge';
import { writeGroupNote } from '../../services/groupOperations';
import { noteConflict, startHistory } from '../../services/noteHistory';
import { enqueueShared } from '../../push/shared';
import { wakePushWorker } from '../../push/worker';
import { attachmentRepository } from '../../attachments/runtime';
import { AttachmentError } from '../../attachments/repository';
import { BodyRequest } from '../../middleware/validate';
import * as schema_operations from '../../validation/schemas/operations.schema';
import { Request, Response, NextFunction } from 'express';
import { pool } from '../../database';
import { NotFoundError, ForbiddenError } from '../../errors/AppError';

/**
 * Controller for Group Notes operations
 * Handles CRUD operations for notes within user groups
 */
export class GroupNoteController {
  // Get group notes
  async getGroupNotes(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const groupId = req.params.id;
      const userId = req.user!.id;

      // Verify user is a member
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

      // Get group notes
      const result = await pool.query(
        `
      SELECT
        gn.*,
        (COALESCE(gn.user_id=$2,false) OR viewer.role IN ('owner','admin')) AS can_edit,
        coalesce(u.username, 'Cuenta eliminada') as created_by_username
      FROM group_notes gn
      JOIN group_members viewer ON viewer.group_id=gn.group_id AND viewer.user_id=$2
      LEFT JOIN users u ON gn.user_id = u.id
      WHERE gn.group_id = $1
      ORDER BY gn.is_pinned DESC, gn.updated_at DESC
    `,
        [groupId, userId]
      );

      const notes = result.rows || [];
      res.json({ notes });
    } catch (error) {
      next(error);
    }
  }

  // Create a group note
  async createGroupNote(
    req: BodyRequest<typeof schema_operations.groupNoteCreateBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const groupId = req.params.id;
      const userId = req.user!.id;
      const { title, content, attachmentIds = [] } = req.body;
      const repo = attachmentRepository();
      const note = await repo.tx(async c => {
        await repo.target(c, userId, { kind: 'group', groupId });
        const n = (
          await c.query(
            'INSERT INTO group_notes(title,content,user_id,group_id) VALUES($1,$2,$3,$4) RETURNING *',
            [title, content, userId, groupId]
          )
        ).rows[0];
        await startHistory(c, { kind: 'group', id: n.id }, userId, n);
        await enqueueShared(c, 'shared_new', { kind: 'group', id: n.id }, userId);
        for (const id of attachmentIds) {
          await repo.addLocked(c, userId, { kind: 'group', groupId, id: n.id }, id);
        }
        return n;
      });
      wakePushWorker();

      // Get creator username
      const userResult = await pool.query(
        `
        SELECT username FROM users WHERE id = $1
      `,
        [userId]
      );

      const username = userResult.rows[0].username;

      res.status(201).json({
        message: 'Nota creada correctamente',
        note: {
          ...note,
          can_edit: true,
          created_by_username: username,
        },
      });
    } catch (error) {
      if (error instanceof AttachmentError) {
        res.status(error.status).json(codedError(error.code));
        return;
      }
      next(error);
    }
  }

  // Get a specific group note
  async getGroupNote(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const groupId = req.params.id;
      const noteId = req.params.noteId;
      const userId = req.user!.id;

      // Verify user is a member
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

      // Get the note
      const result = await pool.query(
        `
        SELECT
          gn.*,
          (COALESCE(gn.user_id=$3,false) OR viewer.role IN ('owner','admin')) AS can_edit,
          coalesce(u.username, 'Cuenta eliminada') as created_by_username
        FROM group_notes gn
        JOIN group_members viewer ON viewer.group_id=gn.group_id AND viewer.user_id=$3
        LEFT JOIN users u ON gn.user_id = u.id
        WHERE gn.id = $1 AND gn.group_id = $2
      `,
        [noteId, groupId, userId]
      );

      if (result.rows.length === 0) {
        return next(new NotFoundError('Nota no encontrada'));
      }

      res.json({ note: result.rows[0] });
    } catch (error) {
      next(error);
    }
  }

  // Update a group note
  async updateGroupNote(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { note, conflict } = await writeGroupNote(
        req.user?.id ?? '',
        req.params.id,
        req.params.noteId,
        req.body
      );
      if (conflict) {
        res.status(409).json(noteConflict(note));
        return;
      }
      res.json({ message: 'Nota actualizada correctamente', note });
    } catch (e) {
      if (e instanceof AttachmentError) {
        res.status(e.status).json(codedError(e.code));
        return;
      }
      next(e);
    }
  }

  // Delete a group note
  async deleteGroupNote(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const repo = attachmentRepository(),
        t = { kind: 'group' as const, groupId: req.params.id, id: req.params.noteId };
      await repo.tx(async c => {
        await repo.target(c, req.user!.id, t);
        await purgeTargets(c, repo.now(), { group: [t.id] });
        await c.query('DELETE FROM group_notes WHERE id=$1', [t.id]);
      });
      res.json({ message: 'Nota eliminada correctamente' });
    } catch (e) {
      if (e instanceof AttachmentError) {
        res.status(e.status).json(codedError(e.code));
        return;
      }
      next(e);
    }
  }

  // Toggle pin on group note
  async togglePinGroupNote(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { note } = await writeGroupNote(
        req.user?.id ?? '',
        req.params.id,
        req.params.noteId,
        {},
        true
      );
      res.json({ message: 'Estado de fijado actualizado', note });
    } catch (e) {
      if (e instanceof AttachmentError) {
        res.status(e.status).json(codedError(e.code));
        return;
      }
      next(e);
    }
  }

  // Upload group note image

  // Delete group note image
}
