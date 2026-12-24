import toast from 'react-hot-toast';
import { noteService } from './api';
import { phone } from './offline/phone';
import { tokenStore } from './tokenStore';
import { undoToast } from './undoToast';

const listeners = new Set<() => void>();
/**
 * Avisa a la pantalla montada de que las notas han cambiado desde fuera de ella: han vuelto de la
 * papelera, o ha terminado algo que empezó en una pantalla que ya no está.
 */
export function onNotesRestored(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const notesRestored = () => listeners.forEach(listener => listener());

export const UNDO_TOAST = 'undo-trash';
export function undoTrash(ids: string[]) {
  const epoch = tokenStore.epoch();
  undoToast({
    id: UNDO_TOAST,
    text: ids.length === 1 ? 'Nota movida a la papelera' : 'Notas movidas a la papelera',
    undo: async () => {
      const { store, sync } = phone.state();
      // Las que el servidor aún no ha tirado se deshacen aquí, también sin conexión.
      const left = store ? await store.untrash(ids) : ids;
      await Promise.all(
        left.map(async id => {
          const response = await noteService.restoreNote(id);
          if (response?.note && store?.isOpen) await store.learn(response.note);
        })
      );
      void sync?.request();
      if (epoch !== tokenStore.epoch()) return;
      toast.success(ids.length === 1 ? 'Nota recuperada' : 'Notas recuperadas');
    },
    failed: 'Error al restaurar la nota',
    after: notesRestored,
  });
}
