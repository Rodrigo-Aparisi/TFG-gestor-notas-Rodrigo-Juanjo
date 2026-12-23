import React from 'react';
import { Note } from '../../types';
import NoteCard from './NoteCard';
import NoteColumns from './NoteColumns';
import NotesSkeleton from './NotesSkeleton';
import ListMotion from './ListMotion';

interface NotesGridProps {
  notes: Note[];
  isLoading?: boolean;
  emptyText?: string;
}

const NotesGrid: React.FC<NotesGridProps> = ({ notes, isLoading, emptyText }) => {
  if (isLoading) {
    return <NotesSkeleton />;
  }

  if (notes.length === 0) {
    return (
      <div className="no-notes">
        <p>{emptyText ?? 'No hay notas para mostrar'}</p>
        {!emptyText && <p>Crea la primera con el botón Nueva nota.</p>}
      </div>
    );
  }

  return (
    <ListMotion ids={notes.map(note => note.id)}>
      <NoteColumns>
        {notes.map(note => (
          <div key={note.id} className="note-slot">
            <NoteCard note={note} />
          </div>
        ))}
      </NoteColumns>
    </ListMotion>
  );
};

export default NotesGrid;
