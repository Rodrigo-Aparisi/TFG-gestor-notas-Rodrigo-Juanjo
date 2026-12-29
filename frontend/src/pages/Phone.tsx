import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { useInstall } from '../components/Phone/Install';
import { PushSettings } from '../components/Phone/PushSettings';
import { QueueDialog } from '../components/Phone/QueueDialog';
import { Switch } from '../components/Phone/Switch';
import { changes } from '../components/Phone/uploads';
import { useAuth } from '../contexts/AuthContext';
import { useLogout } from '../hooks/useLogout';
import { usePhone } from '../hooks/usePhone';
import { appShell } from '../services/offline/appShell';
import { phone } from '../services/offline/phone';
import { isNativeApp } from '../services/nativeApp';
import { clientLogger } from '../utils/clientLogger';
import { confirmDialog } from '../utils/confirmDialog';
import '../styles/phone.css';

const megas = (bytes: number) =>
  `${(bytes / 1_000_000).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;

/** Lo que Olympus guarda en este dispositivo, y cómo quitarlo. */
const Phone: React.FC = () => {
  const { user } = useAuth();
  const logout = useLogout();
  const { mode, store, notes, progress } = usePhone();
  const { installed, install, dialog } = useInstall();
  const [busy, setBusy] = useState(false);
  const [images, setImages] = useState(phone.keepsImages());
  const [queue, setQueue] = useState(false);
  const [space, setSpace] = useState<string>();
  const on = mode === 'on' && !!store;
  const pending = store?.pending().length ?? 0;
  const running = !!progress?.running;

  useEffect(() => {
    if (!store) return setSpace(undefined);
    let live = true;
    void store
      .images()
      .then(sizes => {
        if (!live) return;
        const text = new Blob([JSON.stringify(notes)]).size;
        const total = Array.from(sizes.values()).reduce((sum, size) => sum + size, 0);
        setSpace(`${megas(text)} de texto y ${megas(total)} de imágenes`);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [store, notes, running, images]);

  const keep = async (wanted: boolean) => {
    if (!user) return;
    if (!wanted) {
      if (store?.pending().length) return setQueue(true);
      const accepted = await confirmDialog({
        title: 'Dejar de guardar notas aquí',
        message:
          'Se borra la copia de este dispositivo. En tu cuenta no cambia nada, pero sin conexión no verás tus notas.',
        confirmText: 'Borrar la copia',
        cancelText: 'Seguir guardándolas',
        danger: true,
      });
      if (!accepted) return;
    }
    setBusy(true);
    try {
      if (wanted) {
        if (await phone.enable(user.id)) setImages(phone.keepsImages());
        else toast.error('Este navegador no deja guardar notas aquí');
      } else if (await phone.disable()) await appShell.remove();
      else setQueue(true);
    } catch {
      clientLogger.error('No se pudo cambiar la copia del teléfono');
      toast.error('No se ha podido cambiar. Inténtalo otra vez');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="phone-page">
      <h1>En este dispositivo</h1>
      <div className="phone-group">
        <Switch
          label="Guardar mis notas aquí"
          detail="Para leerlas y escribir sin conexión"
          on={on || mode === 'opening'}
          disabled={busy || mode === 'opening'}
          onChange={wanted => void keep(wanted)}
        />
        {on && (
          <>
            <Switch
              label="Guardar también las imágenes"
              detail="Solo las de las notas que has abierto o cambiado en el último mes"
              on={images}
              onChange={wanted => {
                phone.keepImages(wanted);
                setImages(wanted);
              }}
            />
            <div className="phone-row">
              <span>
                Espacio
                <small>{space ?? 'Calculando...'}</small>
              </span>
            </div>
            <div className="phone-row">
              <span>
                Por subir
                <small>{pending ? changes(pending) : 'Nada. Todo al día'}</small>
              </span>
              {pending > 0 && (
                <button type="button" onClick={() => setQueue(true)}>
                  Ver
                </button>
              )}
            </div>
          </>
        )}
        {/* En la app del iPhone no hay nada que instalar ni que contar de su icono. */}
        {!isNativeApp() && (
          <div className="phone-row">
            <span>
              {installed ? 'Instalada' : 'Sin instalar'}
              <small>
                {installed ? 'Se abre desde su icono' : 'Ahora la usas dentro del navegador'}
              </small>
            </span>
            {!installed && (
              <button type="button" onClick={() => void install()}>
                Instalar
              </button>
            )}
          </div>
        )}
      </div>
      {on && (
        <p className="phone-note">
          Quien pueda desbloquear este dispositivo puede leer lo que se guarda aquí. Al cerrar
          sesión se borra.
        </p>
      )}
      <PushSettings onInstall={() => void install()} />
      <button type="button" className="phone-wide" onClick={() => void logout()}>
        Cerrar sesión
      </button>
      {queue && <QueueDialog onClose={() => setQueue(false)} />}
      {dialog}
    </div>
  );
};

export default Phone;
