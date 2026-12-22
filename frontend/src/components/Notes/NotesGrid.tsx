import React from 'react';
import Masonry from 'react-masonry-css';
import { Note } from '../../types';
import NoteCard from './NoteCard';
import { noteColumns } from '../../utils/noteColumns';

// Simplified interface - context provides all handlers
interface NotesGridProps {
  notes: Note[];
  isLoading?: boolean;
  emptyText?: string;
}

const NotesGrid: React.FC<NotesGridProps> = ({
  notes,
  isLoading,
  emptyText = 'No hay notas para mostrar',
}) => {
  if (isLoading) {
    return (
      <div className="notes-grid-skeleton">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="note-card-skeleton motion-safe:animate-pulse" />
        ))}
      </div>
    );
  }

  return (
    <Masonry
      breakpointCols={noteColumns}
      className="masonry-grid"
      columnClassName="masonry-grid_column"
    >
      {notes.length > 0 ? (
        notes.map(note => <NoteCard key={note.id} note={note} />)
      ) : (
        <div className="no-notes">{emptyText}</div>
      )}
    </Masonry>
  );
};

export default NotesGrid;
