import React from 'react';
import { GroupNote } from '../../types';
import { ActionMenuItem } from '../ActionMenu';
import NoteTile from '../Notes/NoteTile';

export const groupNoteMenu = (
  note: GroupNote,
  onExport: (format: string, noteId: string) => void,
  onDelete: (noteId: string) => void
): ActionMenuItem[] => [
  { label: 'Imprimir / PDF', onSelect: () => onExport('pdf', note.id) },
  { label: 'Descargar TXT', onSelect: () => onExport('txt', note.id) },
  ...(note.can_edit === true
    ? [{ label: 'Eliminar', danger: true, onSelect: () => onDelete(note.id) }]
    : []),
];

export const groupNoteCaption = (note: GroupNote) =>
  `Creado por: ${note.created_by_username || 'Usuario'}`;

interface GroupNotesGridProps {
  notes: GroupNote[];
  onOpen: (id: string) => void;
  onDelete: (noteId: string) => void;
  onTogglePin: (noteId: string) => void;
  onExport: (format: string, noteId: string) => void;
}

const GroupNotesGrid: React.FC<GroupNotesGridProps> = ({
  notes,
  onOpen,
  onDelete,
  onTogglePin,
  onExport,
}) => (
  <div className="notes-grid">
    {notes.map(note => (
      <div key={note.id} className="note-slot">
        <NoteTile
          note={note}
          scope={`group:${note.group_id}`}
          onOpen={onOpen}
          image={note.images?.[0]}
          background={note.color}
          footer={<span className="shared-by">{groupNoteCaption(note)}</span>}
          pinned={note.is_pinned}
          onTogglePin={note.can_edit === true ? () => onTogglePin(note.id) : undefined}
          menu={groupNoteMenu(note, onExport, onDelete)}
        />
      </div>
    ))}
    {notes.length === 0 && (
      <div className="no-notes-message">No hay notas en este grupo. ¡Crea una nueva!</div>
    )}
  </div>
);

export default GroupNotesGrid;
