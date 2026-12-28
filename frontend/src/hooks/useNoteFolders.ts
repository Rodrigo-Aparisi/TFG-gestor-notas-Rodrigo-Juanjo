import { useEffect, useReducer, useRef } from 'react';
import toast from 'react-hot-toast';
import { ActionMenuItem } from '../components/ActionMenu';
import { isNewNoteId } from '../services/draftStore';
import { phone } from '../services/offline/phone';
import { Group, Note } from '../types';
import { choosableFolders } from '../utils/folders';

/**
 * En qué carpeta entrará cada nota que aún no se ha creado. Está fuera de la página porque el
 * primer guardado puede terminar cuando ya se ha salido de ella.
 */
const waiting = new Map<string, string>();
/** Dónde entrará una nota que se va a empezar; `null`, en ninguna. */
export const startIn = (newId: string, folder: string | null) => {
  waiting.set(newId, folder ?? 'main');
};
/** La bandeja no es una carpeta: la nota se crea ya marcada, con `waitingInbox`. */
export const INBOX = 'inbox';
export const waitingFolder = (newId: string): string | undefined => {
  const folder = waiting.get(newId);
  return folder === 'main' || folder === INBOX ? undefined : folder;
};
/** Si esa nota tiene que nacer en la bandeja. */
export const waitingInbox = (newId: string) => waiting.get(newId) === INBOX || undefined;
/** La carpeta en la que entrará al subir una nota creada en este teléfono. */
export const queuedFolder = (noteId: string) => phone.state().store?.entry(noteId)?.folder;

interface Options {
  /** La nota abierta y la carpeta que dice la dirección. */
  openId: string | null;
  folderId: string | null;
  groups: Group[];
  add: (groupId: string, noteId: string) => Promise<boolean>;
  remove: (groupId: string, noteId: string) => Promise<boolean>;
  onNewFolder: (noteId: string) => void;
}

/** Las carpetas de una nota: en cuáles está, cambiarlas, y en cuál entra una recién creada. */
export function useNoteFolders({ openId, folderId, groups, add, remove, onNewFolder }: Options) {
  const [, refresh] = useReducer((times: number) => times + 1, 0);
  const latest = useRef({ groups, add });
  latest.current = { groups, add };
  const busy = useRef(new Set<string>());

  // Cuenta la carpeta donde se empezó, aunque se cambie de carpeta mientras se escribe.
  useEffect(() => {
    if (!openId || !isNewNoteId(openId) || waiting.has(openId)) return;
    waiting.set(openId, folderId ?? 'main');
    refresh();
  }, [openId, folderId]);

  const nameOf = (id: string) => latest.current.groups.find(group => group.id === id)?.name;

  /**
   * La nota ya está guardada: si no entra en su carpeta, se dice y no se pierde nada. `queued`:
   * está en la cola del teléfono, que la pondrá en su carpeta al subirla.
   */
  const placeCreated = async (newId: string, note: Note, queued = false) => {
    const folder = waiting.get(newId);
    if (!folder || folder === 'main') return;
    const placed = queued || folder === INBOX || (await latest.current.add(folder, note.id));
    waiting.delete(newId);
    refresh();
    if (placed) return;
    const name = nameOf(folder);
    toast.error(
      `La nota se ha guardado, pero no ha entrado en la carpeta${name ? ` ${name}` : ''}`
    );
  };

  const toggle = async (group: Group, noteId: string, inside: boolean) => {
    const change = `${group.id}:${noteId}`;
    if (busy.current.has(change)) return;
    busy.current.add(change);
    const done = await (inside ? remove : add)(group.id, noteId);
    busy.current.delete(change);
    if (done) return;
    toast.error(
      inside
        ? `No se pudo quitar la nota de la carpeta ${group.name}`
        : `No se pudo poner la nota en la carpeta ${group.name}`
    );
  };

  const folders = groups.filter(group => !group.isDefault);
  return {
    placeCreated,
    /** `editorKey` es el id con el que nació: sirve hasta que entra en su carpeta. */
    namesFor: (noteId: string, editorKey: string) =>
      folders
        .filter(
          group =>
            group.noteIds.includes(noteId) ||
            waiting.get(editorKey) === group.id ||
            queuedFolder(noteId) === group.id
        )
        .map(group => group.name),
    menuFor: (noteId: string): ActionMenuItem[] => [
      // En Diario solo entran las notas del día, y las pone el servidor.
      ...choosableFolders(groups).map(group => {
        const inside = group.noteIds.includes(noteId);
        return {
          label: group.name,
          checked: inside,
          onSelect: () => void toggle(group, noteId, inside),
        };
      }),
      { label: 'Nueva carpeta', onSelect: () => onNewFolder(noteId) },
    ],
  };
}
