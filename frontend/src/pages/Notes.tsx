import React, { useMemo } from 'react';
import { useEffect } from 'react';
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

const Notes: React.FC = () => {
  // Hooks personalizados
  const {
    notes,
    newNote,
    editingNote,
    markedNotes,
    filteredNotes,
    isLoading: notesLoading,
    isFetching: notesFetching,
    loadError: notesError,
    sortKey,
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
    handleTogglePin,
    setNewNote,
    setMarkedNotes,
    handleFilteredNotes,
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
    handleDeleteMarkedNotesWithClear,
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
    handleDeleteMarkedNotes,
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

  // Efecto para sincronizar notas marcadas solo cuando es necesario
  useEffect(() => {
    // Cuando cambia el grupo activo, actualiza las notas filtradas
    if (activeGroup === 'main') {
      // Solo actualizar si realmente hay un cambio
      if (JSON.stringify(filteredNotes) !== JSON.stringify(notes)) {
        handleFilteredNotes(notes);
      }
    } else {
      const currentGroup = groups.find(g => g.id === activeGroup);
      if (!currentGroup || !currentGroup.noteIds || currentGroup.noteIds.length === 0) {
        // Si el grupo está vacío o no existe, establecer notas filtradas como array vacío
        if (filteredNotes.length > 0) {
          handleFilteredNotes([]);
        }
      } else {
        // Filtrar las notas que pertenecen al grupo
        const groupNotes = notes.filter(note => currentGroup.noteIds.includes(note.id.toString()));

        // Solo actualizar si realmente hay un cambio
        if (JSON.stringify(filteredNotes) !== JSON.stringify(groupNotes)) {
          handleFilteredNotes(groupNotes);
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- filteredNotes cambia dentro del propio efecto: añadirlo cambia cuándo corre. Se revisa en C.
  }, [activeGroup, groups, notes]);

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
      <div className="notes-layout">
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
            <p>No hay grupos personales</p>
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
          onDeleteMarkedNotes={handleDeleteMarkedNotesWithClear}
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
          notes={notes}
          filteredNotes={filteredNotes}
          sortKey={sortKey}
          onNotesFiltered={handleFilteredNotes}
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
    </NotesProvider>
  );
};

export default Notes;
