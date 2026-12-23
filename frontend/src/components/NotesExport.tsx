import { useEffect, useRef, useState } from 'react';
import { ExportSummary, notesExport } from '../services/notesExport';
import { sessionVersion } from '../services/sessionLifecycle';
import { isSessionClosedError, tokenStore } from '../services/tokenStore';
import { getRequestErrorMessage } from '../utils/errorMessages';

const count = (n: number, one: string, many: string) =>
  `${n.toLocaleString('es-ES')} ${n === 1 ? one : many}`;

const size = (bytes: number) =>
  bytes < 1_000_000
    ? 'menos de 1 MB'
    : `${(bytes / 1_000_000).toLocaleString('es-ES', { maximumFractionDigits: 0 })} MB`;

const started = ({ notes, imageCount, imageBytes }: ExportSummary) =>
  `La descarga ha empezado: ${count(notes, 'nota', 'notas')}` +
  (imageCount ? ` y ${count(imageCount, 'imagen', 'imágenes')} (${size(imageBytes)}).` : '.');

/** Descarga todas las notas en un ZIP de archivos Markdown. */
export function NotesExport() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const start = async () => {
    const epoch = tokenStore.epoch();
    const version = sessionVersion();
    // Quien sale de aquí o cambia de cuenta mientras se prepara ya no espera un archivo.
    const current = () =>
      live.current && epoch === tokenStore.epoch() && version === sessionVersion();
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const summary = await notesExport.prepare();
      if (!current()) return;
      notesExport.download();
      setMessage(started(summary));
    } catch (e) {
      if (!current() || isSessionClosedError(e)) return;
      setError(getRequestErrorMessage(e, 'No se ha podido preparar la descarga.'));
    } finally {
      if (live.current) setBusy(false);
    }
  };

  return (
    <>
      <h3>Tus notas</h3>
      <p className="notes-export-text">
        Un ZIP con todas tus notas en Markdown, sus imágenes y tus recordatorios. También lleva las
        notas que otros comparten contigo y las de la papelera. Se abre con Obsidian o con cualquier
        editor de texto.
      </p>
      <button type="button" className="notes-export-button" disabled={busy} onClick={start}>
        {busy ? 'Preparando...' : 'Descargar todas mis notas'}
      </button>
      <p className="notes-export-status" role="status">
        {message}
      </p>
      {error && (
        <p className="notes-export-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
