import React from 'react';
import { usePhone } from '../../hooks/usePhone';
import { useOpenOwnNote } from '../../hooks/useOpenNote';
import type { Pending } from '../../services/offline/db';
import { REOPEN_APP } from '../../utils/errorMessages';
import { noteTitle } from '../../utils/noteTitle';
import Dialog from '../Dialog';
import { isClash } from './uploads';
import '../../styles/phone.css';

function status(entry: Pending, uploading: boolean): string {
  const what = entry.trash ? 'A la papelera' : entry.create ? 'Nota nueva' : 'Cambiada';
  if (isClash(entry)) return `${what}, cambió en dos sitios`;
  if (entry.error) return `${what}, sin subir: ${entry.error}`;
  return uploading ? `${what}, subiendo` : what;
}

/** Lo que falta por subir, nota a nota. */
export function QueueDialog({ onClose }: { onClose: () => void }) {
  const { store, progress } = usePhone();
  const openNote = useOpenOwnNote();
  const entries = store?.pending() ?? [];
  const waiting = entries.some(entry => !isClash(entry) && !entry.error);

  return (
    <Dialog title={entries.length ? 'Por subir' : 'Todo al día'} onClose={onClose} sheet>
      {!entries.length ? (
        <p>No queda nada por subir.</p>
      ) : progress?.locked ? (
        <p>
          Está guardado en este dispositivo. Subirá cuando el iPhone deje usar tu sesión.{' '}
          {REOPEN_APP}
        </p>
      ) : !progress?.reachable ? (
        <p>
          Está guardado en este dispositivo. Subirá solo al volver la conexión, aunque cierres la
          app antes: basta con volver a abrirla.
        </p>
      ) : (
        waiting && <p>Subiendo en orden.</p>
      )}
      <ul className="queue">
        {entries.map(entry => {
          const row = (
            <>
              <span>{noteTitle(entry)}</span>
              <small className={isClash(entry) || entry.error ? 'queue-alert' : undefined}>
                {status(entry, !!progress?.reachable && progress.uploading === entry.id)}
              </small>
            </>
          );
          return (
            <li key={entry.id}>
              {entry.trash ? (
                <div className="queue-row">{row}</div>
              ) : (
                <button
                  type="button"
                  className="queue-row"
                  onClick={() => {
                    onClose();
                    openNote(entry.id);
                  }}
                >
                  {row}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <button type="button" className="phone-wide" onClick={onClose}>
        Cerrar
      </button>
    </Dialog>
  );
}
