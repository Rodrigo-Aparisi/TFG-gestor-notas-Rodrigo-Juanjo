import React from 'react';
import Masonry from 'react-masonry-css';
import SharedNoteCard from './SharedNoteCard';
import { SharedNote } from '../../types';
import { noteColumns } from '../../utils/noteColumns';
import NoteSlot from './NoteSlot';

interface SharedNotesGridProps {
  sharedNotes: SharedNote[];
  focusedNoteId: string | null;
  handleFocus: (id: string, event: React.MouseEvent<HTMLDivElement>) => void;
  handleFocusIndicatorClick: (event: React.MouseEvent, id: string) => void;
  autoResizeTextarea: (element: HTMLTextAreaElement) => void;
  insertList?: (noteId: string, type: 'bullet' | 'number') => void;
  handleLeaveSharedNote: (noteId: string) => Promise<boolean>;
  handleExportSharedNote?: (format: string, noteData: string | SharedNote) => void;
}

const SharedNotesGrid: React.FC<SharedNotesGridProps> = ({
  sharedNotes,
  focusedNoteId,
  handleFocus,
  handleFocusIndicatorClick,
  autoResizeTextarea,
  insertList,
  handleLeaveSharedNote,
  handleExportSharedNote,
}) => {
  if (sharedNotes.length === 0) {
    return <div className="no-notes">No tienes notas compartidas</div>;
  }

  return (
    <Masonry
      breakpointCols={noteColumns}
      className="masonry-grid"
      columnClassName="masonry-grid_column"
    >
      {sharedNotes.map(note => (
        <NoteSlot key={note.id} enlarged={focusedNoteId === note.id}>
          <SharedNoteCard
            note={note}
            focusedNoteId={focusedNoteId}
            handleFocus={handleFocus}
            handleFocusIndicatorClick={handleFocusIndicatorClick}
            autoResizeTextarea={autoResizeTextarea}
            insertList={insertList}
            handleLeaveSharedNote={handleLeaveSharedNote}
            handleExportSharedNote={handleExportSharedNote}
          />
        </NoteSlot>
      ))}
    </Masonry>
  );
};

export default SharedNotesGrid;
