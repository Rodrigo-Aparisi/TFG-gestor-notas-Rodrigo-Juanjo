import type { DraftNote } from '../../types';
import React from 'react';
import { Note, Group, SharedNote } from '../../types';
import NoteTabs from './NoteTabs';
import BulkActionsMenu from './BulkActionsMenu';
import CreateNoteForm from './CreateNoteForm';
import NotesGrid from './NotesGrid';
import NotesSkeleton from './NotesSkeleton';
import SharedNotesGrid from './SharedNotesGrid';
import NoteSort, { NoteFilters } from './NoteSort';
import GroupModal from './GroupModal';

interface NotesContentProps {
  // Tab state
  activeTab: string;
  hasSharedNotes: boolean;
  onTabChange: (tabId: string) => void;

  // Group state
  activeGroup: string;
  groups: Group[];

  // Marked notes actions
  markedNotes: string[];
  onShowGroupModal: () => void;
  onDeleteMarkedNotes: () => Promise<void>;
  onAddToGroup: (groupId: string) => Promise<void>;
  onRemoveFromGroup: (groupId: string) => Promise<void>;

  // Note creation
  newNote: DraftNote;
  isExpanded: boolean;
  isLoading: boolean;
  listLoading: boolean;
  loadError: string;
  onRetry: () => Promise<void>;
  setNewNote: React.Dispatch<React.SetStateAction<DraftNote>>;
  setIsExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  handleCreateNote: () => Promise<boolean>;
  handleKeyDown: (
    e: React.KeyboardEvent<HTMLTextAreaElement>,
    noteId: string,
    isNewNote?: boolean
  ) => void;
  insertList: (noteId: string, type: 'bullet' | 'number', isNewNote?: boolean) => void;
  handleImageUpload: (e: React.ChangeEvent<HTMLInputElement>, noteId: string) => Promise<void>;
  autoResizeTextarea: (element: HTMLTextAreaElement) => void;
  handleExportNote: (format: string, noteId?: string) => void;

  // Notes data
  notes: Note[];
  filteredNotes: Note[];
  filters: NoteFilters;
  onFiltersChange: React.Dispatch<React.SetStateAction<NoteFilters>>;

  // Shared notes
  sharedNotes: SharedNote[];
  focusedNoteId: string | null;
  handleFocus: (id: string, event: React.MouseEvent<HTMLDivElement>) => void;
  handleFocusIndicatorClick: (event: React.MouseEvent, id: string) => void;
  handleLeaveSharedNote: (noteId: string) => Promise<boolean>;
  handleExportSharedNote: (format: string, noteData: string | SharedNote) => void;

  // Modal state
  showGroupModal: boolean;
  editingGroup: Group | null;
  newNoteGroup: { name: string; color: string };
  setNoteNewGroup: React.Dispatch<React.SetStateAction<{ name: string; color: string }>>;
  setEditingGroup: React.Dispatch<React.SetStateAction<Group | null>>;
  setShowGroupModal: React.Dispatch<React.SetStateAction<boolean>>;
  onSaveGroup: () => Promise<void>;
}

/**
 * NotesContent - Main content area of the Notes page
 * Contains tabs, note creation form, note grids, and group modal
 */
const NotesContent: React.FC<NotesContentProps> = ({
  // Tab state
  activeTab,
  hasSharedNotes,
  onTabChange,
  // Group state
  activeGroup,
  groups,
  // Marked notes
  markedNotes,
  onShowGroupModal,
  onDeleteMarkedNotes,
  onAddToGroup,
  onRemoveFromGroup,
  // Note creation
  newNote,
  isExpanded,
  isLoading,
  listLoading,
  loadError,
  onRetry,
  setNewNote,
  setIsExpanded,
  handleCreateNote,
  handleKeyDown,
  insertList,
  handleImageUpload,
  autoResizeTextarea,
  handleExportNote,
  // Notes data
  notes,
  filteredNotes,
  filters,
  onFiltersChange,
  // Shared notes
  sharedNotes,
  focusedNoteId,
  handleFocus,
  handleFocusIndicatorClick,
  handleLeaveSharedNote,
  handleExportSharedNote,
  // Modal
  showGroupModal,
  editingGroup,
  newNoteGroup,
  setNoteNewGroup,
  setEditingGroup,
  setShowGroupModal,
  onSaveGroup,
}) => {
  // Get notes for current group
  const getNotesForGroup = (notesList: Note[]) => {
    if (activeGroup === 'main') return notesList;

    const currentGroup = groups.find(g => g.id === activeGroup);
    if (!currentGroup || !Array.isArray(currentGroup.noteIds)) return [];

    return notesList.filter(note => currentGroup.noteIds.includes(note.id.toString()));
  };

  // Close modal handler
  const handleCloseModal = () => {
    setShowGroupModal(false);
    setEditingGroup(null);
    setNoteNewGroup({ name: '', color: '#f1c40f' });
  };

  return (
    <div className="notes-main">
      {listLoading && (
        <p
          role="status"
          className="sr-only"
          aria-label={`Carga de ${activeTab === 'my-notes' ? 'notas' : 'notas compartidas'}`}
        >
          Cargando {activeTab === 'my-notes' ? 'notas' : 'notas compartidas'}...
        </p>
      )}
      {loadError && (
        <div role="alert">
          <p>{loadError}</p>
          <button
            type="button"
            aria-label={`Reintentar ${activeTab === 'my-notes' ? 'notas' : 'notas compartidas'}`}
            onClick={() => void onRetry()}
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Tabs */}
      <NoteTabs activeTab={activeTab} hasSharedNotes={hasSharedNotes} onTabChange={onTabChange} />

      {/* Active group header */}
      {activeGroup && (
        <h1 className="active-group-header">
          {groups.find(g => g.id === activeGroup)?.name || 'Todas las notas'}
        </h1>
      )}

      {/* Bulk actions menu */}
      <BulkActionsMenu
        markedNotes={markedNotes}
        groups={groups}
        activeGroup={activeGroup}
        onShowGroupModal={onShowGroupModal}
        onDeleteMarkedNotes={onDeleteMarkedNotes}
        onAddToGroup={onAddToGroup}
        onRemoveFromGroup={onRemoveFromGroup}
      />

      {/* Note creation form (only for my-notes tab) */}
      {activeTab === 'my-notes' && (
        <div className="note-tools-container">
          <CreateNoteForm
            newNote={newNote}
            isExpanded={isExpanded}
            isLoading={isLoading}
            setNewNote={setNewNote}
            setIsExpanded={setIsExpanded}
            handleCreateNote={handleCreateNote}
            handleKeyDown={handleKeyDown}
            insertList={insertList}
            handleImageUpload={handleImageUpload}
            autoResizeTextarea={autoResizeTextarea}
            handleExportNote={handleExportNote}
          />

          <NoteSort notes={notes} filters={filters} onFiltersChange={onFiltersChange} />
        </div>
      )}

      {/* Notes grid */}
      {activeTab !== 'my-notes' && listLoading && sharedNotes.length === 0 && <NotesSkeleton />}
      {activeTab === 'my-notes'
        ? (!loadError || notes.length > 0) && (
            <NotesGrid
              notes={getNotesForGroup(filteredNotes)}
              isLoading={listLoading && notes.length === 0}
              emptyText={
                getNotesForGroup(notes).length > 0
                  ? 'Ninguna nota coincide con la búsqueda o los filtros'
                  : activeGroup === 'main'
                    ? undefined
                    : 'Este grupo no tiene notas'
              }
            />
          )
        : ((!listLoading && !loadError) || sharedNotes.length > 0) && (
            <SharedNotesGrid
              sharedNotes={sharedNotes}
              focusedNoteId={focusedNoteId}
              handleFocus={handleFocus}
              handleFocusIndicatorClick={handleFocusIndicatorClick}
              autoResizeTextarea={autoResizeTextarea}
              insertList={insertList}
              handleLeaveSharedNote={handleLeaveSharedNote}
              handleExportSharedNote={handleExportSharedNote}
            />
          )}

      {/* Group modal */}
      {showGroupModal && (
        <GroupModal
          isEdit={!!editingGroup}
          group={editingGroup || undefined}
          newGroup={newNoteGroup}
          setNewGroup={setNoteNewGroup}
          onClose={handleCloseModal}
          onCreateGroup={onSaveGroup}
          onUpdateGroup={undefined}
        />
      )}
    </div>
  );
};

export default NotesContent;
