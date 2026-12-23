import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { confirmDialog } from '../utils/confirmDialog';

export const NEW_REMINDER = 'nuevo';

const withReminder = (search: string, id: string | null) => {
  const params = new URLSearchParams(search);
  if (id === null) params.delete('reminder');
  else params.set('reminder', id);
  const text = params.toString();
  return text && `?${text}`;
};

/**
 * El recordatorio abierto está en la dirección (`?reminder=`): "atrás" lo cierra y recargar lo
 * mantiene. Con cambios sin guardar pregunta antes, también al ir "atrás".
 */
export function useOpenReminder() {
  const location = useLocation();
  const navigate = useNavigate();
  const asked = new URLSearchParams(location.search).get('reminder');
  const now = useRef({ location, asked });
  now.current = { location, asked };
  const closed = useRef<string | null>(null);
  useEffect(() => {
    closed.current = null;
  }, [location.key]);

  // Lo que se ve abierto: va detrás de la dirección mientras se pregunta por los cambios.
  const [id, setId] = useState(asked);
  const dirty = useRef(false);

  const open = useCallback(
    (next: string) => {
      const { location: at, asked: opened } = now.current;
      navigate(
        { pathname: at.pathname, search: withReminder(at.search, next) },
        opened === null
          ? { state: { openedReminder: true } }
          : { replace: true, state: at.state as unknown }
      );
    },
    [navigate]
  );
  // Llegó abierto desde fuera (un enlace, otra página): se pone debajo la página sin él, para que
  // "atrás" lo cierre aquí mismo, preguntando si hay cambios. Si ya la tiene (se ha vuelto a él, o
  // recargado) se cierra y se abre otra vez: así no queda nada "adelante" que se lleve lo escrito.
  const reopening = useRef(false);
  const settled = useRef(false);
  useEffect(() => {
    if (settled.current) return;
    settled.current = true;
    const { location: at, asked: opened } = now.current;
    const state = at.state as { openedReminder?: boolean } | null;
    if (opened === null) return;
    if (state?.openedReminder) {
      reopening.current = true;
      navigate(-1);
      return;
    }
    navigate(
      { pathname: at.pathname, search: withReminder(at.search, null) },
      { replace: true, state }
    );
    navigate(
      { pathname: at.pathname, search: withReminder(at.search, opened) },
      { state: { openedReminder: true } }
    );
  }, [navigate]);
  /** Cierra sin preguntar: ya está guardado, borrado o descartado. */
  const leave = useCallback(() => {
    dirty.current = false;
    const { location: at, asked: opened } = now.current;
    // "Atrás" tarda un instante: un segundo cierre mientras tanto saldría de la página.
    if (opened === null || closed.current === at.key) return;
    closed.current = at.key;
    if ((at.state as { openedReminder?: boolean } | null)?.openedReminder) navigate(-1);
    else
      navigate({ pathname: at.pathname, search: withReminder(at.search, null) }, { replace: true });
  }, [navigate]);
  const mayLeave = useCallback(
    async () =>
      !dirty.current ||
      (await confirmDialog({
        title: 'Descartar cambios',
        message: '¿Cerrar el recordatorio? Se perderá lo que no has guardado.',
        confirmText: 'Descartar',
        danger: true,
      })),
    []
  );
  const close = useCallback(async () => {
    if (await mayLeave()) leave();
  }, [mayLeave, leave]);

  // Al ir "atrás" con cambios primero vuelve la dirección: navegar cancela cualquier pregunta.
  const returning = useRef(false);
  useEffect(() => {
    if (asked === id) {
      if (returning.current) void close();
      returning.current = false;
    } else if (id !== null && (dirty.current || reopening.current)) {
      returning.current = !reopening.current;
      reopening.current = false;
      open(id);
    } else setId(asked);
  }, [asked, id, open, close]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty.current) event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  return { id, dirty, open, close, leave, mayLeave };
}
export type OpenReminder = ReturnType<typeof useOpenReminder>;
