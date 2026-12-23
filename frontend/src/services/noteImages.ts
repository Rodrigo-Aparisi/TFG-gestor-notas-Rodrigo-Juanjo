import type { NoteDrafts } from '../hooks/useNoteDrafts';
import { Attachment, AttachmentTarget, attachments } from './attachments';
import { draftStore, DraftNote, isNewNoteId } from './draftStore';

/** Imágenes ya subidas de notas que aún no existen, por el id provisional de la nota. */
const waiting = new Map<string, string[]>();
export const waitingImages = (id: string) => waiting.get(id) ?? [];
export const imagesSaved = (id: string, saved: string[]) => {
  const left = waitingImages(id).filter(image => !saved.includes(image));
  if (left.length) waiting.set(id, left);
  else waiting.delete(id);
};

/**
 * Sube una imagen a una nota. En una nota nueva la crea con ella, aunque no tenga texto.
 * Devuelve la nota y, si ya existía, sus imágenes; nada si no se pudo crear (el editor lo dice)
 * o si la sesión cambió mientras tanto.
 */
export async function addNoteImage<T extends DraftNote>(
  note: T,
  drafts: NoteDrafts<T>,
  target: (id?: string) => AttachmentTarget,
  file: File
): Promise<{ id: string; items?: Attachment[] } | undefined> {
  const epoch = draftStore.epoch();
  const known = () => {
    const id = drafts.idOf(note.id);
    return isNewNoteId(id) ? undefined : id;
  };
  const image = await attachments.upload(target(known()), file);
  if (epoch !== draftStore.epoch()) return undefined;
  if (known() === undefined) {
    waiting.set(note.id, [...waitingImages(note.id), image.id]);
    const created = await drafts.create(note);
    if (!created || epoch !== draftStore.epoch()) return undefined;
    if (!waitingImages(note.id).includes(image.id)) return { id: created };
    // La nota se estaba creando sin esta imagen.
    imagesSaved(note.id, [image.id]);
  }
  const id = known()!;
  return { id, items: await attachments.add(target(id), image.id) };
}
