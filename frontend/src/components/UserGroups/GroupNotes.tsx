import { ActionMenu } from '../ActionMenu';
import { FaExpand, FaTimes } from 'react-icons/fa';
import { useLayerFocus } from '../../hooks/useUIEffects';
import { useNoteTitle } from '../../hooks/useTextareaResize';
import { useNoteDrafts } from '../../hooks/useNoteDrafts';
import { useTextEditor } from '../../hooks/useTextEditor';
import { useResizeOnWidthChange } from '../../hooks/useTextareaResize';
import type { SaveNote } from '../../services/draftStore';
import api from '../../services/api';
import SaveStatus from '../Notes/SaveStatus';
import { LocalIcon } from '../LocalIcon';
import { PrivateImage } from '../PrivateImage';
import React, { useEffect, useState, useRef } from 'react';
import { GroupNote } from '../../types';
import '../../styles/notes.css';

interface GroupNoteProps {
  note: GroupNote;
  saveGroupNote?: SaveNote<GroupNote>;
  currentUserId: string;
  isOwnerOrAdmin?: boolean;
  editingNote?: Record<string, GroupNote>;
  focusedNoteId?: string | null;
  onEditNote: (note: GroupNote) => void;
  onDeleteNote: (noteId: string) => void;
  handleTogglePin?: (noteId: string, event?: React.MouseEvent) => void;
  handleToggleMark?: (noteId: string, event: React.MouseEvent) => void;
  handleNoteChange?: (
    id: string,
    field: keyof GroupNote,
    value: string | boolean | string[] | null
  ) => void;
  updateGroupNote?: (id: string, field?: keyof GroupNote) => Promise<boolean>;
  handleFocus?: (id: string, event: React.MouseEvent<HTMLDivElement>) => void;
  handleFocusIndicatorClick?: (event: React.MouseEvent, id: string) => void;
  handleKeyDown?: (e: React.KeyboardEvent<HTMLTextAreaElement>, noteId: string) => void;
  insertList?: (noteId: string, type: 'bullet' | 'number') => void;
  autoResizeTextarea?: (element: HTMLTextAreaElement) => void;
  handleImageUpload?: (e: React.ChangeEvent<HTMLInputElement>, noteId: string) => void;
  handleDeleteImage?: (noteId: string, attachmentId: string) => void;
  handleExportNote?: (format: string, noteId?: string) => void;
}

const GroupNotes: React.FC<GroupNoteProps> = ({
  note,
  focusedNoteId,
  onDeleteNote,
  handleTogglePin,
  saveGroupNote,
  handleFocus,
  handleFocusIndicatorClick,
  autoResizeTextarea,
  handleImageUpload,
  handleDeleteImage,
  handleExportNote,
}) => {
  const drafts = useNoteDrafts<GroupNote>(
    saveGroupNote ??
      (async (id, fields) =>
        (await api.put(`/user-groups/${note.group_id}/notes/${id}`, fields)).data.note),
    `group:${note.group_id}`
  );
  const editable = note.can_edit === true;
  const localTitle = drafts.valueOf(note, 'title');
  const localContent = drafts.valueOf(note, 'content');
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isFocused = focusedNoteId === note.id;
  const cardRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  useNoteTitle(titleRef, localTitle, isFocused);
  useLayerFocus(
    cardRef,
    isFocused,
    () => cardRef.current?.querySelector<HTMLButtonElement>('.focus-indicator')?.click(),
    0
  );
  const { handleKeyDown, insertList } = useTextEditor({
    setNewNote: () => {},
    handleNoteChange: (_id, field, value) => {
      if (editable) drafts.setField(note, field, value);
    },
  });
  useEffect(() => {
    if (textareaRef.current) autoResizeTextarea?.(textareaRef.current);
  }, [localContent, autoResizeTextarea]);
  useResizeOnWidthChange(textareaRef, autoResizeTextarea);
  const onTitleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) =>
    drafts.setField(note, 'title', e.target.value);
  const onContentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) =>
    drafts.setField(note, 'content', e.target.value);
  const onTitleBlur = () => {
    if (editable) return drafts.commit(note);
  };
  const onContentBlur = onTitleBlur;

  // Manejar eliminación de nota
  const handleDeleteNote = async () => {
    try {
      await onDeleteNote(note.id);
      setError(null);
    } catch {
      console.error('Error al eliminar nota:');
      setError('Error al eliminar la nota');
    }
  };

  // Si la nota no existe, no renderizar nada
  if (!note || !note.id) {
    return null;
  }

  return (
    <div
      className={`note-card${isFocused ? ' focused' : ''}${note.is_marked ? ' marked' : ''}`}
      onClick={e => !isFocused && handleFocus && handleFocus(note.id, e)}
      data-note-id={note.id}
      ref={cardRef}
      role={isFocused ? 'dialog' : undefined}
      aria-modal={isFocused ? true : undefined}
      aria-label={isFocused ? 'Nota ampliada' : undefined}
      tabIndex={isFocused ? -1 : undefined}
    >
      {error && <div className="error-message">{error}</div>}

      {/* Barra de acciones (pin, mark, exportar) — mismo patrón que NoteCard */}
      <div className="note-actions">
        {editable && handleTogglePin && (
          <button
            className={`action-button${note.is_pinned ? ' pinned' : ''}`}
            onClick={e => {
              e.stopPropagation();
              handleTogglePin(note.id, e);
            }}
            title={note.is_pinned ? 'Desfijar nota' : 'Fijar nota'}
          >
            <LocalIcon className="fas fa-thumbtack" />
          </button>
        )}

        {handleExportNote && (
          <ActionMenu
            label="Exportar nota"
            icon={<LocalIcon className="fas fa-download" />}
            items={[
              { label: 'Imprimir / PDF', onSelect: () => handleExportNote('pdf', note.id) },
              { label: 'TXT', onSelect: () => handleExportNote('txt', note.id) },
            ]}
          />
        )}
      </div>

      {/* Indicador de foco */}
      {handleFocusIndicatorClick && (
        <button
          type="button"
          className="focus-indicator"
          aria-label={isFocused ? 'Cerrar' : 'Abrir en grande'}
          onClick={e => handleFocusIndicatorClick(e, note.id)}
        >
          {isFocused ? <FaTimes aria-hidden="true" /> : <FaExpand aria-hidden="true" />}
        </button>
      )}

      <div className="note-content">
        <textarea
          ref={titleRef}
          rows={1}
          aria-label="Título de la nota"
          value={localTitle}
          readOnly={!editable}
          onChange={editable ? onTitleChange : undefined}
          onBlur={onTitleBlur}
          onClick={e => e.stopPropagation()}
          placeholder="Título"
          data-note-id={note.id}
          className="note-title-input"
        />

        <textarea
          aria-label="Contenido de la nota"
          data-note-content
          ref={textareaRef}
          value={localContent}
          readOnly={!editable}
          onChange={editable ? onContentChange : undefined}
          onBlur={onContentBlur}
          onKeyDown={editable ? e => handleKeyDown(e, note.id) : undefined}
          placeholder="Escribe aquí tu nota..."
          onInput={e => autoResizeTextarea && autoResizeTextarea(e.target as HTMLTextAreaElement)}
          data-note-id={note.id}
          className="note-content-textarea"
        />
      </div>

      {/* Información del creador (opcional) */}
      {note.created_by_username && (
        <div className="note-creator">Creado por: {note.created_by_username}</div>
      )}

      {/* Acciones de lista (solo cuando la nota está enfocada) */}
      {editable && isFocused && (
        <div className="list-actions">
          <button
            className="action-button"
            onClick={e => {
              e.stopPropagation();
              insertList(note.id, 'bullet');
            }}
            title="Insertar lista de viñetas"
          >
            <LocalIcon className="fas fa-list-ul" />
          </button>
          <button
            className="action-button"
            onClick={e => {
              e.stopPropagation();
              insertList(note.id, 'number');
            }}
            title="Insertar lista numerada"
          >
            <LocalIcon className="fas fa-list-ol" />
          </button>
        </div>
      )}

      {/* Imágenes adjuntas */}
      {!!note.attachments?.length && (
        <div className="note-images">
          {(note.attachments || []).map((a, index) => (
            <div key={a.id} className="note-image-wrapper">
              <PrivateImage src={a.url} alt={`Imagen ${index + 1}`} />
              {editable && handleDeleteImage && (
                <button
                  onClick={e => {
                    e.stopPropagation();
                    handleDeleteImage(note.id, a.id);
                  }}
                  title="Eliminar imagen"
                  aria-label="Eliminar imagen"
                  className="delete-image-button"
                >
                  ×
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Subir imagen */}
      {editable && handleImageUpload && (
        <label className="add-image-label">
          <LocalIcon className="fas fa-image" /> Añadir imagen
          <input
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={e => handleImageUpload(e, note.id)}
          />
        </label>
      )}

      <SaveStatus note={note} drafts={drafts} />
      {editable && (
        <div className="note-actions-bottom">
          <button onClick={handleDeleteNote} className="delete-button btn-danger">
            Eliminar
          </button>
        </div>
      )}
    </div>
  );
};

export default GroupNotes;
