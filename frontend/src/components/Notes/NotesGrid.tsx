import React from 'react';
import Masonry from 'react-masonry-css';
import { useNotesContext } from '../../contexts/NotesContext';
import { Note } from '../../types';
import NoteCard from './NoteCard';
import { noteColumns } from '../../utils/noteColumns';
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
      <Masonry
        breakpointCols={noteColumns}
        className="masonry-grid"
        columnClassName="masonry-grid_column"
      >
        {notes.map(note => (
          <NoteSlot key={note.id} enlarged={focusedNoteId === note.id}>
            <NoteCard note={note} />
          </NoteSlot>
        ))}
      </Masonry>
    </ListMotion>
  );
};

export default NotesGrid;
