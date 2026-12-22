import { FaExpand, FaTimes } from 'react-icons/fa';
import { useLayerFocus } from '../../hooks/useUIEffects';
import { useNoteTitle } from '../../hooks/useTextareaResize';
import { useNoteDrafts } from '../../hooks/useNoteDrafts';
import { noteService } from '../../services/api';
import SaveStatus from './SaveStatus';
import { LocalIcon } from '../LocalIcon';
import React, { useEffect, useRef, memo } from 'react';
import { Note } from '../../types';
import ShareNote from './ShareNote';
import NoteImage from './NoteImage';
import NoteActionsMenu from './NoteActionsMenu';
import { getTimeAgo } from '../../utils/dateFormatter';
import { useNotesContext } from '../../contexts/NotesContext';
import { useResizeOnWidthChange } from '../../hooks/useTextareaResize';

// Simplified interface - only note data needed, everything else from context
interface NoteCardProps {
  note: Note;
}

const NoteCard: React.FC<NoteCardProps> = ({ note }) => {
  // Get all handlers and state from context
  const {
    saveNote,
    markedNotes,
    activeGroup,
    groups,
    focusedNoteId,
    sharingNoteId,
    setSharingNoteId,
    handleFocus,
    handleFocusIndicatorClick,
    handleToggleMark,
    handleTogglePin,
    handleKeyDown,
    insertList,
    handleDeleteNote,
    autoResizeTextarea,
    handleImageUpload,
    handleDeleteImage,
    handleExportNote,
  } = useNotesContext();

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const drafts = useNoteDrafts(
    saveNote ??
      (async (id, fields, version) =>
        (
          await noteService.updateNote(id, {
            ...fields,
            ...(version === undefined ? {} : { version }),
          })
        ).note)
  );
  const isMarked = markedNotes.includes(note.id);
  const activeGroupColor =
    activeGroup === 'main' ? undefined : groups.find(g => g.id === activeGroup)?.color;

  // Aplicar resize cuando el componente se monta o cuando cambia el contenido o el estado de foco
  const isFocused = focusedNoteId === note.id;
  const cardRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  useNoteTitle(titleRef, drafts.valueOf(note, 'title'), isFocused);
  useLayerFocus(
    cardRef,
    isFocused,
    () => cardRef.current?.querySelector<HTMLButtonElement>('.focus-indicator')?.click(),
    0
  );
  useEffect(() => {
    if (textareaRef.current && autoResizeTextarea) {
      autoResizeTextarea(textareaRef.current);
    }
  }, [note.content, isFocused, autoResizeTextarea]);
  useResizeOnWidthChange(textareaRef, autoResizeTextarea);

  return (
    <div
      key={note.id}
      className={`note-card ${focusedNoteId === note.id ? 'focused' : ''} ${isMarked ? 'marked' : ''}`}
      onClick={e => !focusedNoteId && handleFocus(note.id, e)}
      style={activeGroupColor ? { borderColor: activeGroupColor, borderWidth: '2px' } : undefined}
      data-note-id={note.id}
      ref={cardRef}
      role={isFocused ? 'dialog' : undefined}
      aria-modal={isFocused ? true : undefined}
      aria-label={isFocused ? 'Nota ampliada' : undefined}
      tabIndex={isFocused ? -1 : undefined}
    >
      <div className="note-actions">
        <button
          className={`action-button ${isMarked ? 'marked' : ''}`}
          onClick={e => handleToggleMark(note.id, e)}
          title={isMarked ? 'Desmarcar nota' : 'Marcar nota'}
        >
          <LocalIcon className="fas fa-check-circle" />
        </button>

        <button
          className={`action-button ${note.is_pinned ? 'pinned' : ''}`}
          onClick={e => handleTogglePin(note.id, e)}
          title={note.is_pinned ? 'Desfijar nota' : 'Fijar nota'}
        >
          <LocalIcon className="fas fa-thumbtack" />
        </button>
        <button
          className="action-button"
          onClick={e => {
            e.stopPropagation();
            if (!sharingNoteId || sharingNoteId !== note.id) {
              setSharingNoteId(note.id);
            } else {
              setSharingNoteId(null);
            }
          }}
          title="Compartir nota"
        >
          <LocalIcon className="fas fa-share-alt" />
        </button>
      </div>
      <button
        type="button"
        className="focus-indicator"
        aria-label={isFocused ? 'Cerrar' : 'Abrir en grande'}
        onClick={e => handleFocusIndicatorClick(e, note.id)}
      >
        {isFocused ? <FaTimes aria-hidden="true" /> : <FaExpand aria-hidden="true" />}
      </button>

      <div className="note-content">
        <textarea
          ref={titleRef}
          rows={1}
          aria-label="Título de la nota"
          className="note-title-input"
          value={drafts.valueOf(note, 'title')}
          onChange={e => drafts.setField(note, 'title', e.target.value)}
          onBlur={() => void drafts.commit(note)}
          onClick={e => e.stopPropagation()}
        />

        {/* Añadir la fecha de creación aquí */}
        {note.created_at && <div className="note-date">{getTimeAgo(note.created_at)}</div>}

        {/* Sección de imágenes */}
        {!!note.attachments?.length && (
          <div className="note-images">
            {(note.attachments || []).map((a, index) => (
              <NoteImage
                key={a.id}
                imageUrl={a.url}
                index={index}
                onDelete={() => handleDeleteImage(note.id, a.id)}
              />
            ))}
          </div>
        )}

        <textarea
          aria-label="Contenido de la nota"
          data-note-content
          ref={textareaRef}
          value={drafts.valueOf(note, 'content')}
          onChange={e => {
            drafts.setField(note, 'content', e.target.value);
            autoResizeTextarea?.(e.target as HTMLTextAreaElement);
          }}
          onKeyDown={e => handleKeyDown(e, note.id)}
          onInput={e => autoResizeTextarea && autoResizeTextarea(e.target as HTMLTextAreaElement)}
          onBlur={() => void drafts.commit(note)}
          onClick={e => e.stopPropagation()}
        />
      </div>

      <SaveStatus note={note} drafts={drafts} />

      <div className="note-actions-bottom">
        {/* Reemplazar los botones individuales con el menú desplegable */}
        <NoteActionsMenu
          noteId={note.id}
          onExport={handleExportNote}
          onInsertList={insertList}
          onImageUpload={() => document.getElementById(`image-input-${note.id}`)?.click()}
        />

        {/* Mantener oculto el input de imagen */}
        <input
          id={`image-input-${note.id}`}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onClick={e => e.stopPropagation()}
          onChange={e => handleImageUpload(e, note.id)}
        />

        {/* Mantener el botón de eliminar */}
        <button
          onClick={e => {
            e.stopPropagation();
            void handleDeleteNote(note.id);
          }}
          className="delete-button btn-danger"
        >
          Eliminar
        </button>
      </div>

      {sharingNoteId === note.id && (
        <div className="share-note-section">
          <ShareNote noteId={note.id} />
        </div>
      )}
    </div>
  );
};

// Memoize to prevent re-renders when other notes change
// Only re-render when this specific note's data changes
export default memo(NoteCard, (prevProps, nextProps) => {
  return (
    prevProps.note.id === nextProps.note.id &&
    prevProps.note.title === nextProps.note.title &&
    prevProps.note.content === nextProps.note.content &&
    prevProps.note.updated_at === nextProps.note.updated_at &&
    prevProps.note.is_pinned === nextProps.note.is_pinned &&
    JSON.stringify(prevProps.note.images) === JSON.stringify(nextProps.note.images)
  );
});
