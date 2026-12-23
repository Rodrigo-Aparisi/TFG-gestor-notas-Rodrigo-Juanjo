import { codedError } from '../../middleware/errorHandler';
import { attachmentRepository } from '../../attachments/runtime';
import { AttachmentError } from '../../attachments/repository';
import { notesQuery } from '../../validation/schemas/operations.schema';
import { BodyRequest, queryInput } from '../../middleware/validate';
import * as schema_note from '../../validation/schemas/note.schema';
import * as schema_operations from '../../validation/schemas/operations.schema';
import { Request, Response, NextFunction } from 'express';
import { pool } from '../../database';
import { buildOrderByClause } from '../../utils/queryHelpers';
import { mutateOwnedNotes, trashNotice } from '../../utils/noteLifecycle';
import { AppError, NotFoundError } from '../../errors/AppError';
import logger from '../../config/logger';

/**
 * Controlador de operaciones CRUD sobre notas, gestión de papelera,
 * pin/marcado y preferencias de ordenación del usuario.
 *
 * Todas las operaciones verifican que el recurso pertenece al usuario autenticado
 * (`req.user.id` inyectado por el middleware `authenticateToken`).
 * Los errores de negocio se propagan con `next(new AppError)`.
 */
export class NoteCrudController {
  // ==================== CRUD Operations ====================

  /**
   * Crea una nueva nota para el usuario autenticado.
   *
   * Guarda el texto tal como llega. El título puede ir vacío si hay texto o adjuntos.
   *
   * @param req - Request autenticado. Body validado por `createNoteSchema` (title?, content?, attachmentIds?)
   * @param res - Express Response
   * @param next - Manejador de errores
   * @returns 201 con `{ message, note }` — objeto nota completo
   */
  async createNote(
    req: BodyRequest<typeof schema_note.createNoteSchema>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { title, content, attachmentIds = [] } = req.body;
      const actor = req.user!.id,
        repo = attachmentRepository();
      const note = await repo.tx(async c => {
        await repo.target(c, actor, { kind: 'personal' });
        const n = (
          await c.query('INSERT INTO notes(title,content,user_id) VALUES($1,$2,$3) RETURNING *', [
            title,
            content,
            actor,
          ])
        ).rows[0];
        for (const id of attachmentIds) {
          await repo.addLocked(c, actor, { kind: 'personal', id: n.id }, id);
        }
        return n;
      });
      res.status(201).json({ message: 'Nota creada exitosamente', note });
    } catch (e) {
      if (e instanceof AttachmentError) {
        res.status(e.status).json(codedError(e.code));
        return;
      }
      next(e);
    }
  }

  /**
   * Obtiene las notas activas (no eliminadas) del usuario autenticado.
   *
   * Ordena según las preferencias guardadas en `settings` (tipo y dirección).
   * Soporta paginación mediante `page` y `limit`; desactivable con `paginate=false`.
   *
   * @param req - Query params opcionales: `page` (default 1), `limit` (default 50, máx 100), `paginate` (default true)
   * @param res - Express Response
   * @param next - Manejador de errores
   * @returns 200 con `{ notes, pagination: { page, limit, totalNotes, totalPages, hasMore } }`
   */
  async getNotes(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.id;

      // Pagination parameters
      const { page, limit, paginate } = queryInput(req, notesQuery);
      const offset = (page - 1) * limit;

      // Get user sort preferences
      const settingsResult = await pool.query(
        'SELECT default_note_sort, default_note_sort_direction FROM settings WHERE user_id = $1',
        [userId]
      );

      let orderBy = 'updated_at DESC';

      if (settingsResult.rows.length > 0) {
        const { default_note_sort, default_note_sort_direction } = settingsResult.rows[0];

        const fieldMapping: { [key: string]: string } = {
          date: 'updated_at',
          pinned: 'is_pinned',
          title: 'title',
        };

        const mappedField = fieldMapping[default_note_sort] || default_note_sort;
        orderBy = buildOrderByClause(mappedField, default_note_sort_direction);
      }

      // Get total count for pagination
      const countResult = await pool.query(
        `SELECT COUNT(*) FROM notes WHERE user_id = $1 AND (is_deleted = false OR is_deleted IS NULL)`,
        [userId]
      );
      const totalNotes = parseInt(countResult.rows[0].count);
      const totalPages = Math.ceil(totalNotes / limit);

      // Get notes with optional pagination
      let query = `SELECT * FROM notes
        WHERE user_id = $1 AND (is_deleted = false OR is_deleted IS NULL)
        ORDER BY ${orderBy}`;

      const queryParams: (string | number)[] = [userId];

      if (paginate) {
        query += ` LIMIT $2 OFFSET $3`;
        queryParams.push(limit, offset);
      }

      const result = await pool.query(query, queryParams);

      res.json({
        notes: result.rows,
        pagination: {
          page,
          limit,
          totalNotes,
          totalPages,
          hasMore: page < totalPages,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async updateNote(
    req: BodyRequest<typeof schema_note.updateNoteSchema>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { id } = req.params;
      const { title, content } = req.body;
      const userId = req.user!.id;

      // Verify note exists and belongs to user
      const noteExists = await pool.query('SELECT * FROM notes WHERE id = $1 AND user_id = $2', [
        id,
        userId,
      ]);

      if (noteExists.rows.length === 0) {
        return next(new NotFoundError('Nota no encontrada'));
      }

      const result = await pool.query(
        `UPDATE notes SET
          version = version + CASE WHEN title IS DISTINCT FROM COALESCE($1, title)
            OR content IS DISTINCT FROM COALESCE($2, content) THEN 1 ELSE 0 END,
          title = COALESCE($1, title), content = COALESCE($2, content), updated_at = NOW()
        WHERE id = $3 AND user_id = $4 AND ($5::integer IS NULL OR version = $5)
        RETURNING *`,
        [title, content, id, userId, req.body.version]
      );
      if (!result.rows.length) {
        const current = await pool.query('SELECT * FROM notes WHERE id = $1 AND user_id = $2', [
          id,
          userId,
        ]);
        if (!current.rows.length) {
          return next(new NotFoundError('Nota no encontrada'));
        }
        res.status(409).json({
          error: {
            message: 'La nota ha cambiado desde que empezaste a editar',
            code: 'NOTE_CONFLICT',
          },
          note: current.rows[0],
        });
        return;
      }

      res.status(200).json({
        message: 'Nota actualizada exitosamente',
        note: result.rows[0],
      });
    } catch (error) {
      next(error);
    }
  }

  async deleteNote(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await mutateOwnedNotes(req.user!.id, [req.params.id], 'delete');
      res.json({
        message: result.permanent ? 'Nota eliminada permanentemente' : 'Nota movida a la papelera',
        privacyNotice: trashNotice,
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Mueve notas a la papelera. Repetirlo no cambia nada: aquí nunca se borra para siempre.
   * Si alguna está compartida y falta `confirmShared`, responde 409 `NOTE_SHARED` sin mover ninguna.
   */
  async trashNotes(
    req: BodyRequest<typeof schema_operations.trashBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { noteIds, confirmShared } = req.body;
      await mutateOwnedNotes(req.user!.id, noteIds, 'trash', confirmShared);
      res.json({ success: true, privacyNotice: trashNotice });
    } catch (error) {
      next(error);
    }
  }

  async deleteMultipleNotes(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await mutateOwnedNotes(req.user!.id, req.body.noteIds, 'delete');
      res.json({
        success: true,
        message: 'Notas eliminadas exitosamente',
        privacyNotice: trashNotice,
      });
    } catch (error) {
      next(error);
    }
  }

  // ==================== Trash Operations ====================

  async getTrashNotes(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.id;

      const result = await pool.query(
        'SELECT * FROM notes WHERE user_id = $1 AND is_deleted = true ORDER BY deleted_at DESC',
        [userId]
      );

      res.json({ notes: result.rows });
    } catch (error) {
      next(error);
    }
  }

  async restoreNote(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await mutateOwnedNotes(req.user!.id, [req.params.id], 'restore');
      res.json({
        message: 'Nota restaurada exitosamente',
        note: result.notes[0],
        privacyNotice: trashNotice,
      });
    } catch (error) {
      next(error);
    }
  }

  async emptyTrash(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await mutateOwnedNotes(req.user!.id, undefined, 'empty');
      res.json({ message: 'Papelera vaciada exitosamente' });
    } catch (error) {
      next(error);
    }
  }

  // ==================== Image Operations ====================

  // ==================== Pin/Mark Operations ====================

  async togglePin(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const userId = req.user!.id;

      const note = await pool.query('SELECT * FROM notes WHERE id = $1 AND user_id = $2', [
        id,
        userId,
      ]);

      if (note.rows.length === 0) {
        return next(new NotFoundError('Nota no encontrada'));
      }

      const result = await pool.query(
        'UPDATE notes SET is_pinned = NOT is_pinned WHERE id = $1 AND user_id = $2 RETURNING *',
        [id, userId]
      );

      res.json({ note: result.rows[0] });
    } catch (error) {
      next(error);
    }
  }

  async toggleMark(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const userId = req.user!.id;

      const note = await pool.query('SELECT * FROM notes WHERE id = $1 AND user_id = $2', [
        id,
        userId,
      ]);

      if (note.rows.length === 0) {
        return next(new NotFoundError('Nota no encontrada'));
      }

      const result = await pool.query(
        'UPDATE notes SET is_marked = NOT is_marked WHERE id = $1 AND user_id = $2 RETURNING *',
        [id, userId]
      );

      res.json({ note: result.rows[0] });
    } catch (error) {
      next(error);
    }
  }

  async unmarkAllNotes(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.id;

      await pool.query('UPDATE notes SET is_marked = false WHERE user_id = $1', [userId]);

      res.json({ message: 'Todas las notas han sido desmarcadas' });
    } catch (error) {
      next(error);
    }
  }

  async getMarkedNotes(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.id;

      const result = await pool.query(
        'SELECT * FROM notes WHERE user_id = $1 AND is_marked = true ORDER BY updated_at DESC',
        [userId]
      );

      res.json({ notes: result.rows });
    } catch (error) {
      next(error);
    }
  }

  // ==================== User Preferences ====================

  async getUserSortPreferences(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.id;

      const result = await pool.query(
        'SELECT default_note_sort, default_note_sort_direction FROM settings WHERE user_id = $1',
        [userId]
      );

      if (result.rows.length === 0) {
        await pool.query(
          'INSERT INTO settings (user_id, default_note_sort, default_note_sort_direction) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET user_id = EXCLUDED.user_id',
          [userId, 'date', 'desc']
        );

        res.status(200).json({
          success: true,
          preferences: { sortType: 'date', sortDirection: 'desc' },
        });
        return;
      }

      const sortType = ['date', 'title', 'pinned'].includes(result.rows[0].default_note_sort)
        ? result.rows[0].default_note_sort
        : 'date';

      const sortDirection = ['asc', 'desc'].includes(result.rows[0].default_note_sort_direction)
        ? result.rows[0].default_note_sort_direction
        : 'desc';

      res.status(200).json({
        success: true,
        preferences: { sortType, sortDirection },
      });
    } catch (error) {
      // Intentional fallback: sort preferences are non-critical, but log the error
      logger.error('Error al obtener preferencias de ordenación:');
      res.status(200).json({
        success: true,
        preferences: { sortType: 'date', sortDirection: 'desc' },
      });
    }
  }

  async saveUserSortPreferences(
    req: BodyRequest<typeof schema_operations.sortBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { sortType, sortDirection } = req.body;
      const userId = req.user!.id;

      await pool.query(
        `INSERT INTO settings (user_id, default_note_sort, default_note_sort_direction)
         VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE
         SET default_note_sort = EXCLUDED.default_note_sort,
             default_note_sort_direction = EXCLUDED.default_note_sort_direction, updated_at = NOW()`,
        [userId, sortType, sortDirection]
      );

      res.status(200).json({
        success: true,
        message: 'Preferencias de ordenación guardadas correctamente',
      });
    } catch (error) {
      next(error);
    }
  }

  // ==================== Internal Methods ====================

  async createNoteInternal(noteData: {
    title: string;
    content: string;
    user_id: string;
    color?: string;
  }) {
    try {
      const result = await pool.query(
        'INSERT INTO notes(title,content,user_id,color) VALUES($1,$2,$3,$4) RETURNING *',
        [noteData.title, noteData.content, noteData.user_id, noteData.color]
      );

      return result.rows[0];
    } catch (error) {
      console.error('Error creating note:');
      throw error;
    }
  }
}
