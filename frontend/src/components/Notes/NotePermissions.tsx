import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { noteService, NotePermission } from '../../services/api';
import { getRequestErrorMessage } from '../../utils/errorMessages';
import { confirmDialog } from '../../utils/confirmDialog';
import { tokenStore } from '../../services/tokenStore';
export default function NotePermissions({
  noteId,
  revision,
}: {
  noteId: string;
  revision: number;
}) {
  const [data, setData] = useState<{ noteId: string; rows: NotePermission[] } | null>(null);
  const [reload, setReload] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const epoch = useRef(0);
  useEffect(() => {
    const version = ++epoch.current,
      c = new AbortController();
    setData(null);
    setBusy(true);
    setError('');
    void noteService
      .listNotePermissions(noteId, c.signal)
      .then(result => {
        if (version === epoch.current && !c.signal.aborted)
          setData({ noteId, rows: result.permissions });
      })
      .catch(error => {
        if (version === epoch.current && !c.signal.aborted)
          setError(getRequestErrorMessage(error, 'No se pudieron cargar los permisos.'));
      })
      .finally(() => {
        if (version === epoch.current && !c.signal.aborted) setBusy(false);
      });
    return () => {
      epoch.current += 1;
      c.abort();
    };
  }, [noteId, revision, reload]);
  const mutate = async (work: () => Promise<unknown>, done: string) => {
    if (busy) return;
    const version = epoch.current;
    setBusy(true);
    setError('');
    try {
      await work();
      toast.success(done);
      if (version === epoch.current) setReload(n => n + 1);
    } catch (error) {
      if (version === epoch.current)
        setError(getRequestErrorMessage(error, 'No se pudieron cambiar los permisos.'));
    } finally {
      if (version === epoch.current) setBusy(false);
    }
  };
  const rows = data?.noteId === noteId ? data.rows : [];
  return (
    <section className="note-permissions" aria-label="Permisos de la nota">
      <h3>Personas con acceso</h3>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Cargando permisos</p>}
      {!busy && data?.noteId === noteId && !rows.length && <p>Sin destinatarios</p>}
      {error && !data && (
        <button type="button" className="share-secondary" onClick={() => setReload(n => n + 1)}>
          Reintentar
        </button>
      )}
      {rows.map(p => (
        <div key={p.recipientUserId} className="permission-row">
          <span>{p.username}</span>
          <label>
            <input
              type="checkbox"
              aria-label={'Permitir edición a ' + p.username}
              checked={p.canEdit}
              disabled={busy}
              onChange={e => {
                const canEdit = e.target.checked;
                void mutate(
                  () => noteService.setNotePermission(noteId, p.recipientUserId, { canEdit }),
                  `Permisos de ${p.username} actualizados`
                );
              }}
            />
            Permitir edición
          </label>
          <label>
            <input
              type="checkbox"
              aria-label={'Compartir imágenes con ' + p.username}
              checked={p.includeImages}
              disabled={busy}
              onChange={e => {
                const includeImages = e.target.checked;
                void mutate(
                  () => noteService.setNotePermission(noteId, p.recipientUserId, { includeImages }),
                  `Permisos de ${p.username} actualizados`
                );
              }}
            />
            Compartir imágenes
          </label>
          <button
            type="button"
            className="share-secondary"
            disabled={busy}
            aria-label={'Revocar acceso de ' + p.username}
            onClick={async () => {
              const session = tokenStore.epoch();
              const version = epoch.current;
              if (
                (await confirmDialog({
                  title: 'Revocar acceso',
                  message: '¿Revocar el acceso a esta nota?',
                  confirmText: 'Revocar acceso',
                  danger: true,
                })) &&
                session === tokenStore.epoch() &&
                version === epoch.current
              )
                void mutate(
                  () => noteService.revokeNotePermission(noteId, p.recipientUserId),
                  `${p.username} ya no tiene acceso a la nota`
                );
            }}
          >
            Revocar
          </button>
        </div>
      ))}
    </section>
  );
}
