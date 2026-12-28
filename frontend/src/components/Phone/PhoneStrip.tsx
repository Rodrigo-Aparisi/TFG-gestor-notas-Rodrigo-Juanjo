import React, { useState, useSyncExternalStore } from 'react';
import { FaArrowUp, FaExclamationTriangle, FaMobileAlt } from 'react-icons/fa';
import { usePhone } from '../../hooks/usePhone';
import { useOpenOwnNote } from '../../hooks/useOpenNote';
import { appShell } from '../../services/offline/appShell';
import { QueueDialog } from './QueueDialog';
import { changes, isClash, LOCKED, moment, useSlow } from './uploads';
import '../../styles/phone.css';

interface Strip {
  Icon: typeof FaMobileAlt;
  title: string;
  detail?: string;
  action: string;
  alert?: boolean;
  onPress?: () => void;
}

/** Encima de las notas: sin conexión, subiendo o algo que decidir. Nada si todo está al día. */
export function PhoneStrip() {
  const { mode, store, progress } = usePhone();
  const openNote = useOpenOwnNote();
  const newVersion = useSyncExternalStore(appShell.subscribe, appShell.waiting);
  const [queue, setQueue] = useState(false);
  const entries = store?.pending() ?? [];
  const clashes = entries.filter(isClash);
  const rejected = entries.filter(entry => entry.error && !isClash(entry));
  const online = !!progress?.reachable;
  const uploading = useSlow(online && entries.length > 0);
  if (mode !== 'on' || !store) return null;

  const strip = (): Strip | undefined => {
    if (!online)
      return {
        Icon: FaMobileAlt,
        title: progress?.locked ? LOCKED : 'Sin conexión',
        detail: entries.length
          ? `${changes(entries.length)} por subir`
          : store.pulledAt
            ? `Tus notas, como estaban ${moment(store.pulledAt)}`
            : undefined,
        action: 'Ver',
      };
    if (clashes.length)
      return {
        Icon: FaExclamationTriangle,
        title:
          clashes.length === 1
            ? 'Una nota cambió en dos sitios'
            : `${clashes.length} notas cambiaron en dos sitios`,
        detail: 'Elige con cuál te quedas',
        action: clashes.length === 1 ? 'Verla' : 'Verlas',
        alert: true,
        onPress: clashes.length === 1 ? () => openNote(clashes[0].id) : undefined,
      };
    const left = entries.length - rejected.length;
    if (left && uploading)
      return { Icon: FaArrowUp, title: `Subiendo ${changes(left)}`, action: 'Ver' };
    if (rejected.length)
      return {
        Icon: FaExclamationTriangle,
        title:
          rejected.length === 1
            ? 'Una nota no se ha podido subir'
            : `${rejected.length} notas no se han podido subir`,
        detail: 'Sigue guardado en este dispositivo',
        action: 'Ver',
        alert: true,
      };
    return undefined;
  };
  const now = strip();

  return (
    <>
      <div role="status">
        {now && (
          <button
            type="button"
            className={`phone-strip${now.alert ? ' phone-strip-alert' : ''}`}
            onClick={now.onPress ?? (() => setQueue(true))}
          >
            <now.Icon aria-hidden="true" />
            <span>
              {now.title}
              {now.detail && <small>{now.detail}</small>}
            </span>
            <b>{now.action}</b>
          </button>
        )}
      </div>
      {newVersion && (
        <div className="phone-strip">
          <span>Hay una versión nueva de Olympus</span>
          <button type="button" onClick={() => void appShell.update()}>
            Actualizar
          </button>
        </div>
      )}
      {queue && <QueueDialog onClose={() => setQueue(false)} />}
    </>
  );
}
