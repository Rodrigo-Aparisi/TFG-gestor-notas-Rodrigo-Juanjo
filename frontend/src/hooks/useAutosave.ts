import { useCallback, useEffect, useRef } from 'react';
import { CloseNote, DraftNote } from '../services/draftStore';
import { NoteDrafts } from './useNoteDrafts';

const AUTOSAVE_MS = 800;

/**
 * Guardar solo mientras se escribe, y al irse guardar lo que quede. Lo comparten el editor y las
 * pantallas de captura.
 */
export function useAutosave<T extends DraftNote>(
  note: T,
  drafts: NoteDrafts<T>,
  /** Qué hacer con una nota nueva que se cierra vacía. */
  closing: CloseNote,
  readOnly = false
) {
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const latest = useRef({ note, drafts, closing, readOnly });
  latest.current = { note, drafts, closing, readOnly };

  const save = useCallback(async () => {
    clearTimeout(timer.current);
    const now = latest.current;
    if (!now.readOnly) await now.drafts.commit(now.note);
  }, []);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      const now = latest.current;
      if (!now.readOnly) void now.drafts.close(now.note, now.closing);
    },
    []
  );
  // En un teléfono, la app que pasa a segundo plano puede no volver: no se espera para guardar.
  useEffect(() => {
    const leaving = () => void save();
    const hidden = () => {
      if (document.visibilityState === 'hidden') leaving();
    };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', leaving);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', leaving);
    };
  }, [save]);
  const change = (field: 'title' | 'content', value: string) => {
    drafts.setField(note, field, value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), AUTOSAVE_MS);
  };
  return { save, change };
}
