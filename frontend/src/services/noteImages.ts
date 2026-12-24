import type { NoteDrafts } from '../hooks/useNoteDrafts';
import { Attachment, AttachmentTarget, attachments } from './attachments';
import { draftStore, DraftNote, isNewNoteId } from './draftStore';

/** Imágenes ya subidas de notas que aún no existen, por el id provisional de la nota. */
const waiting = new Map<string, string[]>();
export const waitingImages = (id: string) => waiting.get(id) ?? [];
/** Notas a las que se está subiendo una imagen ahora mismo. */
const adding = new Set<() => string>();
/** Imágenes que esta pestaña ha puesto en cada nota, sin esperar a que la lista se pinte. */
const added = new Map<string, string[]>();
export const imagesSaved = (id: string, saved: string[], created?: string) => {
  const left = waitingImages(id).filter(image => !saved.includes(image));
  if (left.length) waiting.set(id, left);
  else waiting.delete(id);
  if (created && saved.length) added.set(created, saved);
};
export const imageRemoved = (id: string, image: string) =>
  added.set(
    id,
    (added.get(id) ?? []).filter(other => other !== image)
  );
/** Si una nota tiene o va a tener imágenes: una así no está vacía aunque no tenga texto. */
export const hasNoteImages = (id: string) =>
  waitingImages(id).length > 0 ||
  !!added.get(id)?.length ||
  Array.from(adding).some(noteId => noteId() === id);

/**
 * Sube una imagen a una nota. En una nota nueva la crea con ella, aunque no tenga texto.
 * Devuelve la nota y, si ya existía, sus imágenes; nada si no se pudo crear (el editor lo dice)
 * o si la sesión cambió mientras tanto. `ensure` espera a que la nota esté en el servidor.
 */
export async function addNoteImage<T extends DraftNote>(
  note: T,
  drafts: NoteDrafts<T>,
  target: (id?: string) => AttachmentTarget,
  file: File,
  ensure?: (id: string) => Promise<void>
): Promise<{ id: string; items?: Attachment[] } | undefined> {
  const epoch = draftStore.epoch();
  const known = () => {
    const id = drafts.idOf(note.id);
    return isNewNoteId(id) ? undefined : id;
  };
  const current = () => drafts.idOf(note.id);
  adding.add(current);
  try {
    const before = known();
    if (before) await ensure?.(before);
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
    if (!before) await ensure?.(id);
    const items = await attachments.add(target(id), image.id);
    added.set(
      id,
      items.map(item => item.id)
    );
    return { id, items };
  } finally {
    adding.delete(current);
  }
}
