import React from 'react';
import { NoteView } from '../../hooks/useNoteView';
import { Note } from '../../types';
import NoteCard from './NoteCard';
import NoteColumns from './NoteColumns';
import NotesSkeleton from './NotesSkeleton';
import ListMotion from './ListMotion';

interface NotesGridProps {
  notes: Note[];
  isLoading?: boolean;
  emptyText?: string;
  view?: NoteView;
  /** La nota que se ve al lado de la lista. */
  currentId?: string;
}

const NotesGrid: React.FC<NotesGridProps> = ({
  notes,
  isLoading,
  emptyText,
  view = 'board',
  currentId,
}) => {
  if (isLoading) {
    return <NotesSkeleton />;
  }

  if (notes.length === 0) {
    return (
      <div className="no-notes">
        <p>{emptyText ?? 'No hay notas para mostrar'}</p>
        {!emptyText && <p className="wide-only">Crea la primera con el botón Nueva nota.</p>}
        {!emptyText && <p className="narrow-only">Crea la primera con el botón +.</p>}
      </div>
    );
  }

  const list = view === 'list';
  const cards = notes.map(note => (
    <div key={note.id} className="note-slot">
      <NoteCard note={note} row={list} current={note.id === currentId} />
    </div>
  ));
  return (
    <ListMotion ids={notes.map(note => note.id)}>
      {list ? <div className="note-list">{cards}</div> : <NoteColumns>{cards}</NoteColumns>}
    </ListMotion>
  );
};

export default NotesGrid;
