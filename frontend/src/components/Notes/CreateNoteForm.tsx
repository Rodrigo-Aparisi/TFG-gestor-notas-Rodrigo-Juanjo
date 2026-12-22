import { attachments, attachmentMessage } from '../../services/attachments';
import { confirmDiscard } from '../../utils/confirmDiscard';
import { useCloseEmptyBox } from '../../hooks/useCreateBox';
import { isSessionClosedError, tokenStore } from '../../services/tokenStore';
import toast from 'react-hot-toast';
import type { DraftNote } from '../../types';
import React, { useEffect, useRef, useState, useId } from 'react';
import { FieldError } from '../FieldError';
import NoteImage from './NoteImage';
import NoteActionsMenu from './NoteActionsMenu';

interface CreateNoteFormProps {
  newNote: DraftNote;
  isExpanded: boolean;
  isLoading: boolean;
  setNewNote: React.Dispatch<React.SetStateAction<DraftNote>>;
  setIsExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  handleCreateNote: () => Promise<boolean>;
  handleKeyDown: (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    noteId: string,
    isNewNote?: boolean
  ) => void;
  insertList: (noteId: string, type: 'bullet' | 'number', isNewNote?: boolean) => void;
  handleImageUpload: (e: React.ChangeEvent<HTMLInputElement>, noteId: string) => Promise<void>;
  autoResizeTextarea: (element: HTMLTextAreaElement) => void;
  handleExportNote: (format: string, noteId?: string) => void;
}

const CreateNoteForm: React.FC<CreateNoteFormProps> = ({
  newNote,
  isExpanded,
  isLoading,
  setNewNote,
  setIsExpanded,
  handleCreateNote,
  handleKeyDown,
  insertList,
  handleImageUpload,
  autoResizeTextarea,
  handleExportNote,
}) => {
  const draft = useRef<DraftNote | null>(newNote);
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
            onKeyDown={e => handleKeyDown(e, '', true)}
            onInput={e => autoResizeTextarea(e.target as HTMLTextAreaElement)}
          />

          {/* Sección de imágenes para la nota nueva */}
          {!!newNote.attachments?.length && (
            <div className="note-images">
              {(newNote.attachments || []).map((a, index) => (
                <NoteImage
                  key={a.id}
                  imageUrl={a.url}
                  index={index}
                  onDelete={() => {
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
                />
              ))}
            </div>
          )}

          <div className="button-container">
            <div className="left-actions">
              {/* Reemplazar los botones individuales con el menú desplegable */}
              <NoteActionsMenu
                isNewNote={true}
                onExport={handleExportNote}
                onInsertList={insertList}
                onImageUpload={() => document.getElementById('image-input-new')?.click()}
              />

              {/* Mantener oculto el input de imagen */}
              <input
                id="image-input-new"
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={e => handleImageUpload(e, 'new')}
              />
            </div>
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

export default CreateNoteForm;
