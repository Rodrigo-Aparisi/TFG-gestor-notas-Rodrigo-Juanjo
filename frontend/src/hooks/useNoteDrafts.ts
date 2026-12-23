import { useSyncExternalStore } from 'react';
import { CloseNote, draftStore, DraftNote, SaveNote } from '../services/draftStore';

export function useNoteDrafts<T extends DraftNote>(save: SaveNote<T>, scope = 'notes') {
  useSyncExternalStore(draftStore.subscribe, draftStore.snapshot);
  const key = (id: string) => `${scope}:${id}`;
  return {
    keyOf: key,
    /** El id del servidor de una nota recién creada; el mismo id para las demás. */
    idOf: (id: string) => draftStore.resolve(key(id)).slice(scope.length + 1),
    valueOf: (note: T, field: 'title' | 'content') => draftStore.value(note, key(note.id), field),
    setField: (note: T, field: 'title' | 'content', value: string) =>
      draftStore.set(note, key(note.id), field, value),
    commit: (note: T) => draftStore.commit(note, key(note.id), save),
    retry: (note: T) => draftStore.commit(note, key(note.id), save, { retry: true }),
    create: (note: T) => draftStore.create(note, key(note.id), save),
    close: (note: T, options: CloseNote) => draftStore.close(note, key(note.id), save, options),
    state: (id: string) => draftStore.get(key(id))?.state ?? 'idle',
    message: (id: string) => draftStore.get(key(id))?.message ?? '',
    other: (id: string) => draftStore.get(key(id))?.other,
    useMine: (note: T) => draftStore.useMine(note, key(note.id), save),
    takeOther: (note: T) => draftStore.takeOther(key(note.id)),
    discard: (note: T) => draftStore.discard(key(note.id)),
  };
}
export type NoteDrafts<T extends DraftNote> = ReturnType<typeof useNoteDrafts<T>>;
