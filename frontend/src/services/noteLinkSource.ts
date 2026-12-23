import type { Note } from '../types';
import { nameSource, noteTitle } from '../utils/noteTitle';
import { noteService } from './api';
import { NoteName, NoteNames, noteLinks } from './noteLinks';
import { tokenStore } from './tokenStore';

const RETRY_MS = 30_000;
let asking = false;
let failedAt = -Infinity;

const nameOf = (note: Note): NoteName => {
  const source = nameSource(note);
  return { source: JSON.stringify(source), read: links => noteTitle(source, links) };
};
const trashNamesOf = (notes: Note[]): NoteNames =>
  new Map(notes.map(note => [note.id, nameOf(note)]));
const namesOf = (notes: Note[]) => trashNamesOf(notes.filter(note => !note.is_deleted));

/** Las notas propias que hay en la página, para que sus enlaces lleven el nombre al día. */
export const linkNotes = (notes: Note[]) => noteLinks.setOwn(namesOf(notes));

/** Todos los enlaces desconocidos de una página salen de una sola consulta. */
async function consult() {
  if (asking || performance.now() - failedAt < RETRY_MS) return;
  asking = true;
  const epoch = tokenStore.epoch();
  try {
    // Fuera de quien pregunta, que suele estar pintando.
    await Promise.resolve();
    const age = noteLinks.age();
    const [{ notes }, trash] = (await Promise.all([
      noteService.getNotes(),
      noteService.getTrashNotes(),
    ])) as { notes?: Note[] }[];
    asking = false;
    if (epoch === tokenStore.epoch())
      noteLinks.found(namesOf(notes ?? []), trashNamesOf(trash.notes ?? []), age);
  } catch {
    // Sin respuesta, los enlaces se quedan sin nombre: no es motivo para molestar con un aviso.
    asking = false;
    if (epoch === tokenStore.epoch()) failedAt = performance.now();
  }
}
noteLinks.onAsk(() => void consult());
