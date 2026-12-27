import { useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { isNativeApp } from '../../services/nativeApp';
import { shared } from '../../services/shared';
import { notesRestored } from '../../services/undoTrash';

/** En el iPhone, lo que se quedó a medias al compartir no se recupera hasta pasado un minuto. */
const HALF_SAVED = 65_000;

/**
 * Pasa a la bandeja lo compartido que se quedó esperando: al abrir la app o volver a ella, al
 * volver la conexión y al salir de la pantalla de compartir.
 */
export function SharedNotices() {
  const { user, loading } = useAuth();
  const account = loading ? undefined : user?.id;
  const arriving = useLocation().pathname === '/capture';
  // Una detrás de otra: dos a la vez contarían lo mismo dos veces.
  const job = useRef(Promise.resolve());

  useEffect(() => {
    if (!account) return;
    let current = true;
    const drain = async () => {
      if (!current) return;
      const saved = await shared.drain(account).catch(() => 0);
      if (!saved || !current) return;
      toast.success(
        saved === 1
          ? '1 captura guardada en la bandeja'
          : `${saved} capturas guardadas en la bandeja`
      );
      notesRestored();
    };
    const run = () => {
      job.current = job.current.then(drain);
    };
    let later: number | undefined;
    const open = () => {
      run();
      if (!isNativeApp()) return;
      window.clearTimeout(later);
      later = window.setTimeout(run, HALF_SAVED);
    };
    // En el iPhone se comparte desde otra app, sin salir de aquí ni pasar por `/capture`.
    const back = () => {
      if (document.visibilityState === 'visible') open();
    };
    open();
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', back);
    return () => {
      current = false;
      window.clearTimeout(later);
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', back);
    };
  }, [account, arriving]);
  return null;
}
