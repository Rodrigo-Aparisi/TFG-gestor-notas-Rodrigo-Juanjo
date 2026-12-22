import React from 'react';
import { useNotesContext } from '../../contexts/NotesContext';
import { Note } from '../../types';
import NoteCard from './NoteCard';
import NoteColumns from './NoteColumns';
import NoteSlot from './NoteSlot';
import ListMotion from './ListMotion';

// Simplified interface - context provides all handlers
interface NotesGridProps {
  notes: Note[];
  isLoading?: boolean;
  emptyText?: string;
}

const NotesGrid: React.FC<NotesGridProps> = ({ notes, isLoading, emptyText }) => {
  const { focusedNoteId } = useNotesContext();

  if (isLoading) {
    return (
      <div className="notes-grid-skeleton">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="note-card-skeleton motion-safe:animate-pulse" />
        ))}
      </div>
    );
  }

  if (notes.length === 0) {
    return (
      <div className="no-notes">
        <p>{emptyText ?? 'No hay notas para mostrar'}</p>
        {!emptyText && <p>Crea la primera con el cuadro de arriba.</p>}
      </div>
    );
  }

  return (
    <ListMotion ids={notes.map(note => note.id)}>
      <NoteColumns>
        {notes.map(note => (
          <NoteSlot key={note.id} enlarged={focusedNoteId === note.id}>
            <NoteCard note={note} />
          </NoteSlot>
        ))}
      </NoteColumns>
    </ListMotion>
  );
};

export default NotesGrid;
