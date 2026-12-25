import { useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { shared } from '../../services/shared';
import { notesRestored } from '../../services/undoTrash';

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
    // En el iPhone se comparte desde otra app, sin salir de aquí ni pasar por `/capture`.
    const back = () => {
      if (document.visibilityState === 'visible') run();
    };
    run();
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', back);
    return () => {
      current = false;
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', back);
    };
  }, [account, arriving]);
  return null;
}
