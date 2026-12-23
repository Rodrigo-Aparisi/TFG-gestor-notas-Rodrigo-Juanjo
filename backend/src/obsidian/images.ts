import { PoolClient } from 'pg';
import { AttachmentError } from '../attachments/repository';
import { attachmentRepository } from '../attachments/runtime';
import { ConflictError, NotFoundError } from '../errors/AppError';
import { KeyScope, NOTE_SEEN } from '../noteAccess';
import { revOf, stillSeen, writing } from './write';

const MAX_IMAGES = 10;
/** `removed`: el programa ya la puso una vez y alguien la quitó. No se vuelve a poner. */
export type Placed = 'attached' | 'removed';
const taken = () => new ConflictError('Ese id ya está usado', 'IMAGE_ID_TAKEN');

async function placedBefore(
  c: PoolClient,
  noteId: string,
  imageId: string
): Promise<Placed | undefined> {
  const seen = await c.query<{ attached: boolean }>(
    `SELECT EXISTS (
      SELECT 1 FROM note_attachments a WHERE a.note_id=o.note_id AND a.attachment_id=o.image_id
    ) AS attached FROM obsidian_images o WHERE o.note_id=$1 AND o.image_id=$2`,
    [noteId, imageId]
  );
  return seen.rows.length ? (seen.rows[0].attached ? 'attached' : 'removed') : undefined;
}

/** Está en una nota que la llave ve: de ahí se puede llevar a otra. */
const inSight = async (c: PoolClient, scope: KeyScope, imageId: string): Promise<boolean> =>
  (
    await c.query(
      `SELECT 1 FROM note_attachments a JOIN notes n ON n.id=a.note_id
      WHERE a.attachment_id=$3 AND ${NOTE_SEEN} LIMIT 1`,
      [scope.keyId, scope.userId, imageId]
    )
  ).rows.length > 0;

/**
 * Qué falta para que la imagen esté en la nota: nada, solo ponerla (ya está guardada) o recibirla.
 * El id lo elige el programa: si la respuesta se pierde, repetir la petición no guarda otra.
 */
export const startVaultImage = (scope: KeyScope, noteId: string, imageId: string) =>
  writing(scope, async (c): Promise<Placed | 'stored' | 'missing'> => {
    if ((await revOf(c, scope, noteId)) === undefined) {
      throw new NotFoundError('Nota no encontrada');
    }
    const before = await placedBefore(c, noteId, imageId);
    if (before) {
      return before;
    }
    const image = (
      await c.query('SELECT state,uploader_id,pending_expires_at FROM attachments WHERE id=$1', [
        imageId,
      ])
    ).rows[0];
    if (!image) {
      const used = await c.query('SELECT 1 FROM note_attachments WHERE note_id=$1', [noteId]);
      if (used.rows.length >= MAX_IMAGES) {
        throw new AttachmentError('ATTACHMENT_LIMIT', 409);
      }
      return 'missing';
    }
    const own = image.uploader_id === scope.userId;
    if (own && image.state === 'reserved') {
      throw new AttachmentError('ATTACHMENT_TEMPORARY', 503);
    }
    if (
      own &&
      image.state === 'pending' &&
      image.pending_expires_at > attachmentRepository().now()
    ) {
      return 'stored';
    }
    if (image.state === 'active' && (await inSight(c, scope, imageId))) {
      return 'stored';
    }
    throw taken();
  });

/** Apunta la imagen a la vez que la pone: nunca queda lo uno sin lo otro. */
export const placeVaultImage = (scope: KeyScope, noteId: string, imageId: string) =>
  writing(scope, async (c): Promise<Placed> => {
    const target = { kind: 'personal', id: noteId } as const;
    const repo = attachmentRepository();
    await repo.target(c, scope.userId, target);
    const before = await placedBefore(c, noteId, imageId);
    if (before) {
      return before;
    }
    // Desde la primera mirada han podido quitarla de la otra nota.
    const image = (await c.query('SELECT state FROM attachments WHERE id=$1 FOR UPDATE', [imageId]))
      .rows[0];
    if (image?.state === 'active' && !(await inSight(c, scope, imageId))) {
      throw taken();
    }
    await repo.addLocked(c, scope.userId, target, imageId);
    await c.query('INSERT INTO obsidian_images(note_id,image_id) VALUES($1,$2)', [noteId, imageId]);
    await stillSeen(c, scope, noteId);
    return 'attached';
  });

/** Reserva sitio con el id que eligió el programa. */
export async function reserveVaultImage(scope: KeyScope, noteId: string, imageId: string) {
  try {
    return await attachmentRepository().reserve(
      scope.userId,
      { kind: 'personal', id: noteId },
      imageId
    );
  } catch (error) {
    throw (error as { code?: unknown }).code === '23505' ? taken() : error;
  }
}
