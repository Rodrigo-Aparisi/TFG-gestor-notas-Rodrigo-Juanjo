import { useEffect, useRef } from 'react';

const EVERY = 30_000;

/**
 * Llama a `again` al volver a la ventana y cada poco mientras está a la vista, para traer lo que se
 * ha cambiado en otros aparatos. Con la ventana tapada no pide nada.
 */
export function useKeepFresh(again: () => void) {
  const latest = useRef(again);
  useEffect(() => {
    latest.current = again;
  });
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === 'visible') latest.current();
    };
    const timer = window.setInterval(look, EVERY);
    // Cambiar de programa solo da `focus`; cambiar de pestaña, `visibilitychange`.
    window.addEventListener('focus', look);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', look);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);
}
