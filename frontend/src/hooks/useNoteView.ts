import { useCallback, useState, useSyncExternalStore } from 'react';

export type NoteView = 'board' | 'list';
const KEY = 'notesView';

const saved = (): NoteView => {
  try {
    return localStorage.getItem(KEY) === 'list' ? 'list' : 'board';
  } catch {
    return 'board';
  }
};

/** Tablero o lista. Cada aparato recuerda la suya. */
export function useNoteView(): [NoteView, (view: NoteView) => void] {
  const [view, setView] = useState(saved);
  const choose = useCallback((next: NoteView) => {
    setView(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* La vista elegida sigue activa en esta página. */
    }
  }, []);
  return [view, choose];
}

const WIDE = '(min-width: 1024px)';
const watchWidth = (changed: () => void) => {
  const query = window.matchMedia?.(WIDE);
  query?.addEventListener?.('change', changed);
  return () => query?.removeEventListener?.('change', changed);
};
const isWide = () => !!window.matchMedia?.(WIDE)?.matches;

/** Cabe la nota abierta al lado de la lista. */
export const useRoomForPanel = () => useSyncExternalStore(watchWidth, isWide);
