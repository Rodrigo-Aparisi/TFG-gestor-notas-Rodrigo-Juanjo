import React, { useMemo, useState } from 'react';
import '../styles/notes.css';
import GroupSidebar from '../components/Notes/GroupSidebar';
import NoteReminder from '../components/Notes/NoteReminder';
import NotesContent from '../components/Notes/NotesContent';
import { filterNotes, initialNoteFilters } from '../components/Notes/NoteSort';
import PersonalEditor from '../components/Notes/PersonalEditor';
import SharedEditor from '../components/Notes/SharedEditor';
import ShareNote from '../components/Notes/ShareNote';
import { NotesProvider } from '../contexts/NotesContext';
import { useGroupActions } from '../hooks/useGroupActions';
import { useHeldOrder } from '../hooks/useHeldOrder';
import { useNoteDrafts } from '../hooks/useNoteDrafts';
import { useGroups } from '../hooks/useNoteGroups';
import { useNotes } from '../hooks/useNotes';
import { useOpenedNote } from '../hooks/useOpenedNote';
import { useOpenNote } from '../hooks/useOpenNote';
import { useSharedNotes } from '../hooks/useSharedNotes';
import { Note, SharedNote } from '../types';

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
    notes,
    drafts,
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
  } = useNotes();

  const {
    groups,
    isLoading: groupsLoading,
    loadError: groupsError,
    fetchGroups,
    activeGroup,
    showGroupModal,
    newNoteGroup,
    handleGroupSelect,
    handleCreateGroup,
    handleDeleteGroup,
    setShowGroupModal,
    setNoteNewGroup,
    handleMoveGroup,
    handleAddNoteToGroup,
    handleRemoveNoteFromGroup,
    handleUpdateGroup,
  } = useGroups();

  const {
    activeTab,
    hasSharedNotes,
    sharedNotes,
    isLoading: sharedLoading,
    loadError: sharedError,
    loadSharedNotes,
    handleTabChange,
    handleLeaveSharedNote,
    handleExportSharedNote,
    saveSharedNote,
  } = useSharedNotes();
  const sharedDrafts = useNoteDrafts<SharedNote>(saveSharedNote, 'shared');

  const {
    editingGroup,
    setEditingGroup,
    handleEditGroup,
    handleSaveGroup,
    handleAddNotesToGroup,
    handleRemoveNotesFromGroup,
  } = useGroupActions({
    markedNotes,
    setMarkedNotes,
    loadNotes,
    handleCreateGroup,
    handleUpdateGroup,
    handleAddNoteToGroup,
    handleRemoveNoteFromGroup,
    setShowGroupModal,
    setNoteNewGroup,
    newNoteGroup,
  });

  const [sharingNoteId, setSharingNoteId] = useState<string | null>(null);
  const [remindTitle, setRemindTitle] = useState<string | null>(null);

  const openNote = useOpenNote();
  const sharedOpen = sharedNotes.find(note => note.id === openNote.id);
  const opened = useOpenedNote({
    openNote,
    idOf: drafts.idOf,
    notes,
    blank: blankNote,
    ready: !notesFetching && !notesError && !sharedLoading && !sharedError,
    elsewhere: id => sharedNotes.some(note => note.id === id),
  });

  const [filters, setFilters] = useState(initialNoteFilters);
  const groupNotes = useMemo(
    () =>
      activeGroup === 'main'
        ? notes
        : notes.filter(note => groups.find(g => g.id === activeGroup)?.noteIds.includes(note.id)),
    [notes, groups, activeGroup]
  );
  const sortedNotes = useMemo(() => filterNotes(groupNotes, filters), [groupNotes, filters]);
  const filteredNotes = useHeldOrder(
    sortedNotes,
    groupNotes,
    !!opened && !notesFetching,
    `${activeGroup}|${JSON.stringify(filters)}`,
    true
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
  const mine = activeTab === 'my-notes';

  return (
    <NotesProvider value={contextValue}>
      <div className="notes-layout">
        <GroupSidebar
          groups={groups}
          activeGroup={activeGroup}
          onGroupSelect={handleGroupSelect}
          onDeleteGroup={handleDeleteGroup}
          onMoveGroup={handleMoveGroup}
          onEditGroup={handleEditGroup}
          loaded={!groupsLoading && !groupsError}
        >
          {groupsLoading && (
            <p role="status" className="sr-only" aria-label="Carga de grupos personales">
              Cargando grupos personales...
            </p>
          )}
          {groupsError && (
            <div role="alert">
              <p>{groupsError}</p>
              <button
                type="button"
                aria-label="Reintentar grupos personales"
                onClick={() => void fetchGroups()}
              >
                Reintentar
              </button>
            </div>
          )}
        </GroupSidebar>

        <NotesContent
          activeTab={activeTab}
          hasSharedNotes={hasSharedNotes}
          onTabChange={tab => handleTabChange(tab, loadNotes)}
          activeGroup={activeGroup}
          groups={groups}
          markedNotes={markedNotes}
          onClearMarks={() => void clearMarks()}
          onShowGroupModal={() => setShowGroupModal(true)}
          onDeleteMarkedNotes={handleDeleteMarkedNotes}
          onAddToGroup={handleAddNotesToGroup}
          onRemoveFromGroup={handleRemoveNotesFromGroup}
          onNewNote={openNote.create}
          onOpen={open}
          listLoading={mine ? notesFetching : sharedLoading}
          loadError={mine ? notesError : sharedError}
          onRetry={mine ? loadNotes : loadSharedNotes}
          notes={groupNotes}
          filteredNotes={filteredNotes}
          filters={filters}
          onFiltersChange={setFilters}
          sharedNotes={sharedNotes}
          handleLeaveSharedNote={handleLeaveSharedNote}
          handleExportSharedNote={handleExportSharedNote}
          showGroupModal={showGroupModal}
          editingGroup={editingGroup}
          newNoteGroup={newNoteGroup}
          setNoteNewGroup={setNoteNewGroup}
          setEditingGroup={setEditingGroup}
          setShowGroupModal={setShowGroupModal}
          onSaveGroup={handleSaveGroup}
        />
      </div>

      {opened && openNote.key && (
        <PersonalEditor
          note={opened}
          editorKey={openNote.key}
          drafts={drafts}
          closing={closing}
          onClose={openNote.close}
          folders={groups.filter(g => g.noteIds?.includes(opened.id)).map(g => g.name)}
          onAddImage={handleAddImage}
          onDeleteImage={handleDeleteImage}
          onTogglePin={id => void handleTogglePin(id)}
          onShare={setSharingNoteId}
          onSelect={id => {
            openNote.close();
            if (!markedNotes.includes(id)) void handleToggleMark(id);
          }}
          onRemind={setRemindTitle}
          onExport={handleExportNote}
          onDelete={id => void handleDeleteNote(id)}
        />
      )}
      {!opened && sharedOpen && (
        <SharedEditor
          note={sharedOpen}
          drafts={sharedDrafts}
          onClose={openNote.close}
          onLeave={handleLeaveSharedNote}
          onExport={handleExportSharedNote}
        />
      )}
      {sharingNoteId && notes.some(note => note.id === sharingNoteId) && (
        <ShareNote
          key={sharingNoteId}
          noteId={sharingNoteId}
          onClose={() => setSharingNoteId(null)}
        />
      )}
      {remindTitle !== null && (
        <NoteReminder title={remindTitle} onClose={() => setRemindTitle(null)} />
      )}
    </NotesProvider>
  );
};

export default Notes;
