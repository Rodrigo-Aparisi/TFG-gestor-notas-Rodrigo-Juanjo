import { PrivateImage } from '../PrivateImage';
import { attachments, attachmentMessage } from '../../services/attachments';
import { confirmDiscard } from '../../utils/confirmDiscard';
import { useCloseEmptyBox } from '../../hooks/useCreateBox';
import { isSessionClosedError, tokenStore } from '../../services/tokenStore';
import toast from 'react-hot-toast';
import React, { useState, useRef, useEffect, useId } from 'react';
import { FieldError } from '../FieldError';
import { CreateGroupNoteData } from '../../types';

interface CreateGroupNoteFormProps {
  newNote: CreateGroupNoteData;
  isLoading: boolean;
  setNewNote: React.Dispatch<React.SetStateAction<CreateGroupNoteData>>;
  handleCreateNote: () => Promise<unknown>;
  handleImageUpload?: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
  autoResizeTextarea: (element: HTMLTextAreaElement) => void;
}

const CreateGroupNoteForm: React.FC<CreateGroupNoteFormProps> = ({
  newNote,
  isLoading,
  setNewNote,
  handleCreateNote,
  handleImageUpload,
  autoResizeTextarea,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const draft = useRef<CreateGroupNoteData | null>(newNote);
  draft.current = newNote;
  const titleRef = useRef<HTMLInputElement>(null);
  const [titleError, setTitleError] = useState('');
  const titleErrorId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  // Una imagen que termina de subirse con la caja cerrada la vuelve a abrir
  const open = isExpanded || !!newNote.attachments?.length;
  useCloseEmptyBox(boxRef, open, newNote, () => {
    setIsExpanded(false);
    setTitleError('');
  });
  const cancel = async () => {
    const epoch = tokenStore.epoch();
    if (
      !(await confirmDiscard(newNote)) ||
      epoch !== tokenStore.epoch() ||
      draft.current !== newNote
    )
      return;
    setIsExpanded(false);
    setTitleError('');
    setNewNote({ title: '', content: '', images: [] });
    titleRef.current?.focus();
  };
  useEffect(() => {
    draft.current = newNote;
    return () => {
      draft.current = null;
    };
  }, [newNote]);

  return (
    <div
      ref={boxRef}
      className={`create-note${open ? ' open' : ''}`}
      onKeyDown={event => {
        if (event.key === 'Escape' && open) {
          event.preventDefault();
          event.stopPropagation();
          void cancel();
        }
      }}
    >
      <input
        type="text"
        ref={titleRef}
        aria-label="Título de la nueva nota"
        placeholder="Añade una nota..."
        value={newNote.title}
        aria-invalid={!!titleError}
        aria-describedby={titleError ? titleErrorId : undefined}
        onChange={e => {
          setTitleError('');
          setNewNote(prev => ({ ...prev, title: e.target.value }));
        }}
        onClick={() => setIsExpanded(true)}
        onFocus={() => {
          if (!isExpanded) {
            setIsExpanded(true);
          }
        }}
      />

      {open && (
        <div className="create-note-more">
          <FieldError id={titleErrorId} text={titleError} />
          <textarea
            placeholder="Contenido de la nota..."
            aria-label="Contenido de la nueva nota"
            value={newNote.content}
            onChange={e => {
              setNewNote(prev => ({ ...prev, content: e.target.value }));
              autoResizeTextarea(e.target as HTMLTextAreaElement);
            }}
            onInput={e => autoResizeTextarea(e.target as HTMLTextAreaElement)}
          />

          <label>
            Añadir imagen
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={handleImageUpload}
            />
          </label>
          {(newNote.attachments || []).map(a => (
            <div key={a.id}>
              <PrivateImage src={a.url} alt="Imagen pendiente" />
              <button
                type="button"
                title="Eliminar imagen"
                onClick={() => {
                  void attachments
                    .discard(a.id)
                    .then(() =>
                      setNewNote(n => {
                        const items = (n.attachments || []).filter(x => x.id !== a.id);
                        return { ...n, attachments: items, images: items.map(x => x.url) };
                      })
                    )
                    .catch(e => {
                      if (!isSessionClosedError(e)) toast.error(attachmentMessage(e));
                    });
                }}
              >
                Quitar
              </button>
            </div>
          ))}

          <div className="button-container">
            <div className="right-actions">
              <button className="cancel-button" onClick={() => void cancel()}>
                Cancelar
              </button>
              <button
                className="create-button btn-primary"
                onClick={async () => {
                  if (!newNote.title.trim()) {
                    setTitleError('Escribe un título para crear la nota');
                    titleRef.current?.focus();
                    return;
                  }
                  if (await handleCreateNote()) setIsExpanded(false);
                }}
                disabled={isLoading}
              >
                Crear Nota
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CreateGroupNoteForm;
