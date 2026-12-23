import { BodyRequest } from '../../middleware/validate';
import * as schema_operations from '../../validation/schemas/operations.schema';
import { Request, Response, NextFunction } from 'express';
import { PoolClient } from 'pg';
import { pool } from '../../database';
import { NotFoundError, BadRequestError, ConflictError } from '../../errors/AppError';
import { assertOwnedNotes } from '../../utils/ownedNotes';
import { withTransaction } from '../../utils/db';

/**
 * Rechaza un nombre que ya lleva otra carpeta de la misma persona, sin mirar mayúsculas.
 * Bloquea su fila de usuario: dos peticiones a la vez no pueden pasar las dos la comprobación.
 */
async function assertFolderNameFree(
  client: PoolClient,
  userId: string,
  name: string,
  exceptId: string | null = null
): Promise<void> {
  await client.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [userId]);
  const taken = await client.query(
    `SELECT 1 FROM note_groups
     WHERE user_id = $1 AND lower(btrim(name)) = lower(btrim($2)) AND id IS DISTINCT FROM $3
     LIMIT 1`,
    [userId, name, exceptId]
  );
  if (taken.rows.length) {
    throw new ConflictError('Ya tienes una carpeta con ese nombre', 'FOLDER_NAME_TAKEN');
  }
}

/**
 * Controller for Note Group operations
 * Handles group creation, management, and note-group relationships
 */
export class NoteGroupController {
  async createGroup(
    req: BodyRequest<typeof schema_operations.personalCreateBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    let client: PoolClient | undefined;
    try {
      client = await pool.connect();
      const { name, color, noteIds } = req.body;
      const userId = req.user!.id;

      await client.query('BEGIN');
      await assertFolderNameFree(client, userId, name);
      await assertOwnedNotes(client, userId, noteIds ?? []);

      // Get max position
      const positionResult = await client.query(
        'SELECT COALESCE(MAX(position), -1) as max_position FROM note_groups WHERE user_id = $1',
        [userId]
      );

      const nextPosition = positionResult.rows[0].max_position + 1;

      // Create group
      const groupResult = await client.query(
        'INSERT INTO note_groups (name, color, user_id, position) VALUES ($1, $2, $3, $4) RETURNING *',
        [name, color, userId, nextPosition]
      );

      const groupId = groupResult.rows[0].id;

      // Add notes to group
      if (noteIds && noteIds.length > 0) {
        const placeholders = noteIds.map((_: string, idx: number) => `($1, $${idx + 2})`).join(',');
        const values = [groupId, ...noteIds];

        await client.query(
          `INSERT INTO note_group_items (group_id, note_id) VALUES ${placeholders}`,
          values
        );
      }

      await client.query('COMMIT');

      const completeGroup = {
        ...groupResult.rows[0],
        note_ids: noteIds || [],
      };

      res.status(201).json({
        message: 'Grupo creado exitosamente',
        group: completeGroup,
      });
    } catch (error) {
      await client?.query('ROLLBACK');
      next(error);
    } finally {
      client?.release();
    }
  }

  async getGroups(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.id;
      const result = await pool.query(
        `SELECT g.*,
        COALESCE(array_agg(ngi.note_id) FILTER (WHERE ngi.note_id IS NOT NULL), ARRAY[]::uuid[]) as note_ids,
        g.position
        FROM note_groups g
        LEFT JOIN note_group_items ngi ON g.id = ngi.group_id
        WHERE g.user_id = $1
        GROUP BY g.id
        ORDER BY g.position ASC, g.created_at DESC`,
        [userId]
      );

      const groups = result.rows.map(group => ({
        ...group,
        id: group.id.toString(),
        note_ids: group.note_ids || [],
      }));

      res.json({ groups });
    } catch (error) {
      next(error);
    }
  }

  async updateGroup(
    req: BodyRequest<typeof schema_operations.personalUpdateBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { id } = req.params;
      const { name, color } = req.body;
      const userId = req.user!.id;

      const result = await withTransaction(async client => {
        await assertFolderNameFree(client, userId, name, id);
        const updated = await client.query(
          'UPDATE note_groups SET name = $1, color = $2, updated_at = NOW() WHERE id = $3 AND user_id = $4 RETURNING *',
          [name, color, id, userId]
        );
        if (!updated.rows.length) {
          throw new NotFoundError('Grupo no encontrado');
        }
        return updated;
      });

      // Get associated notes
      const notesResult = await pool.query(
        `SELECT note_id FROM note_group_items WHERE group_id = $1`,
        [id]
      );

      const noteIds = notesResult.rows.map(row => row.note_id);

      res.json({
        message: 'Grupo actualizado exitosamente',
        group: {
          ...result.rows[0],
          id: result.rows[0].id.toString(),
          note_ids: noteIds,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async addNoteToGroup(
    req: BodyRequest<typeof schema_operations.personalAddBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const { groupId, noteId } = req.body;
      const userId = req.user!.id;
      await withTransaction(async client => {
        await assertOwnedNotes(client, userId, [noteId]);
        const group = await client.query(
          'SELECT id FROM note_groups WHERE id = $1 AND user_id = $2 FOR UPDATE',
          [groupId, userId]
        );
        if (!group.rows.length) {
          throw new NotFoundError('Grupo no encontrado');
        }
        const existing = await client.query(
          'SELECT 1 FROM note_group_items WHERE group_id = $1 AND note_id = $2',
          [groupId, noteId]
        );
        if (existing.rows.length) {
          throw new BadRequestError('La nota ya está en este grupo');
        }
        await client.query('INSERT INTO note_group_items (group_id, note_id) VALUES ($1, $2)', [
          groupId,
          noteId,
        ]);
      });
      res.json({ message: 'Nota añadida al grupo exitosamente' });
    } catch (error) {
      next(error);
    }
  }

  async removeNoteFromGroup(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await withTransaction(async client => {
        await assertOwnedNotes(client, req.user!.id, [req.params.noteId]);
        const group = await client.query(
          'SELECT id FROM note_groups WHERE id=$1 AND user_id=$2 FOR UPDATE',
          [req.params.groupId, req.user!.id]
        );
        if (!group.rows.length) {
          throw new NotFoundError('Grupo no encontrado');
        }
        await client.query('DELETE FROM note_group_items WHERE group_id=$1 AND note_id=$2', [
          req.params.groupId,
          req.params.noteId,
        ]);
      });
      res.json({ message: 'Nota eliminada del grupo exitosamente' });
    } catch (error) {
      next(error);
    }
  }

  async reorderGroups(
    req: BodyRequest<typeof schema_operations.personalReorderBody>,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    let client: PoolClient | undefined;
    try {
      client = await pool.connect();
      const { groupIds } = req.body;
      const userId = req.user!.id;

      if (!Array.isArray(groupIds) || groupIds.length === 0) {
        return next(new BadRequestError('Se requiere un array de IDs de grupos'));
      }

      await client.query('BEGIN');

      // Verify all groups belong to user
      const groupsCheck = await client.query(
        'SELECT id FROM note_groups WHERE id = ANY($1) AND user_id = $2',
        [groupIds, userId]
      );

      if (groupsCheck.rows.length !== groupIds.length) {
        await client.query('ROLLBACK');
        return next(new BadRequestError('Uno o más grupos no existen o no pertenecen al usuario'));
      }

      // Update positions
      for (let i = 0; i < groupIds.length; i++) {
        await client.query('UPDATE note_groups SET position = $1 WHERE id = $2 AND user_id = $3', [
          i,
          groupIds[i],
          userId,
        ]);
      }

      await client.query('COMMIT');
      res.json({ message: 'Orden de grupos actualizado exitosamente' });
    } catch (error) {
      await client?.query('ROLLBACK');
      next(error);
    } finally {
      client?.release();
    }
  }

  async deleteGroup(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;
      const userId = req.user!.id;

      const result = await pool.query(
        'DELETE FROM note_groups WHERE id = $1 AND user_id = $2 RETURNING *',
        [id, userId]
      );

      if (result.rows.length === 0) {
        return next(new NotFoundError('Grupo no encontrado'));
      }

      res.json({ message: 'Grupo eliminado exitosamente' });
    } catch (error) {
      next(error);
    }
  }
}
