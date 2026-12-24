import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import '../styles/notes.css';
import NoteReminder from '../components/Notes/NoteReminder';
import NotesContent from '../components/Notes/NotesContent';
import { filterNotes, initialNoteFilters } from '../components/Notes/NoteSort';
import PersonalEditor from '../components/Notes/PersonalEditor';
import ShareNote from '../components/Notes/ShareNote';
import { useFolders } from '../contexts/FoldersContext';
import { NotesProvider } from '../contexts/NotesContext';
import { useGroupActions } from '../hooks/useGroupActions';
import { useHeldOrder } from '../hooks/useHeldOrder';
import { queuedFolder, useNoteFolders } from '../hooks/useNoteFolders';
import { useNoteView, useRoomForPanel } from '../hooks/useNoteView';
import { useNotes } from '../hooks/useNotes';
import { useOpenedNote } from '../hooks/useOpenedNote';
import { useOpenNote } from '../hooks/useOpenNote';
import { useNoteLinks } from '../hooks/useNoteLinks';
import { useNoteReminders } from '../hooks/useNoteReminders';
import { NEW_REMINDER, useOpenReminder } from '../hooks/useOpenReminder';
import type { ReminderDraft } from '../components/Reminders/reminderForm';
import { isNewNoteId } from '../services/draftStore';
import { Note } from '../types';
import { noteTitle } from '../utils/noteTitle';

const blankNote = (id: string): Note => ({
  id,
  title: '',
  content: '',
  user_id: '',
  is_pinned: false,
  is_marked: false,
  color: null,
  created_at: '',
  updated_at: '',
  images: [],
});

const Notes: React.FC = () => {
  const {
    groups,
    activeGroup,
    showGroupModal,
    newNoteGroup,
    handleCreateGroup,
    setShowGroupModal,
    setNoteNewGroup,
    handleAddNoteToGroup,
    handleRemoveNoteFromGroup,
  } = useFolders();

  const openNote = useOpenNote();
  const [folderFor, setFolderFor] = useState<string | null>(null);
  const noteFolders = useNoteFolders({
    openId: openNote.id,
    folderId: new URLSearchParams(useLocation().search).get('group'),
    groups,
    add: handleAddNoteToGroup,
    remove: handleRemoveNoteFromGroup,
    onNewFolder: noteId => {
      setFolderFor(noteId);
      setShowGroupModal(true);
    },
  });

  const {
    notes,
    drafts,
    showSaved,
    closing,
    markedNotes,
    isFetching: notesFetching,
    loadError: notesError,
    loadNotes,
    handleAddImage,
    handleDeleteImage,
    handleDeleteNote,
    handleDeleteMarkedNotes,
    handleToggleMark,
    clearMarks,
    handleTogglePin,
    setMarkedNotes,
    handleExportNote,
  } = useNotes((newId, note, queued) => void noteFolders.placeCreated(newId, note, queued));

  const { handleSaveGroup, handleAddNotesToGroup, handleRemoveNotesFromGroup } = useGroupActions({
    markedNotes,
    setMarkedNotes,
    loadNotes,
    handleCreateGroup,
    handleAddNoteToGroup,
    handleRemoveNoteFromGroup,
    setShowGroupModal,
    setNoteNewGroup,
  });

  // Creada desde una nota, la carpeta es para esa nota; desde la selección, para las marcadas.
  useEffect(() => {
    if (!showGroupModal) setFolderFor(null);
  }, [showGroupModal]);
  const saveGroup = useCallback(async () => {
    if (folderFor) await handleCreateGroup([folderFor]);
    else await handleSaveGroup();
  }, [folderFor, handleCreateGroup, handleSaveGroup]);

  const [sharingNoteId, setSharingNoteId] = useState<string | null>(null);
  const [remind, setRemind] = useState<{ title: string; draft?: ReminderDraft } | null>(null);
  const openReminder = useOpenReminder();

  const opened = useOpenedNote({
    openNote,
    idOf: drafts.idOf,
    notes,
    blank: blankNote,
    ready: !notesFetching && !notesError,
  });

  const savedId = opened && !isNewNoteId(opened.id) ? opened.id : null;
  const noteReminders = useNoteReminders(savedId);

  const [view, setView] = useNoteView();
  const room = useRoomForPanel();
  /** En la lista del escritorio la nota se abre al lado, con la lista a la vista. */
  const beside = view === 'list' && room;

  const [filters, setFilters] = useState(initialNoteFilters);
  const groupNotes = useMemo(
    () =>
      activeGroup === 'main'
        ? notes
        : notes.filter(
            note =>
              groups.find(g => g.id === activeGroup)?.noteIds.includes(note.id) ||
              queuedFolder(note.id) === activeGroup
          ),
    [notes, groups, activeGroup]
  );
  const links = useNoteLinks();
  const sortedNotes = useMemo(
    () => filterNotes(groupNotes, filters),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- los nombres de los enlaces también se buscan
    [groupNotes, filters, links]
  );
  const filteredNotes = useHeldOrder(
    sortedNotes,
    groupNotes,
    !!opened && !notesFetching,
    `${activeGroup}|${JSON.stringify(filters)}|${beside ? openNote.key : ''}`,
    !beside
  );

  const { open } = openNote;
  const contextValue = useMemo(
    () => ({
      markedNotes,
      activeGroup,
      groups,
      openNote: open,
      handleDeleteNote,
      handleToggleMark,
      handleTogglePin,
      handleExportNote,
      sharingNoteId,
      setSharingNoteId,
    }),
    [
      markedNotes,
      activeGroup,
      groups,
      open,
      handleDeleteNote,
      handleToggleMark,
      handleTogglePin,
      handleExportNote,
      sharingNoteId,
    ]
  );

  return (
    <NotesProvider value={contextValue}>
      <div className="notes-layout">
        <NotesContent
          activeGroup={activeGroup}
          groups={groups}
          markedNotes={markedNotes}
          onClearMarks={() => void clearMarks()}
          onShowGroupModal={() => setShowGroupModal(true)}
          onDeleteMarkedNotes={handleDeleteMarkedNotes}
          onAddToGroup={handleAddNotesToGroup}
          onRemoveFromGroup={handleRemoveNotesFromGroup}
          listLoading={notesFetching}
          loadError={notesError}
          onRetry={loadNotes}
          notes={groupNotes}
          filteredNotes={filteredNotes}
          filters={filters}
          onFiltersChange={setFilters}
          view={view}
          onViewChange={setView}
          currentId={beside ? opened?.id : undefined}
          showGroupModal={showGroupModal}
          newNoteGroup={newNoteGroup}
          setNoteNewGroup={setNoteNewGroup}
          setShowGroupModal={setShowGroupModal}
          onSaveGroup={saveGroup}
        />

        {opened && openNote.key && (
          <PersonalEditor
            key={openNote.key}
            note={opened}
            editorKey={openNote.key}
            drafts={drafts}
            closing={closing}
            onClose={openNote.close}
            variant={beside ? 'panel' : 'window'}
            folders={noteFolders.namesFor(opened.id, openNote.key)}
            folderMenu={noteFolders.menuFor(opened.id)}
            onAddImage={handleAddImage}
            onDeleteImage={handleDeleteImage}
            onTogglePin={id => void handleTogglePin(id)}
            onShare={setSharingNoteId}
            onSelect={id => {
              openNote.close();
              if (!markedNotes.includes(id)) void handleToggleMark(id);
            }}
            notes={notes}
            onFollow={openNote.follow}
            reminders={noteReminders}
            onOpenReminder={openReminder.open}
            onRemind={(title, draft) => {
              setRemind({ title, draft });
              openReminder.open(NEW_REMINDER);
            }}
            onRestored={showSaved}
            onExport={handleExportNote}
            onDelete={id => void handleDeleteNote(id)}
          />
        )}
      </div>

      {sharingNoteId && notes.some(note => note.id === sharingNoteId) && (
        <ShareNote
          key={sharingNoteId}
          noteId={sharingNoteId}
          onClose={() => setSharingNoteId(null)}
        />
      )}
      {openReminder.id !== null && opened && savedId && (
        <NoteReminder
          opened={openReminder}
          noteId={savedId}
          title={remind?.title ?? noteTitle(opened)}
          draft={remind?.draft ?? null}
          data={noteReminders}
        />
      )}
    </NotesProvider>
  );
};

export default Notes;
