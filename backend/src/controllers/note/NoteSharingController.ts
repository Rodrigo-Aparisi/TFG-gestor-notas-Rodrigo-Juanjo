import { searchUsersQuery } from '../../validation/schemas/operations.schema';
import { BodyRequest, queryInput } from '../../middleware/validate';
import * as schema_operations from '../../validation/schemas/operations.schema';
import { Request, Response, NextFunction } from 'express';
import { pool } from '../../database';
import { NotFoundError, BadRequestError, ForbiddenError } from '../../errors/AppError';
import { buildPartialUpdate } from '../../utils/queryHelpers';
import { sharedNoteColumns, projectSharedNote } from '../../utils/sharedNoteProjection';

/**
 * Controller for Note Sharing operations
 * Handles sharing notes with other users and managing permissions
 */
export class NoteSharingController {
  async shareNote(
    req: BodyRequest<typeof schema_operations.shareBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { noteId, recipientUserId, includeImages = true, canEdit = false } = req.body;
      const ownerId = req.user!.id;

      // Validate input
      if (!noteId || !recipientUserId || 'username' in req.body || 'email' in req.body)
        return next(new BadRequestError('Se requieren noteId y recipientUserId'));

      // Verify note exists and belongs to current user
      const note = await pool.query('SELECT * FROM notes WHERE id = $1 AND user_id = $2', [
        noteId,
        ownerId,
      ]);

      if (note.rows.length === 0) {
        return next(new NotFoundError('Nota no encontrada o no tienes permiso'));
      }

      // Find target user
      const targetUser = await pool.query('SELECT id FROM users WHERE id = $1', [recipientUserId]);

      if (targetUser.rows.length === 0) {
        return next(new NotFoundError('Usuario no encontrado'));
      }

      const sharedWithId = targetUser.rows[0].id;

      // Prevent sharing with self
      if (sharedWithId === ownerId) {
        return next(new BadRequestError('No puedes compartir una nota contigo mismo'));
      }

      // Check if already shared
      const existingShare = await pool.query(
        'SELECT * FROM shared_notes WHERE note_id = $1 AND shared_with_id = $2',
        [noteId, sharedWithId]
      );

      if (existingShare.rows.length > 0) {
        // Update existing share permissions
        await pool.query(
          'UPDATE shared_notes SET can_edit = $1, include_images = $2, updated_at = CURRENT_TIMESTAMP WHERE note_id = $3 AND shared_with_id = $4',
          [canEdit, includeImages, noteId, sharedWithId]
        );

        res.status(200).json({
          success: true,
          message: 'Permisos de nota compartida actualizados',
        });
        return;
      }

      // Create new share
      await pool.query(
        'INSERT INTO shared_notes (note_id, owner_id, shared_with_id, can_edit, include_images) VALUES ($1, $2, $3, $4, $5)',
        [noteId, ownerId, sharedWithId, canEdit, includeImages]
      );

      res.status(200).json({ success: true, message: 'Nota compartida exitosamente' });
    } catch (error) {
      next(error);
    }
  }

  async getSharedNotes(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.id;

      const result = await pool.query(
        `
  SELECT ${sharedNoteColumns}
  FROM notes n JOIN shared_notes sn ON sn.note_id = n.id
  JOIN users u ON u.id = sn.owner_id
  WHERE sn.shared_with_id = $1 AND n.is_deleted IS FALSE
    AND sn.owner_id = n.user_id
  ORDER BY n.updated_at DESC
`,
        [userId]
      );
      res.json({ sharedNotes: result.rows.map(projectSharedNote) });
    } catch (error) {
      next(error);
    }
  }

  async updateSharedNotePermissions(
    req: BodyRequest<typeof schema_operations.sharePermissionsBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { id } = req.params;
      const { recipientUserId, canEdit, includeImages } = req.body;
      if (!recipientUserId || 'username' in req.body || 'email' in req.body)
        return next(new BadRequestError('Se requiere recipientUserId'));
      const ownerId = req.user!.id;

      // Find target user
      const targetUser = await pool.query('SELECT id FROM users WHERE id = $1', [recipientUserId]);

      if (targetUser.rows.length === 0) {
        return next(new NotFoundError('Usuario no encontrado'));
      }

      const sharedWithId = targetUser.rows[0].id;

      // Verify current user is the owner
      const isOwner = await pool.query(
        'SELECT 1 FROM shared_notes WHERE note_id = $1 AND owner_id = $2 AND shared_with_id = $3',
        [id, ownerId, sharedWithId]
      );

      if (isOwner.rows.length === 0) {
        return next(
          new ForbiddenError(
            'No tienes permiso para modificar los permisos de esta nota compartida'
          )
        );
      }

      // Build update query dynamically (los placeholders del SET empiezan en $4)
      const { setClause, values: setValues } = buildPartialUpdate(
        { can_edit: canEdit, include_images: includeImages },
        4
      );
      const setPart = setClause ? `, ${setClause}` : '';
      const queryParams: unknown[] = [id, ownerId, sharedWithId, ...setValues];
      const updateQuery =
        `UPDATE shared_notes SET updated_at = CURRENT_TIMESTAMP${setPart}` +
        ' WHERE note_id = $1 AND owner_id = $2 AND shared_with_id = $3';

      await pool.query(updateQuery, queryParams);

      res.json({ message: 'Permisos actualizados exitosamente' });
    } catch (error) {
      next(error);
    }
  }

  async updateSharedNote(
    req: BodyRequest<typeof schema_operations.sharedEditBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      if (Object.keys(req.body).some(key => !['title', 'content'].includes(key))) {
        throw new BadRequestError('Solo puedes editar título y contenido');
      }
      const { title, content } = req.body;
      const { setClause, values, nextIndex } = buildPartialUpdate({ title, content });
      if (!setClause) throw new BadRequestError('No hay campos para actualizar');
      const permission = await pool.query(
        `
      SELECT sn.can_edit FROM shared_notes sn JOIN notes n ON n.id = sn.note_id
      WHERE sn.note_id = $1 AND sn.shared_with_id = $2 AND sn.can_edit IS TRUE
        AND n.is_deleted IS FALSE AND sn.owner_id = n.user_id
    `,
        [req.params.id, req.user!.id]
      );
      if (!permission.rows.length)
        throw new ForbiddenError('No tienes permiso para editar esta nota');
      const result = await pool.query(
        `
      WITH edited AS (
        UPDATE notes n SET ${setClause}, updated_at = CURRENT_TIMESTAMP
        WHERE n.id = $${nextIndex} AND n.is_deleted IS FALSE
          AND EXISTS (SELECT 1 FROM shared_notes sn WHERE sn.note_id = n.id
            AND sn.owner_id = n.user_id AND sn.shared_with_id = $${nextIndex + 1}
            AND sn.can_edit IS TRUE)
        RETURNING n.id, n.title, n.content, n.color, n.images, n.user_id
      )
      SELECT ${sharedNoteColumns}
      FROM edited n JOIN shared_notes sn ON sn.note_id = n.id
      JOIN users u ON u.id = sn.owner_id
      WHERE sn.shared_with_id = $${nextIndex + 1} AND sn.owner_id = n.user_id
    `,
        [...values, req.params.id, req.user!.id]
      );
      if (!result.rows.length) throw new NotFoundError('Nota no encontrada');
      res.json({ success: true, note: projectSharedNote(result.rows[0]) });
    } catch (error) {
      next(error);
    }
  }

  async searchUsers(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!searchUsersQuery.safeParse(req.query).success)
        throw new BadRequestError('Nombre de usuario inválido');
      const { query } = queryInput(req, searchUsersQuery);
      const result = await pool.query(
        'SELECT id, username FROM users WHERE username_key = lower(btrim($1)) LIMIT 1',
        [query]
      );
      res.json({
        users: result.rows.slice(0, 1).map(row => ({ id: row.id, username: row.username })),
      });
    } catch (error) {
      next(error);
    }
  }
}
