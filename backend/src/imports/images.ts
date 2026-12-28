import { PoolClient } from 'pg';
import { AttachmentError } from '../attachments/repository';
import { attachmentRepository } from '../attachments/runtime';
import { ConflictError, NotFoundError } from '../errors/AppError';
import { stableId } from './ids';
import { assertOpen, ownImport } from './service';

const MAX_IMAGES = 10;
/** Cada subida que se corta gasta un id: su fila queda para borrar y ya no se puede usar. */
const TRIES = Array.from({ length: 20 }, (_, i) => i);
/** `removed`: ya se puso una vez y alguien la quitó. No se vuelve a poner. */
export type Placed = 'attached' | 'removed';
export interface Spot {
  userId: string;
  importId: string;
  noteId: string;
  /** Los ids posibles de la imagen, en el orden en que se usan. */
  imageIds: string[];
}

/** Los ids salen de la nota y del puesto: repetir la petición no guarda otra. */
export const spotOf = (userId: string, importId: string, noteId: string, place: string): Spot => ({
  userId,
  importId,
  noteId,
  imageIds: TRIES.map(n => stableId('image', noteId, place, n)),
});

/** Bloquea la cuenta, la nota y la importación, y dice si la imagen ya se puso. */
async function look(c: PoolClient, spot: Spot): Promise<Placed | undefined> {
  const { userId, importId, noteId, imageIds } = spot;
  await attachmentRepository().target(c, userId, { kind: 'personal', id: noteId });
  assertOpen(await ownImport(c, userId, importId));
  const note = (
    await c.query<{ before: boolean; attached: boolean }>(
      `SELECT images && $3::uuid[] AS before,EXISTS(
         SELECT 1 FROM note_attachments a WHERE a.note_id=i.note_id AND a.attachment_id=ANY($3::uuid[])
       ) AS attached FROM import_notes i WHERE import_id=$1 AND note_id=$2`,
      [importId, noteId, imageIds]
    )
  ).rows[0];
  if (!note) {
    throw new NotFoundError('Nota no encontrada');
  }
  return note.before ? (note.attached ? 'attached' : 'removed') : undefined;
}

/** Qué falta para que la imagen esté en la nota: nada, solo ponerla (`stored`) o recibirla. */
export const startImage = (spot: Spot) =>
  attachmentRepository().tx(async (c): Promise<Placed | { imageId: string; stored: boolean }> => {
    const before = await look(c, spot);
    if (before) {
      return before;
    }
    const { userId, noteId, imageIds } = spot;
    const rows = await c.query(
      'SELECT id,state,uploader_id,pending_expires_at FROM attachments WHERE id=ANY($1::uuid[])',
      [imageIds]
    );
    const images = new Map(rows.rows.map(image => [image.id, image]));
    for (const imageId of imageIds) {
      const image = images.get(imageId);
      if (!image) {
        const used = await c.query('SELECT 1 FROM note_attachments WHERE note_id=$1', [noteId]);
        if (used.rows.length >= MAX_IMAGES) {
          throw new AttachmentError('ATTACHMENT_LIMIT', 409);
        }
        return { imageId, stored: false };
      }
      if (image.uploader_id !== userId) {
        continue;
      }
      if (image.state === 'reserved') {
        throw new AttachmentError('ATTACHMENT_TEMPORARY', 503);
      }
      if (image.state === 'pending' && image.pending_expires_at > attachmentRepository().now()) {
        return { imageId, stored: true };
      }
    }
    throw new ConflictError('No se pudo guardar la imagen', 'IMPORT_IMAGE_FAILED');
  });

/** Apunta la imagen a la vez que la pone: nunca queda lo uno sin lo otro. */
export const placeImage = (spot: Spot, imageId: string) =>
  attachmentRepository().tx(async (c): Promise<Placed> => {
    const before = await look(c, spot);
    if (before) {
      return before;
    }
    const { userId, importId, noteId } = spot;
    await attachmentRepository().addLocked(c, userId, { kind: 'personal', id: noteId }, imageId);
    await c.query(
      'UPDATE import_notes SET images=array_append(images,$3) WHERE import_id=$1 AND note_id=$2',
      [importId, noteId, imageId]
    );
    return 'attached';
  });

export async function reserveImage({ userId, noteId }: Spot, imageId: string) {
  try {
    return await attachmentRepository().reserve(userId, { kind: 'personal', id: noteId }, imageId);
  } catch (error) {
    throw (error as { code?: unknown }).code === '23505'
      ? new ConflictError('No se pudo guardar la imagen', 'IMPORT_IMAGE_FAILED')
      : error;
  }
}
