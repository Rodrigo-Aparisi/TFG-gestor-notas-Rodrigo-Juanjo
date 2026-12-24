import toast from 'react-hot-toast';
import { confirmDialog } from '../../utils/confirmDialog';
import { draftStore } from '../draftStore';
import { newNote } from '../newNote';
import { tokenStore } from '../tokenStore';
import { UNDO_TOAST } from '../undoTrash';
import { phone, phoneEvents } from './phone';

/** Lo que se ve en la app de lo que descubre la subida, esté abierta la página que esté. */

export const sharedTrash = (count: number) => ({
  title: 'Mover a la papelera',
  message:
    count === 1
      ? 'Esta nota está compartida: quien la recibe dejará de verla. ¿Moverla a la papelera?'
      : 'Hay notas compartidas: quien las recibe dejará de verlas. ¿Moverlas a la papelera?',
  confirmText: 'Mover a la papelera',
  danger: true,
});

const placedListeners = new Set<(id: string, folder: string) => void>();
/** Una nota creada desde la copia del teléfono ya está en su carpeta. */
export function onNotePlaced(listener: (id: string, folder: string) => void) {
  placedListeners.add(listener);
  return () => {
    placedListeners.delete(listener);
  };
}

// Llegan de una en una, pero se pregunta una vez por todas las que se tiraron juntas.
const shared = new Set<string>();
let asking: ReturnType<typeof setTimeout> | undefined;
async function askShared() {
  const ids = Array.from(shared);
  shared.clear();
  const { store, sync } = phone.state();
  const epoch = tokenStore.epoch();
  if (!store || !ids.length) return;
  toast.dismiss(UNDO_TOAST);
  // Ya han vuelto a la lista: si se dice que no, no hay nada que deshacer.
  if (!(await confirmDialog(sharedTrash(ids.length)))) return;
  if (epoch !== tokenStore.epoch() || !store.isOpen) return;
  await store.trash(ids, true);
  void sync?.request();
}

phoneEvents.moved = (id, newId) => draftStore.moved(id, newId);
phoneEvents.shared = id => {
  shared.add(id);
  clearTimeout(asking);
  asking = setTimeout(() => void askShared(), 300);
};
phoneEvents.folderFailed = () => {
  toast.error('La nota se ha guardado, pero no ha entrado en la carpeta');
};
phoneEvents.placed = (id, folder) => placedListeners.forEach(listener => listener(id, folder));
phoneEvents.born = birth => newNote.arrived(birth);
phoneEvents.inUse = id => {
  const key = `notes:${id}`;
  return draftStore.isCardMounted(key) || draftStore.pending().some(entry => entry.key === key);
};
