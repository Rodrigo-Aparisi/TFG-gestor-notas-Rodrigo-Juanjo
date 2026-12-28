import type { NoteBirth } from '../types';
import { push } from './push';

/**
 * Lo que llevará cada nota que aún no se ha creado, además de su texto: el día del que es o su
 * recordatorio. Está fuera de la página porque el primer guardado puede terminar cuando ya se ha
 * salido de ella.
 */
const births = new Map<string, NoteBirth>();
/** El id de la nota aparte de cada borrador cuyo id ya estaba ocupado: repetir el alta no hace otra. */
const apart = new Map<string, string>();
const diaryListeners = new Set<() => void>();

export const newNote = {
  /** `newId`: el id de borrador con el que se está escribiendo. */
  starts(newId: string, birth: NoteBirth) {
    births.set(newId, birth);
  },
  birth: (newId: string): NoteBirth | undefined => births.get(newId),
  /** El id de la nota aparte en la que va el borrador, si el suyo ya estaba ocupado. */
  apartId: (newId: string): string | undefined => apart.get(newId),
  setApart(newId: string): string {
    const id = crypto.randomUUID();
    apart.set(newId, id);
    return id;
  },
  created(newId: string) {
    births.delete(newId);
    apart.delete(newId);
  },
  /** Una nota ya está en la cuenta con lo que llevaba. */
  arrived({ diaryDay, reminder }: NoteBirth) {
    if (reminder) push.remindersChanged();
    if (diaryDay) diaryListeners.forEach(listener => listener());
  },
  /** La primera nota del día crea la carpeta Diario en la cuenta. */
  onDiaryNote(listener: () => void) {
    diaryListeners.add(listener);
    return () => {
      diaryListeners.delete(listener);
    };
  },
};
