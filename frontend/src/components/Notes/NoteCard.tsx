import React from 'react';
import { useNotesContext } from '../../contexts/NotesContext';
import { Note } from '../../types';
import { InboxActions } from '../Inbox/InboxActions';
import NoteTile from './NoteTile';

/** Una nota propia en la lista. */
const NoteCard: React.FC<{ note: Note; row?: boolean; current?: boolean }> = ({
  note,
  row = false,
  current = false,
}) => {
  const {
    markedNotes,
    activeGroup,
    groups,
    openNote,
    setSharingNoteId,
    handleDeleteNote,
    handleExportNote,
    handleToggleMark,
    handleTogglePin,
    inbox,
  } = useNotesContext();
  const accent =
    activeGroup === 'main' ? undefined : groups.find(group => group.id === activeGroup)?.color;
  const selecting = markedNotes.length > 0;
  const folders = groups.filter(
    group => !group.isDefault && group.id !== activeGroup && group.noteIds?.includes(note.id)
  );

  return (
    <NoteTile
      note={note}
      onOpen={openNote}
      image={note.images?.[0]}
      accent={row ? undefined : accent}
      row={row}
      current={current}
      footer={folders.map(folder => (
        <span key={folder.id} className="note-folder">
          <span className="note-folder-dot" style={{ backgroundColor: folder.color }} />
          {folder.name}
        </span>
      ))}
      actions={note.inbox && inbox && !selecting && <InboxActions note={note} actions={inbox} />}
      pinned={note.is_pinned}
      onTogglePin={() => void handleTogglePin(note.id)}
      marked={markedNotes.includes(note.id)}
      onToggleMark={selecting ? () => void handleToggleMark(note.id) : undefined}
      menu={[
        ...(selecting
          ? []
          : [{ label: 'Seleccionar varias', onSelect: () => void handleToggleMark(note.id) }]),
        { label: 'Compartir', onSelect: () => setSharingNoteId(note.id) },
        { label: 'Imprimir / PDF', onSelect: () => handleExportNote('pdf', note.id) },
        { label: 'Descargar TXT', onSelect: () => handleExportNote('txt', note.id) },
        {
          label: 'Mover a la papelera',
          danger: true,
          onSelect: () => void handleDeleteNote(note.id),
        },
      ]}
    />
  );
};

export default NoteCard;
