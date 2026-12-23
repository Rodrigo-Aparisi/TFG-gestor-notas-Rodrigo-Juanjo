import toast from 'react-hot-toast';
import { noteService } from './api';
import { isSessionClosedError, tokenStore } from './tokenStore';
import { getFriendlyErrorMessage } from '../utils/errorMessages';

const listeners = new Set<() => void>();
/** Avisa a la pantalla montada de que han vuelto notas de la papelera. */
export function onNotesRestored(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const UNDO_TOAST = 'undo-trash';
/** Al cambiar la sesión, "Deshacer" ya no puede referirse a la cuenta que está dentro. */
export const dismissUndo = () => toast.remove(UNDO_TOAST);
tokenStore.subscribeClose(dismissUndo);

export function undoTrash(ids: string[]) {
  const epoch = tokenStore.epoch();
  const undo = async () => {
    toast.dismiss(UNDO_TOAST);
    if (epoch !== tokenStore.epoch()) return;
    try {
      await Promise.all(ids.map(id => noteService.restoreNote(id)));
      if (epoch !== tokenStore.epoch()) return;
      toast.success(ids.length === 1 ? 'Nota recuperada' : 'Notas recuperadas');
    } catch (error) {
      if (isSessionClosedError(error) || epoch !== tokenStore.epoch()) return;
      toast.error(getFriendlyErrorMessage(error, 'Error al restaurar la nota'));
    }
    listeners.forEach(listener => listener());
  };
  toast(
    <span className="undo-toast">
      {ids.length === 1 ? 'Nota movida a la papelera' : 'Notas movidas a la papelera'}
      <button type="button" onClick={() => void undo()}>
        Deshacer
      </button>
    </span>,
    { id: UNDO_TOAST, duration: 8000, style: { maxWidth: 'min(26rem, calc(100vw - 1rem))' } }
  );
}
