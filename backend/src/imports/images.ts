import { PoolClient } from 'pg';
import { AttachmentError } from '../attachments/repository';
import { attachmentRepository } from '../attachments/runtime';
import { ConflictError, NotFoundError } from '../errors/AppError';
import { stableId } from './ids';
import { assertOpen, ownImport } from './service';

const MAX_IMAGES = 10;
/** `removed`: ya se puso una vez y alguien la quitó. No se vuelve a poner. */
export type Placed = 'attached' | 'removed';
export interface Spot {
  userId: string;
  importId: string;
  noteId: string;
  imageId: string;
}

/** El id sale de la nota y del puesto: repetir la petición no guarda otra. */
export const spotOf = (userId: string, importId: string, noteId: string, place: string): Spot => ({
  userId,
  importId,
  noteId,
  imageId: stableId('image', noteId, place),
});

/** Bloquea la cuenta, la nota y la importación, y dice si la imagen ya se puso. */
async function look(c: PoolClient, spot: Spot): Promise<Placed | undefined> {
  const { userId, importId, noteId, imageId } = spot;
  await attachmentRepository().target(c, userId, { kind: 'personal', id: noteId });
  assertOpen(await ownImport(c, userId, importId));
  const note = (
    await c.query<{ before: boolean; attached: boolean }>(
      `SELECT $3=ANY(images) AS before,EXISTS(
         SELECT 1 FROM note_attachments a WHERE a.note_id=i.note_id AND a.attachment_id=$3
       ) AS attached FROM import_notes i WHERE import_id=$1 AND note_id=$2`,
      [importId, noteId, imageId]
    )
  ).rows[0];
  if (!note) {
    throw new NotFoundError('Nota no encontrada');
  }
  return note.before ? (note.attached ? 'attached' : 'removed') : undefined;
}

/** Qué falta para que la imagen esté en la nota: nada, solo ponerla o recibirla. */
export const startImage = (spot: Spot) =>
  attachmentRepository().tx(async (c): Promise<Placed | 'stored' | 'missing'> => {
    const before = await look(c, spot);
    if (before) {
      return before;
    }
    const image = (
      await c.query('SELECT state,uploader_id,pending_expires_at FROM attachments WHERE id=$1', [
        spot.imageId,
      ])
    ).rows[0];
    if (!image) {
      const used = await c.query('SELECT 1 FROM note_attachments WHERE note_id=$1', [spot.noteId]);
      if (used.rows.length >= MAX_IMAGES) {
        throw new AttachmentError('ATTACHMENT_LIMIT', 409);
      }
      return 'missing';
    }
    if (image.uploader_id === spot.userId && image.state === 'reserved') {
      throw new AttachmentError('ATTACHMENT_TEMPORARY', 503);
    }
    if (
      image.uploader_id === spot.userId &&
      image.state === 'pending' &&
      image.pending_expires_at > attachmentRepository().now()
    ) {
      return 'stored';
    }
    throw new ConflictError('No se pudo guardar la imagen', 'IMPORT_IMAGE_FAILED');
  });

/** Apunta la imagen a la vez que la pone: nunca queda lo uno sin lo otro. */
export const placeImage = (spot: Spot) =>
  attachmentRepository().tx(async (c): Promise<Placed> => {
    const before = await look(c, spot);
    if (before) {
      return before;
    }
    const { userId, importId, noteId, imageId } = spot;
    await attachmentRepository().addLocked(c, userId, { kind: 'personal', id: noteId }, imageId);
    await c.query(
      'UPDATE import_notes SET images=array_append(images,$3) WHERE import_id=$1 AND note_id=$2',
      [importId, noteId, imageId]
    );
    return 'attached';
  });

export async function reserveImage({ userId, noteId, imageId }: Spot) {
  try {
    return await attachmentRepository().reserve(userId, { kind: 'personal', id: noteId }, imageId);
  } catch (error) {
    throw (error as { code?: unknown }).code === '23505'
      ? new ConflictError('No se pudo guardar la imagen', 'IMPORT_IMAGE_FAILED')
      : error;
  }
}
