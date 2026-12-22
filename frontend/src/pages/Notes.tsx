import { filterNotes, initialNoteFilters, NoteFilters } from '../components/Notes/NoteSort';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import '../styles/notes.css';
import { useNotes } from '../hooks/useNotes';
import { useGroups } from '../hooks/useNoteGroups';
import { useSharedNotes } from '../hooks/useSharedNotes';
import { useUIEffects } from '../hooks/useUIEffects';
import { useTextareaResize } from '../hooks/useTextareaResize';
import { useTextEditor } from '../hooks/useTextEditor';
import { useGroupActions } from '../hooks/useGroupActions';
import { NotesProvider } from '../contexts/NotesContext';
import GroupSidebar from '../components/Notes/GroupSidebar';
import NotesContent from '../components/Notes/NotesContent';
import ShareNote from '../components/Notes/ShareNote';

// La edición inicia la retención; cualquier control de la lista la mantiene.
const isListField = (target: EventTarget | null): target is HTMLElement =>
  target instanceof HTMLElement &&
  target.matches(
    '.masonry-grid .note-content input[type="text"], .masonry-grid .note-content textarea'
  );
const listOf = (target: EventTarget | null) =>
  target instanceof HTMLElement ? target.closest('.masonry-grid') : null;

const Notes: React.FC = () => {
  // Hooks personalizados
  const {
    notes,
    newNote,
    editingNote,
    markedNotes,
    isLoading: notesLoading,
    isFetching: notesFetching,
    loadError: notesError,
    loadNotes,
    handleCreateNote,
    handleNoteChange,
    saveNote,
    handleUpdateNote,
    handleImageUpload,
    handleDeleteImage,
    handleDeleteNote,
    handleDeleteMarkedNotes,
    handleToggleMark,
    handleTogglePin: togglePin,
    setNewNote,
    setMarkedNotes,
    handleExportNote,
  } = useNotes();

  const { autoResizeTextarea } = useTextareaResize();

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
    handleTabChange: handleTabChangeBase,
    handleLeaveSharedNote,
    handleExportSharedNote,
  } = useSharedNotes();

  const {
    focusedNoteId,
    sharingNoteId,
    isExpanded,
    handleFocus,
    handleBlur,
    handleFocusIndicatorClick,
    setSharingNoteId,
    setIsExpanded,
  } = useUIEffects();

  // Custom hooks for text editing and group actions
  const { handleKeyDown, insertList } = useTextEditor({
    setNewNote,
    handleNoteChange,
  });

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

  // Tab change handler
  const handleTabChange = (tabId: string) => {
    handleTabChangeBase(tabId, loadNotes);
  };

  // Overlay click handler for closing focused notes
  const handleOverlayClick = (event: React.MouseEvent) => {
    if (focusedNoteId) {
      if (event.target === event.currentTarget) {
        handleBlur();
      }
    }
  };

  const [filters, setFilters] = useState(initialNoteFilters);
  const groupNotes = useMemo(
    () =>
      activeGroup === 'main'
        ? notes
        : notes.filter(note => groups.find(g => g.id === activeGroup)?.noteIds.includes(note.id)),
    [notes, groups, activeGroup]
  );
  const sortedNotes = useMemo(() => filterNotes(groupNotes, filters), [groupNotes, filters]);
  const [heldList, setHeldList] = useState<{
    ids: string[];
    filters: NoteFilters;
    group: string;
    tab: string;
  } | null>(null);
  useEffect(() => {
    // Retirar un elemento enfocado puede no emitir blur. El siguiente foco exterior libera la lista.
    const releaseOutside = (event: FocusEvent) => {
      if (!listOf(event.target)) setHeldList(null);
    };
    document.addEventListener('focusin', releaseOutside);
    return () => document.removeEventListener('focusin', releaseOutside);
  }, []);
  const holding =
    heldList &&
    heldList.filters === filters &&
    heldList.group === activeGroup &&
    heldList.tab === activeTab;
  const filteredNotes = useMemo(() => {
    if (!holding || !heldList) return sortedNotes;
    const current = new Map(notes.map(note => [note.id, note]));
    // Deleted notes disappear immediately; edited notes stay in their original columns.
    return heldList.ids.flatMap(id => {
      const note = current.get(id);
      return note ? [note] : [];
    });
  }, [holding, heldList, sortedNotes, notes]);
  const handleTogglePin = useCallback(
    async (id: string, event: React.MouseEvent) => {
      setHeldList(null);
      await togglePin(id, event);
    },
    [togglePin]
  );
  const holdList = (event: React.FocusEvent<HTMLDivElement>) => {
    if (!isListField(event.target) || holding) return;
    setHeldList({
      ids: sortedNotes.map(note => note.id),
      filters,
      group: activeGroup,
      tab: activeTab,
    });
  };
  const releaseList = (event: React.FocusEvent<HTMLDivElement>) => {
    if (listOf(event.target) && listOf(event.target) !== listOf(event.relatedTarget))
      setHeldList(null);
  };

  // Create context value for NotesProvider - eliminates prop drilling
  const notesContextValue = useMemo(
    () => ({
      // Shared state
      editingNote,
      markedNotes,
      activeGroup,
      groups,
      // Note manipulation
      handleNoteChange,
      saveNote,
      handleUpdateNote,
      handleDeleteNote,
      handleToggleMark,
      handleTogglePin,
      // Image functions
      handleImageUpload,
      handleDeleteImage,
      // Export
      handleExportNote,
      // Text editing
      handleKeyDown,
      insertList,
      autoResizeTextarea,
      // UI state
      focusedNoteId,
      sharingNoteId,
      setSharingNoteId,
      handleFocus,
      handleFocusIndicatorClick,
      handleBlur,
    }),
    [
      editingNote,
      markedNotes,
      activeGroup,
      groups,
      handleNoteChange,
      saveNote,
      handleUpdateNote,
      handleDeleteNote,
      handleToggleMark,
      handleTogglePin,
      handleImageUpload,
      handleDeleteImage,
      handleExportNote,
      handleKeyDown,
      insertList,
      autoResizeTextarea,
      focusedNoteId,
      sharingNoteId,
      setSharingNoteId,
      handleFocus,
      handleFocusIndicatorClick,
      handleBlur,
    ]
  );

  return (
    <NotesProvider value={notesContextValue}>
      <div className="notes-layout" onFocusCapture={holdList} onBlurCapture={releaseList}>
        {/* Sidebar */}
        <GroupSidebar
          groups={groups}
          activeGroup={activeGroup}
          onGroupSelect={handleGroupSelect}
          onDeleteGroup={handleDeleteGroup}
          onMoveGroup={handleMoveGroup}
          onEditGroup={handleEditGroup}
        >
          {groupsLoading && (
            <p role="status" aria-label="Carga de grupos personales">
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
          {!groupsLoading && !groupsError && groups.filter(g => !g.isDefault).length === 0 && (
            <p className="quiet-text">No hay grupos personales</p>
          )}
        </GroupSidebar>
        {/* Overlay for focused notes */}
        <div className={`overlay ${focusedNoteId ? 'active' : ''}`} onClick={handleOverlayClick} />

        {/* Main content */}
        <NotesContent
          // Tab state
          activeTab={activeTab}
          hasSharedNotes={hasSharedNotes}
          onTabChange={handleTabChange}
          // Group state
          activeGroup={activeGroup}
          groups={groups}
          // Marked notes
          markedNotes={markedNotes}
          onShowGroupModal={() => setShowGroupModal(true)}
          onDeleteMarkedNotes={handleDeleteMarkedNotes}
          onAddToGroup={handleAddNotesToGroup}
          onRemoveFromGroup={handleRemoveNotesFromGroup}
          // Note creation
          newNote={newNote}
          isExpanded={isExpanded}
          isLoading={notesLoading}
          listLoading={activeTab === 'my-notes' ? notesFetching : sharedLoading}
          loadError={activeTab === 'my-notes' ? notesError : sharedError}
          onRetry={activeTab === 'my-notes' ? loadNotes : loadSharedNotes}
          setNewNote={setNewNote}
          setIsExpanded={setIsExpanded}
          handleCreateNote={handleCreateNote}
          handleKeyDown={handleKeyDown}
          insertList={insertList}
          handleImageUpload={handleImageUpload}
          autoResizeTextarea={autoResizeTextarea}
          handleExportNote={handleExportNote}
          // Notes data
          notes={groupNotes}
          filteredNotes={filteredNotes}
          filters={filters}
          onFiltersChange={setFilters}
          // Shared notes
          sharedNotes={sharedNotes}
          focusedNoteId={focusedNoteId}
          handleFocus={handleFocus}
          handleFocusIndicatorClick={handleFocusIndicatorClick}
          handleLeaveSharedNote={handleLeaveSharedNote}
          handleExportSharedNote={handleExportSharedNote}
          // Modal
          showGroupModal={showGroupModal}
          editingGroup={editingGroup}
          newNoteGroup={newNoteGroup}
          setNoteNewGroup={setNoteNewGroup}
          setEditingGroup={setEditingGroup}
          setShowGroupModal={setShowGroupModal}
          onSaveGroup={handleSaveGroup}
        />
      </div>
      {/* Fuera de la lista: escribir aquí no la retiene */}
      {sharingNoteId && notes.some(note => note.id === sharingNoteId) && (
        <ShareNote
          key={sharingNoteId}
          noteId={sharingNoteId}
          onClose={() => setSharingNoteId(null)}
        />
      )}
    </NotesProvider>
  );
};

export default Notes;
