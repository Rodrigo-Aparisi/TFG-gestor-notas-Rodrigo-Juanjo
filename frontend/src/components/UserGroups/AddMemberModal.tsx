import { useLayerFocus } from '../../hooks/useUIEffects';
import React, { useState, useRef } from 'react';
import { useRecipientSelection } from '../../hooks/useRecipientSelection';
interface AddMemberModalProps {
  onClose: () => void;
  onAddMember: (recipientUserId: string) => void | boolean | Promise<void | boolean>;
  groupId?: string;
}
const AddMemberModal: React.FC<AddMemberModalProps> = ({ onClose, onAddMember, groupId }) => {
  const recipient = useRecipientSelection(groupId);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const modalRef = useRef<HTMLDivElement>(null);
  const firstInputRef = useRef<HTMLInputElement>(null);
  useLayerFocus(modalRef, true, onClose);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipient.selected || isSubmitting) return;
    const id = recipient.selected.id;
    setIsSubmitting(true);
    setError('');
    try {
      const success = await onAddMember(id);
      if (success === false) setError('No se pudo enviar la invitación.');
      else recipient.reset();
    } catch {
      setError('No se pudo enviar la invitación.');
    } finally {
      setIsSubmitting(false);
    }
  };
  return (
    <div className="modal-overlay">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-member-modal-title"
        ref={modalRef}
        tabIndex={-1}
      >
        <div className="modal-header">
          <h2 id="add-member-modal-title">Invitar miembro</h2>
          <button className="close-modal-btn" aria-label="Cerrar" onClick={onClose}>
            &times;
          </button>
        </div>
        <form onSubmit={submit}>
          <div className="form-group">
            <label htmlFor="member-username">Nombre de usuario</label>
            <div className="autocomplete-container">
              <input
                ref={firstInputRef}
                data-autofocus
                id="member-username"
                value={recipient.text}
                onChange={e => {
                  recipient.change(e.target.value);
                  setError('');
                }}
                autoComplete="off"
                disabled={isSubmitting}
              />
              {recipient.candidate && (
                <div className="user-suggestions">
                  <button type="button" className="suggestion-item" onClick={recipient.select}>
                    <div className="suggestion-content">
                      <div className="suggestion-info">
                        <div className="suggestion-username">
                          Seleccionar {recipient.candidate.username}
                        </div>
                      </div>
                    </div>
                  </button>
                </div>
              )}
            </div>
          </div>
          {recipient.selected && <p role="status">Destinatario: {recipient.selected.username}</p>}
          {recipient.notFound && (
            <p role="status">No hay nadie con ese nombre fuera del grupo. Escríbelo completo.</p>
          )}
          <p>
            La invitación caduca a los siete días. El acceso comienza cuando el destinatario la
            acepta.
          </p>

          {(error || recipient.error) && <p role="alert">{error || recipient.error}</p>}
          <div className="modal-actions">
            <button type="button" className="cancel-btn" onClick={onClose} disabled={isSubmitting}>
              Cancelar
            </button>
            <button
              type="submit"
              className="add-btn btn-primary"
              disabled={isSubmitting || !recipient.selected}
            >
              {isSubmitting ? 'Enviando...' : 'Enviar invitación'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
export default AddMemberModal;
