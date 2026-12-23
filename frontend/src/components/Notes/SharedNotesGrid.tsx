import React from 'react';
import { SharedNote } from '../../types';
import NoteColumns from './NoteColumns';
import SharedNoteCard from './SharedNoteCard';

interface SharedNotesGridProps {
  sharedNotes: SharedNote[];
  onOpen: (id: string) => void;
  onLeave: (noteId: string) => Promise<boolean>;
  onExport: (format: string, noteId: string) => void;
}

const SharedNotesGrid: React.FC<SharedNotesGridProps> = ({ sharedNotes, ...actions }) => {
  if (sharedNotes.length === 0) {
    return <div className="no-notes">No tienes notas compartidas</div>;
  }

  return (
    <NoteColumns>
      {sharedNotes.map(note => (
        <div key={note.id} className="note-slot">
          <SharedNoteCard note={note} {...actions} />
        </div>
      ))}
    </NoteColumns>
  );
};

export default SharedNotesGrid;
