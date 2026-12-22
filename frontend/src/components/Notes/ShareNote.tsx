import NotePermissions from './NotePermissions';
import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { noteService } from '../../services/api';
import { useRecipientSelection } from '../../hooks/useRecipientSelection';
import { getRequestErrorMessage } from '../../utils/errorMessages';
interface ShareNoteProps {
  noteId: string;
}
const ShareNote: React.FC<ShareNoteProps> = ({ noteId }) => {
  const recipient = useRecipientSelection(undefined, noteId);
  const [permissionRevision, setPermissionRevision] = useState(0);
  const [isSharing, setIsSharing] = useState(false);
  const [includeImages, setIncludeImages] = useState(true);
  const [canEdit, setCanEdit] = useState(false);
  // El panel se abre al pie de la tarjeta, que puede quedar fuera de la vista
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panelRef.current?.scrollIntoView?.({ block: 'center' });
  }, []);
  const share = async () => {
    if (!recipient.selected || isSharing) return;
    const id = recipient.selected.id;
    setIsSharing(true);
    try {
      await noteService.shareNote(noteId, id, { includeImages, canEdit });
      setPermissionRevision(n => n + 1);
      toast.success('Nota compartida exitosamente');
      recipient.reset();
    } catch (error) {
      toast.error(getRequestErrorMessage(error, 'Error al compartir la nota'));
    } finally {
      setIsSharing(false);
    }
  };
  return (
    <div className="share-note-container" ref={panelRef}>
      <label>
        Nombre de usuario
        <input
          value={recipient.text}
          onChange={e => recipient.change(e.target.value)}
          autoComplete="off"
          disabled={isSharing}
        />
      </label>
      {recipient.candidate && (
        <button type="button" className="share-secondary" onClick={recipient.select}>
          Seleccionar {recipient.candidate.username}
        </button>
      )}
      {recipient.selected && <p role="status">Destinatario: {recipient.selected.username}</p>}
      {recipient.notFound && (
        <p role="status">No hay nadie más con ese nombre. Escríbelo completo.</p>
      )}
      {recipient.error && <p role="alert">{recipient.error}</p>}
      <div className="share-options">
        <label>
          <input
            type="checkbox"
            checked={includeImages}
            onChange={e => setIncludeImages(e.target.checked)}
          />
          Compartir imágenes
        </label>
        <label>
          <input type="checkbox" checked={canEdit} onChange={e => setCanEdit(e.target.checked)} />
          Permitir edición
        </label>
        <button
          className="share-button btn-primary"
          onClick={share}
          disabled={isSharing || !recipient.selected}
        >
          {isSharing ? 'Compartiendo...' : 'Compartir'}
        </button>
      </div>
      <NotePermissions key={noteId} noteId={noteId} revision={permissionRevision} />
    </div>
  );
};
export default ShareNote;
