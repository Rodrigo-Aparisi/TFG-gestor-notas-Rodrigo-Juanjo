import toast from 'react-hot-toast';
import { noteService } from './api';
import { tokenStore } from './tokenStore';
import { undoToast } from './undoToast';

const listeners = new Set<() => void>();
/** Avisa a la pantalla montada de que han vuelto notas de la papelera. */
export function onNotesRestored(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const UNDO_TOAST = 'undo-trash';
export const dismissUndo = () => toast.remove(UNDO_TOAST);

export function undoTrash(ids: string[]) {
  const epoch = tokenStore.epoch();
  undoToast({
    id: UNDO_TOAST,
    text: ids.length === 1 ? 'Nota movida a la papelera' : 'Notas movidas a la papelera',
    undo: async () => {
      await Promise.all(ids.map(id => noteService.restoreNote(id)));
      if (epoch !== tokenStore.epoch()) return;
      toast.success(ids.length === 1 ? 'Nota recuperada' : 'Notas recuperadas');
    },
    failed: 'Error al restaurar la nota',
    after: () => listeners.forEach(listener => listener()),
  });
}
