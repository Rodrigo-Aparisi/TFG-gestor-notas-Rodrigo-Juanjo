import { withTransaction } from '../../utils/db';
import { lockNote } from '../../utils/noteLocks';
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
      if (!noteId || !recipientUserId || 'username' in req.body || 'email' in req.body) {
        throw new BadRequestError('Se requieren noteId y recipientUserId');
      }
      await withTransaction(async client => {
        await lockNote(client, noteId);
        const ownerId = req.user!.id;
        const note = await client.query(
          'SELECT id FROM notes WHERE id=$1 AND user_id=$2 AND is_deleted IS FALSE',
          [noteId, ownerId]
        );
        if (!note.rows.length) {
          throw new NotFoundError('Nota no encontrada o no tienes permiso');
        }
        const target = await client.query('SELECT id FROM users WHERE id=$1', [recipientUserId]);
        if (!target.rows.length) {
          throw new NotFoundError('Usuario no encontrado');
        }
        if (recipientUserId === ownerId) {
          throw new BadRequestError('No puedes compartir una nota contigo mismo');
        }
        const existing = await client.query(
          'SELECT 1 FROM shared_notes WHERE note_id=$1 AND shared_with_id=$2',
          [noteId, recipientUserId]
        );
        if (existing.rows.length) {
          await client.query(
            'UPDATE shared_notes SET can_edit=$1,include_images=$2,updated_at=CURRENT_TIMESTAMP WHERE note_id=$3 AND shared_with_id=$4',
            [canEdit, includeImages, noteId, recipientUserId]
          );
        } else {
          await client.query(
            'INSERT INTO shared_notes(note_id,owner_id,shared_with_id,can_edit,include_images) VALUES($1,$2,$3,$4,$5)',
            [noteId, ownerId, recipientUserId, canEdit, includeImages]
          );
        }
      });
      res.status(200).json({ success: true, message: 'Permisos de nota compartida actualizados' });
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
      const { recipientUserId, canEdit, includeImages } = req.body;
      if (!recipientUserId || 'username' in req.body || 'email' in req.body) {
        throw new BadRequestError('Se requiere recipientUserId');
      }
      await withTransaction(async client => {
        await lockNote(client, req.params.id);
        const target = await client.query('SELECT id FROM users WHERE id=$1', [recipientUserId]);
        if (!target.rows.length) {
          throw new NotFoundError('Usuario no encontrado');
        }
        const permitted = await client.query(
          `SELECT 1 FROM shared_notes s JOIN notes n ON n.id=s.note_id
        WHERE s.note_id=$1 AND s.owner_id=$2 AND s.shared_with_id=$3
          AND n.user_id=s.owner_id AND n.is_deleted IS FALSE`,
          [req.params.id, req.user!.id, recipientUserId]
        );
        if (!permitted.rows.length) {
          throw new ForbiddenError(
            'No tienes permiso para modificar los permisos de esta nota compartida'
          );
        }
        const { setClause, values } = buildPartialUpdate(
          { can_edit: canEdit, include_images: includeImages },
          4
        );
        if (!setClause) {
          throw new BadRequestError('Faltan permisos');
        }
        await client.query(
          `UPDATE shared_notes SET updated_at=CURRENT_TIMESTAMP, ${setClause}
        WHERE note_id=$1 AND owner_id=$2 AND shared_with_id=$3`,
          [req.params.id, req.user!.id, recipientUserId, ...values]
        );
      });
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
      if (Object.keys(req.body).some(k => !['title', 'content', 'version'].includes(k))) {
        throw new BadRequestError('Solo puedes editar título y contenido');
      }
      if (req.body.title === undefined && req.body.content === undefined) {
        throw new BadRequestError('No hay campos para actualizar');
      }
      const outcome = await withTransaction(async client => {
        await lockNote(client, req.params.id);
        const permitted = await client.query(
          `SELECT sn.can_edit FROM shared_notes sn JOIN notes n ON n.id=sn.note_id
        WHERE sn.note_id=$1 AND sn.shared_with_id=$2 AND sn.can_edit IS TRUE
        AND n.is_deleted IS FALSE AND sn.owner_id=n.user_id`,
          [req.params.id, req.user!.id]
        );
        if (!permitted.rows.length) {
          throw new ForbiddenError('No tienes permiso para editar esta nota');
        }
        const result = await client.query(
          `WITH edited AS (
            UPDATE notes n SET
              version = version + CASE WHEN title IS DISTINCT FROM COALESCE($1, title)
                OR content IS DISTINCT FROM COALESCE($2, content) THEN 1 ELSE 0 END,
              title = COALESCE($1, title), content = COALESCE($2, content), updated_at = CURRENT_TIMESTAMP
            WHERE n.id = $3 AND n.is_deleted IS FALSE
              AND ($5::integer IS NULL OR n.version = $5)
              AND EXISTS (SELECT 1 FROM shared_notes sn WHERE sn.note_id=n.id AND sn.owner_id=n.user_id
                AND sn.shared_with_id=$4 AND sn.can_edit IS TRUE)
            RETURNING n.id,n.title,n.content,n.color,n.images,n.user_id,n.version)
          SELECT ${sharedNoteColumns} FROM edited n JOIN shared_notes sn ON sn.note_id=n.id
          JOIN users u ON u.id=sn.owner_id WHERE sn.shared_with_id=$4 AND sn.owner_id=n.user_id`,
          [req.body.title, req.body.content, req.params.id, req.user!.id, req.body.version]
        );
        if (result.rows.length) {
          return { conflict: false, note: projectSharedNote(result.rows[0]) };
        }
        if (req.body.version === undefined) {
          throw new NotFoundError('Nota no encontrada');
        }
        const current = await client.query(
          `SELECT ${sharedNoteColumns} FROM notes n JOIN shared_notes sn ON sn.note_id=n.id
           JOIN users u ON u.id=sn.owner_id WHERE n.id=$1 AND sn.shared_with_id=$2
           AND sn.owner_id=n.user_id AND sn.can_edit IS TRUE AND n.is_deleted IS FALSE`,
          [req.params.id, req.user!.id]
        );
        if (!current.rows.length) {
          throw new ForbiddenError('No tienes permiso para editar esta nota');
        }
        return { conflict: true, note: projectSharedNote(current.rows[0]) };
      });
      if (outcome.conflict) {
        res.status(409).json({
          error: {
            message: 'La nota ha cambiado desde que empezaste a editar',
            code: 'NOTE_CONFLICT',
          },
          note: outcome.note,
        });
      } else {
        res.json({ success: true, note: outcome.note });
      }
    } catch (error) {
      next(error);
    }
  }

  async searchUsers(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (!searchUsersQuery.safeParse(req.query).success) {
        throw new BadRequestError('Nombre de usuario inválido');
      }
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
  async listPermissions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const permissions = await withTransaction(async client => {
        await lockNote(client, req.params.id);
        const note = await client.query(
          'SELECT id FROM notes WHERE id=$1 AND user_id=$2 AND is_deleted IS FALSE',
          [req.params.id, req.user!.id]
        );
        if (!note.rows.length) {
          throw new NotFoundError('Nota no encontrada');
        }
        const result = await client.query(
          `SELECT s.shared_with_id AS "recipientUserId",u.username,
        s.can_edit AS "canEdit",s.include_images AS "includeImages"
        FROM shared_notes s JOIN users u ON u.id=s.shared_with_id
        WHERE s.note_id=$1 ORDER BY u.username,s.shared_with_id`,
          [req.params.id]
        );
        return result.rows;
      });
      res.json({ permissions });
    } catch (error) {
      next(error);
    }
  }
  async grantPermission(req: Request, res: Response, next: NextFunction): Promise<void> {
    req.body = { ...req.body, noteId: req.params.id };
    await this.shareNote(req, res, next);
  }
  async changePermission(req: Request, res: Response, next: NextFunction): Promise<void> {
    req.body = { ...req.body, recipientUserId: req.params.recipientUserId };
    await this.updateSharedNotePermissions(req, res, next);
  }
  async revokePermission(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await withTransaction(async client => {
        await lockNote(client, req.params.id);
        const note = await client.query(
          'SELECT id FROM notes WHERE id=$1 AND user_id=$2 AND is_deleted IS FALSE',
          [req.params.id, req.user!.id]
        );
        if (!note.rows.length) {
          throw new NotFoundError('Nota no encontrada');
        }
        await client.query('DELETE FROM shared_notes WHERE note_id=$1 AND shared_with_id=$2', [
          req.params.id,
          req.params.recipientUserId,
        ]);
      });
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  }
  async leavePermission(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await withTransaction(async client => {
        await lockNote(client, req.params.id);
        await client.query(
          'DELETE FROM shared_notes WHERE note_id=$1 AND shared_with_id=$2 AND owner_id<>$2',
          [req.params.id, req.user!.id]
        );
      });
      res.status(204).end();
    } catch (error) {
      next(error);
    }
  }
}
