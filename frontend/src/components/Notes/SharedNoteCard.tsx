import { ActionMenu } from '../ActionMenu';
import { FaExpand, FaTimes } from 'react-icons/fa';
import { useLayerFocus } from '../../hooks/useUIEffects';
import { useNoteTitle } from '../../hooks/useTextareaResize';
import { useNoteDrafts } from '../../hooks/useNoteDrafts';
import { useTextEditor } from '../../hooks/useTextEditor';
import { useResizeOnWidthChange } from '../../hooks/useTextareaResize';
import SaveStatus from './SaveStatus';
import { LocalIcon } from '../LocalIcon';
import React, { useEffect, useRef, useState, memo } from 'react';
import { noteService } from '../../services/api';
import NoteImage from './NoteImage';
import NoteActionsMenu from './NoteActionsMenu';
import { SharedNote } from '../../types';
import { confirmDialog } from '../../utils/confirmDialog';
import { tokenStore } from '../../services/tokenStore';

interface SharedNoteCardProps {
  note: SharedNote;
  focusedNoteId: string | null;
  handleFocus: (id: string, event: React.MouseEvent<HTMLDivElement>) => void;
  handleFocusIndicatorClick: (event: React.MouseEvent, id: string) => void;
  autoResizeTextarea: (element: HTMLTextAreaElement) => void;
  insertList?: (noteId: string, type: 'bullet' | 'number') => void;
  handleLeaveSharedNote?: (noteId: string) => Promise<boolean>;
  handleExportSharedNote?: (format: string, noteData: string | SharedNote) => void;
}

const SharedNoteCard: React.FC<SharedNoteCardProps> = ({
  note,
  focusedNoteId,
  handleFocus,
  handleFocusIndicatorClick,
  autoResizeTextarea,
  handleLeaveSharedNote,
  handleExportSharedNote,
}) => {
  const currentNote = useRef<string | null>(note.id);
  currentNote.current = note.id;
  useEffect(() => {
    currentNote.current = note.id;
    return () => {
      currentNote.current = null;
    };
  }, [note.id]);
  const drafts = useNoteDrafts<SharedNote>(
    async (id, fields, version) =>
      (
        await noteService.updateSharedNote(id, {
          ...fields,
          ...(version === undefined ? {} : { version }),
        })
      ).note
  );
  const editedTitle = drafts.valueOf(note, 'title');
  const editedContent = drafts.valueOf(note, 'content');
  const setEditedTitle = (value: string) => drafts.setField(note, 'title', value);
  const setEditedContent = (value: string) => drafts.setField(note, 'content', value);
  const [isSaving, setIsSaving] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isFocused = focusedNoteId === note.id;
  const cardRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  useNoteTitle(titleRef, editedTitle, isFocused);
  useLayerFocus(
    cardRef,
    isFocused,
    () => cardRef.current?.querySelector<HTMLButtonElement>('.focus-indicator')?.click(),
    0
  );
  useEffect(() => {
    if (textareaRef.current) autoResizeTextarea(textareaRef.current);
  }, [editedContent, isFocused, autoResizeTextarea]);
  useResizeOnWidthChange(textareaRef, autoResizeTextarea);
  const isEditable = note.can_edit === true;
  const handleUpdateNote = () => {
    if (isEditable) return drafts.commit(note);
  };
  const { insertList } = useTextEditor({
    setNewNote: () => {},
    handleNoteChange: (_id, field, value) => drafts.setField(note, field, value),
  });

  // Función para manejar teclas en el textarea
  const handleSharedKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!isEditable) return;

    if (e.key === 'Enter') {
      const textarea = e.currentTarget;
      const { selectionStart } = textarea;
      const content = textarea.value;

      // Verificar si estamos en una línea de lista
      const textBeforeCursor = content.substring(0, selectionStart);
      const lines = textBeforeCursor.split('\n');
      const currentLineIndex = lines.length - 1;
      const currentLine = lines[currentLineIndex] || '';

      // Detectar si la línea actual es una lista
      const bulletMatch = currentLine.match(/^(\s*)([•\-*]|\d+\.)\s*/);
      if (bulletMatch) {
        e.preventDefault(); // Prevenir el comportamiento predeterminado

        const [, indent, bullet] = bulletMatch;

        // Si la línea está vacía excepto por el marcador, terminar la lista
        if (currentLine.trim() === bullet.trim()) {
          const newContent =
            content.slice(0, selectionStart - bulletMatch[0].length) +
            '\n' +
            content.slice(selectionStart);

          setEditedContent(newContent);

          // Posicionar el cursor después del salto de línea
          setTimeout(() => {
            textarea.selectionStart = selectionStart - bulletMatch[0].length + 1;
            textarea.selectionEnd = textarea.selectionStart;
          }, 0);

          return;
        }

        // Continuar la lista con el siguiente elemento
        const newBullet = bullet.match(/\d+\./) ? `${parseInt(bullet) + 1}.` : '•';

        const newContent =
          content.slice(0, selectionStart) +
          '\n' +
          indent +
          newBullet +
          ' ' +
          content.slice(selectionStart);

        setEditedContent(newContent);

        // Posicionar el cursor después del nuevo marcador
        const newPosition = selectionStart + 1 + indent.length + newBullet.length + 1;
        setTimeout(() => {
          textarea.selectionStart = newPosition;
          textarea.selectionEnd = newPosition;
        }, 0);
      }
    }
  };

  // Función para exportar la nota
  const handleExport = (format: string) => {
    if (handleExportSharedNote) {
      // Crear una copia de la nota con los valores editados actuales
      const currentNoteState = {
        ...note,
        title: isEditable ? editedTitle : note.title,
        content: isEditable ? editedContent : note.content,
      };

      // Pasar esta versión actualizada de la nota
      handleExportSharedNote(format, currentNoteState);
    }
  };

  return (
    <div
      className={`note-card ${focusedNoteId === note.id ? 'focused' : ''} ${
        isEditable ? 'editable-note' : ''
      }`}
      onClick={e => !focusedNoteId && handleFocus(note.id, e)}
      style={{ backgroundColor: note.color || undefined }}
      data-note-id={note.id}
      ref={cardRef}
      role={isFocused ? 'dialog' : undefined}
      aria-modal={isFocused ? true : undefined}
      aria-label={isFocused ? 'Nota ampliada' : undefined}
      tabIndex={isFocused ? -1 : undefined}
    >
      {/* Indicador de edición */}
      {isEditable && (
        <div className="edit-indicator">
          <LocalIcon className="fas fa-edit" /> Editable
        </div>
      )}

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
          value={isEditable ? editedTitle : note.title || ''}
          onChange={isEditable ? e => setEditedTitle(e.target.value) : undefined}
          readOnly={!isEditable}
          onBlur={isEditable ? handleUpdateNote : undefined}
          onClick={e => e.stopPropagation()}
        />

        <div className="shared-by">Compartida por: {note.shared_by || 'Desconocido'}</div>

        {/* Sección de imágenes */}
        {note.include_images === true && note.images && note.images.length > 0 && (
          <div className="note-images">
            {note.images.map((imageUrl: string, index: number) => (
              <NoteImage key={index} imageUrl={imageUrl} index={index} />
            ))}
          </div>
        )}

        <textarea
          aria-label="Contenido de la nota"
          data-note-content
          data-note-id={note.id}
          value={isEditable ? editedContent : note.content || ''}
          onChange={
            isEditable
              ? e => {
                  setEditedContent(e.target.value);
                  autoResizeTextarea(e.target as HTMLTextAreaElement);
                }
              : undefined
          }
          onKeyDown={isEditable ? handleSharedKeyDown : undefined}
          readOnly={!isEditable}
          onBlur={isEditable ? handleUpdateNote : undefined}
          onClick={e => e.stopPropagation()}
          ref={textareaRef}
        />

        {!isEditable && (
          <div className="note-actions-bottom">
            <ActionMenu
              label="Exportar"
              icon={<LocalIcon className="fas fa-file-export" />}
              items={[
                { label: 'TXT', onSelect: () => handleExport('txt') },
                { label: 'Imprimir / PDF', onSelect: () => handleExport('pdf') },
              ]}
            />
          </div>
        )}
        {/* Opciones de edición solo para notas editables */}
        {isEditable && (
          <div className="note-actions-bottom">
            {/* Usar el menú de acciones para notas */}
            <NoteActionsMenu
              noteId={String(note.id)}
              onExport={handleExport}
              onInsertList={(noteId, type) => {
                if (insertList) {
                  insertList(String(noteId), type);
                }
              }}
            />
          </div>
        )}

        {handleLeaveSharedNote && (
          <button
            type="button"
            className="share-secondary leave-shared-note"
            disabled={isSaving}
            onClick={async e => {
              e.stopPropagation();
              const epoch = tokenStore.epoch();
              if (
                !(await confirmDialog({
                  title: 'Dejar de recibir nota',
                  message: '¿Dejar de recibir esta nota?',
                  confirmText: 'Dejar de recibir',
                  danger: true,
                })) ||
                epoch !== tokenStore.epoch() ||
                currentNote.current !== note.id
              )
                return;
              setIsSaving(true);
              try {
                await handleLeaveSharedNote(note.id);
              } finally {
                setIsSaving(false);
              }
            }}
          >
            Dejar de recibir esta nota
          </button>
        )}

        <SaveStatus note={note} drafts={drafts} />
      </div>
    </div>
  );
};

// Memoize to prevent re-renders when other notes change
export default memo(SharedNoteCard);
