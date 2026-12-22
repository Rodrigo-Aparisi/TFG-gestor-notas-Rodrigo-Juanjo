import NotePermissions from './NotePermissions';
import Dialog from '../Dialog';
import React, { useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { noteService } from '../../services/api';
import { useRecipientSelection } from '../../hooks/useRecipientSelection';
import { getRequestErrorMessage } from '../../utils/errorMessages';
import { confirmDialog } from '../../utils/confirmDialog';
import { tokenStore } from '../../services/tokenStore';
interface ShareNoteProps {
  noteId: string;
  onClose: () => void;
}
const ShareNote: React.FC<ShareNoteProps> = ({ noteId, onClose }) => {
  const recipient = useRecipientSelection(undefined, noteId);
  const [permissionRevision, setPermissionRevision] = useState(0);
  const [isSharing, setIsSharing] = useState(false);
  const [includeImages, setIncludeImages] = useState(true);
  const [canEdit, setCanEdit] = useState(false);
  const written = useRef(recipient.text);
  written.current = recipient.text;
  const close = async () => {
    if (isSharing) return;
    const epoch = tokenStore.epoch();
    const asked = recipient.text;
    if (
      asked.trim() &&
      !(await confirmDialog({
        title: 'Cerrar sin compartir',
        message: '¿Cerrar sin compartir la nota? Se perderá lo que has escrito.',
        confirmText: 'Cerrar sin compartir',
        danger: true,
      }))
    )
      return;
    if (written.current !== asked || epoch !== tokenStore.epoch()) return;
    onClose();
  };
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
    <Dialog
      title="Compartir nota"
      onClose={() => void close()}
      returnFocus={() =>
        // La tarjeta se monta de nuevo si la nota cambia de columna
        document.querySelector<HTMLElement>(
          `.note-card[data-note-id="${noteId}"] button[title="Compartir nota"]`
        )
      }
    >
      <div className="share-note-container">
        <label>
          Nombre de usuario
          <input
            value={recipient.text}
            onChange={e => recipient.change(e.target.value)}
            autoComplete="off"
            data-autofocus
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
    </Dialog>
  );
};
export default ShareNote;
