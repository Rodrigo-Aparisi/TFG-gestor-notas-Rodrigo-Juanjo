import { useNoteDrafts } from '../../hooks/useNoteDrafts';
import { useTextEditor } from '../../hooks/useTextEditor';
import SaveStatus from './SaveStatus';
import { LocalIcon } from '../LocalIcon';
import React, { useState, memo } from 'react';
import toast from 'react-hot-toast';
import { noteService } from '../../services/api';
import NoteImage from './NoteImage';
import NoteActionsMenu from './NoteActionsMenu';
import { SharedNote } from '../../types';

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
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const textarea = e.currentTarget;
      const { selectionStart } = textarea;
      const content = textarea.value;

      // Insertar tabulación (4 espacios)
      const newContent = content.slice(0, selectionStart) + '    ' + content.slice(selectionStart);

      setEditedContent(newContent);

      // Posicionar el cursor después de la tabulación
      setTimeout(() => {
        textarea.selectionStart = selectionStart + 4;
        textarea.selectionEnd = textarea.selectionStart;
      }, 0);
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
      style={{
        backgroundColor: note.color || undefined,
        borderColor: isEditable ? '#2ecc71' : '#ccc',
        borderWidth: isEditable ? '2px' : '1px',
      }}
      data-note-id={note.id}
    >
      {/* Indicador de edición */}
      {isEditable && (
        <div className="edit-indicator">
          <LocalIcon className="fas fa-edit" /> Editable
        </div>
      )}

      <div className="focus-indicator" onClick={e => handleFocusIndicatorClick(e, note.id)} />

      <div className="note-content">
        <input
          type="text"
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
          ref={textarea => {
            if (textarea) {
              autoResizeTextarea(textarea);
            }
          }}
        />

        {!isEditable && (
          <div className="note-actions-bottom">
            <button type="button" onClick={() => handleExport('txt')}>
              Exportar TXT
            </button>
            <button type="button" onClick={() => handleExport('pdf')}>
              Exportar PDF
            </button>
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
            disabled={isSaving}
            onClick={async e => {
              e.stopPropagation();
              if (!window.confirm('¿Dejar de recibir esta nota?')) return;
              setIsSaving(true);
              try {
                if (!(await handleLeaveSharedNote(note.id)))
                  toast.error('No se pudo abandonar la nota.');
              } catch {
                toast.error('No se pudo abandonar la nota.');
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
