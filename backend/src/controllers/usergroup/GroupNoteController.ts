import { isGroupNoteImageUrl } from '../../utils/urlHelpers';
import { attachmentRepository } from '../../attachments/runtime';
import { AttachmentError } from '../../attachments/repository';
import { BodyRequest } from '../../middleware/validate';
import * as schema_operations from '../../validation/schemas/operations.schema';
import { Request, Response, NextFunction } from 'express';
import { pool } from '../../database';
import { deleteImage } from '../../middleware/upload';
import { buildPartialUpdate } from '../../utils/queryHelpers';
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
        u.username as created_by_username
      FROM group_notes gn
      JOIN users u ON gn.user_id = u.id
      WHERE gn.group_id = $1
      ORDER BY gn.is_pinned DESC, gn.updated_at DESC
    `,
        [groupId]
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
        for (const id of attachmentIds)
          await repo.addLocked(c, userId, { kind: 'group', groupId, id: n.id }, id);
        return n;
      });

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
          created_by_username: username,
        },
      });
    } catch (error) {
      if (error instanceof AttachmentError) {
        res.status(error.status).json({ code: error.code });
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
          u.username as created_by_username
        FROM group_notes gn
        JOIN users u ON gn.user_id = u.id
        WHERE gn.id = $1 AND gn.group_id = $2
      `,
        [noteId, groupId]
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
  async updateGroupNote(
    req: BodyRequest<typeof schema_operations.groupNoteUpdateBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const groupId = req.params.id;
      const noteId = req.params.noteId;
      const userId = req.user!.id;
      const { title, content, color } = req.body;

      // Verify note exists and belongs to group
      const noteCheckResult = await pool.query(
        `SELECT user_id FROM group_notes WHERE id = $1 AND group_id = $2`,
        [noteId, groupId]
      );

      if (noteCheckResult.rows.length === 0) {
        return next(new NotFoundError('Nota no encontrada'));
      }

      // Verify user is creator or has admin/owner permissions
      if (noteCheckResult.rows[0].user_id !== userId) {
        const roleCheckResult = await pool.query(
          `SELECT role FROM group_members WHERE group_id = $1 AND user_id = $2`,
          [groupId, userId]
        );

        if (roleCheckResult.rows.length === 0) {
          return next(new ForbiddenError('No tienes acceso a este grupo'));
        }

        const role = roleCheckResult.rows[0].role;
        if (role !== 'owner' && role !== 'admin') {
          return next(new ForbiddenError('No tienes permisos para editar esta nota'));
        }
      }

      // Build update query
      const { setClause, values, nextIndex } = buildPartialUpdate({
        title,
        content,
        color,
      });
      const setPart = setClause ? `, ${setClause}` : '';
      const query =
        `UPDATE group_notes SET updated_at = CURRENT_TIMESTAMP${setPart}` +
        ` WHERE id = $${nextIndex} AND group_id = $${nextIndex + 1} RETURNING *`;
      values.push(noteId, groupId);

      // Execute query
      const updateResult = await pool.query(query, values);

      if (updateResult.rows.length === 0) {
        return next(new NotFoundError('No se pudo actualizar la nota'));
      }

      // Get complete updated note with username
      const getNoteResult = await pool.query(
        `
      SELECT
        gn.*,
        u.username as created_by_username
      FROM group_notes gn
      JOIN users u ON gn.user_id = u.id
      WHERE gn.id = $1
      `,
        [noteId]
      );

      res.json({
        message: 'Nota actualizada correctamente',
        note: getNoteResult.rows[0],
      });
    } catch (error) {
      next(error);
    }
  }

  // Delete a group note
  async deleteGroupNote(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const groupId = req.params.id;
      const noteId = req.params.noteId;
      const userId = req.user!.id;

      // Verify note exists and belongs to group
      const noteCheckResult = await pool.query(
        `
        SELECT user_id FROM group_notes
        WHERE id = $1 AND group_id = $2
      `,
        [noteId, groupId]
      );

      if (noteCheckResult.rows.length === 0) {
        return next(new NotFoundError('Nota no encontrada'));
      }

      // Verify user is creator or has admin/owner permissions
      if (noteCheckResult.rows[0].user_id !== userId) {
        const roleCheckResult = await pool.query(
          `
          SELECT role FROM group_members
          WHERE group_id = $1 AND user_id = $2
        `,
          [groupId, userId]
        );

        if (roleCheckResult.rows.length === 0) {
          return next(new ForbiddenError('No tienes acceso a este grupo'));
        }

        const role = roleCheckResult.rows[0].role;
        if (role !== 'owner' && role !== 'admin') {
          return next(new ForbiddenError('No tienes permisos para eliminar esta nota'));
        }
      }

      // Delete associated images if they exist
      const noteResult = await pool.query(
        `
        SELECT images FROM group_notes WHERE id = $1
      `,
        [noteId]
      );

      const images = noteResult.rows[0].images || [];

      await Promise.allSettled(
        images
          .filter((imagePath: string) => imagePath && isGroupNoteImageUrl(imagePath))
          .map(async (imagePath: string) => {
            await deleteImage(imagePath);
          })
      );

      // Delete the note
      await pool.query(
        `
        DELETE FROM group_notes
        WHERE id = $1
      `,
        [noteId]
      );

      res.json({ message: 'Nota eliminada correctamente' });
    } catch (error) {
      next(error);
    }
  }

  // Toggle pin on group note
  async togglePinGroupNote(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const groupId = req.params.id;
      const noteId = req.params.noteId;
      const userId = req.user!.id;

      // Verify note exists and belongs to group
      const noteCheckResult = await pool.query(
        `
      SELECT user_id FROM group_notes
      WHERE id = $1 AND group_id = $2
    `,
        [noteId, groupId]
      );

      if (noteCheckResult.rows.length === 0) {
        return next(new NotFoundError('Nota no encontrada'));
      }

      // Verify user is creator or has admin/owner permissions
      if (noteCheckResult.rows[0].user_id !== userId) {
        const roleCheckResult = await pool.query(
          `
        SELECT role FROM group_members
        WHERE group_id = $1 AND user_id = $2
      `,
          [groupId, userId]
        );

        if (roleCheckResult.rows.length === 0) {
          return next(new ForbiddenError('No tienes acceso a este grupo'));
        }

        const role = roleCheckResult.rows[0].role;
        if (role !== 'owner' && role !== 'admin') {
          return next(new ForbiddenError('No tienes permisos para modificar esta nota'));
        }
      }

      // Toggle is_pinned state
      const updateResult = await pool.query(
        `
      UPDATE group_notes
      SET is_pinned = NOT is_pinned
      WHERE id = $1
      RETURNING *
    `,
        [noteId]
      );

      // Get complete updated note
      const getNoteResult = await pool.query(
        `
      SELECT
        gn.*,
        u.username as created_by_username
      FROM group_notes gn
      JOIN users u ON gn.user_id = u.id
      WHERE gn.id = $1
    `,
        [noteId]
      );

      res.json({
        message: updateResult.rows[0].is_pinned
          ? 'Nota marcada como importante'
          : 'Nota desmarcada',
        note: getNoteResult.rows[0],
      });
    } catch (error) {
      next(error);
    }
  }

  // Upload group note image

  // Delete group note image
}
