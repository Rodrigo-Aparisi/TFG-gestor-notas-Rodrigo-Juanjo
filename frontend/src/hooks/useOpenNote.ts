import { useCallback, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { newNoteId } from '../services/draftStore';

const withNote = (search: string, id: string | null) => {
  const params = new URLSearchParams(search);
  if (id === null) params.delete('note');
  else params.set('note', id);
  const text = params.toString();
  return text && `?${text}`;
};

interface NoteState {
  /** Se abrió desde esta página: cerrarla es volver atrás. */
  openedNote?: boolean;
  /** Cuántas notas se han ido abriendo por sus enlaces desde ella. */
  followed?: number;
}

/** Abre una nota propia desde otra página. */
export function useOpenOwnNote() {
  const navigate = useNavigate();
  return useCallback((id: string) => navigate(`/notes?note=${id}`), [navigate]);
}

/**
 * La nota abierta está en la dirección (`?note=`): "atrás" la cierra, recargar la mantiene y se
 * puede enlazar.
 */
export function useOpenNote() {
  const location = useLocation();
  const navigate = useNavigate();
  // Al cerrar se pasa un instante por la primera de las notas enlazadas: no llega a abrirse.
  const leaving = useRef(false);
  const id = leaving.current ? null : new URLSearchParams(location.search).get('note');
  const now = useRef({ location, id });
  now.current = { location, id };
  const closed = useRef<string | null>(null);
  useEffect(() => {
    closed.current = null;
    if (!leaving.current) return;
    leaving.current = false;
    const { location: at } = now.current;
    navigate({ pathname: at.pathname, search: withNote(at.search, null) }, { replace: true });
  }, [location.key, navigate]);
  // Una nota recién creada cambia de id con el editor abierto: su clave no, para no perder el foco.
  const alias = useRef<{ id: string; key: string } | null>(null);

  const open = useCallback(
    (next: string) => {
      const { location: at, id: opened } = now.current;
      navigate(
        { pathname: at.pathname, search: withNote(at.search, next) },
        opened === null
          ? { state: { openedNote: true } }
          : { replace: true, state: at.state as unknown }
      );
    },
    [navigate]
  );
  /** Abre la nota de un enlace: "atrás" vuelve a la que lo tenía, y cerrar las cierra todas. */
  const follow = useCallback(
    (next: string) => {
      const { location: at, id: opened } = now.current;
      if (opened === null) return open(next);
      if (opened === next || closed.current === at.key) return;
      const state = at.state as NoteState | null;
      navigate(
        { pathname: at.pathname, search: withNote(at.search, next) },
        { state: { ...state, followed: (state?.followed ?? 0) + 1 } }
      );
    },
    [navigate, open]
  );
  const create = useCallback(() => open(newNoteId()), [open]);
  const close = useCallback(() => {
    const { location: at, id: opened } = now.current;
    // "Atrás" tarda un instante: un segundo cierre mientras tanto saldría de la página.
    if (opened === null || closed.current === at.key) return;
    closed.current = at.key;
    const { openedNote, followed = 0 } = (at.state as NoteState | null) ?? {};
    if (openedNote) navigate(-1 - followed);
    else if (followed) {
      // La primera se abrió por su dirección: se vuelve a ella y se quita, o "atrás" las reabriría.
      leaving.current = true;
      navigate(-followed);
    } else
      navigate({ pathname: at.pathname, search: withNote(at.search, null) }, { replace: true });
  }, [navigate]);
  const rename = useCallback(
    (from: string, to: string) => {
      // Cambiar la dirección mientras se cierra anularía el "atrás" y la nota seguiría abierta.
      if (now.current.id !== from || closed.current === now.current.location.key) return;
      alias.current = { id: to, key: from };
      open(to);
    },
    [open]
  );

  return {
    id,
    key: alias.current && alias.current.id === id ? alias.current.key : id,
    open,
    follow,
    create,
    close,
    rename,
  };
}
export type OpenNote = ReturnType<typeof useOpenNote>;
