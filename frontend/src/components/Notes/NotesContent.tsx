import React from 'react';
import { Note, Group, SharedNote } from '../../types';
import NoteTabs from './NoteTabs';
import BulkActionsMenu from './BulkActionsMenu';
import NotesGrid from './NotesGrid';
import NotesSkeleton from './NotesSkeleton';
import SharedNotesGrid from './SharedNotesGrid';
import NoteSort, { NoteFilters } from './NoteSort';
import GroupModal from './GroupModal';
import { LocalIcon } from '../LocalIcon';
import { NoteView } from '../../hooks/useNoteView';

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
  onClearMarks: () => void;
  onShowGroupModal: () => void;
  onDeleteMarkedNotes: () => Promise<void>;
  onAddToGroup: (groupId: string) => Promise<void>;
  onRemoveFromGroup: (groupId: string) => Promise<void>;

  // Abrir y crear
  onNewNote: () => void;
  onOpen: (id: string) => void;

  // Carga
  listLoading: boolean;
  loadError: string;
  onRetry: () => Promise<void>;

  // Notes data
  notes: Note[];
  filteredNotes: Note[];
  filters: NoteFilters;
  onFiltersChange: React.Dispatch<React.SetStateAction<NoteFilters>>;
  view: NoteView;
  onViewChange: (view: NoteView) => void;
  /** La nota que se ve al lado de la lista. */
  currentId?: string;

  // Shared notes
  sharedNotes: SharedNote[];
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
 * Contains tabs, note grids, and group modal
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
  onClearMarks,
  onShowGroupModal,
  onDeleteMarkedNotes,
  onAddToGroup,
  onRemoveFromGroup,
  onNewNote,
  onOpen,
  listLoading,
  loadError,
  onRetry,
  // Notes data
  notes,
  filteredNotes,
  filters,
  onFiltersChange,
  view,
  onViewChange,
  currentId,
  // Shared notes
  sharedNotes,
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
        onClear={onClearMarks}
        onShowGroupModal={onShowGroupModal}
        onDeleteMarkedNotes={onDeleteMarkedNotes}
        onAddToGroup={onAddToGroup}
        onRemoveFromGroup={onRemoveFromGroup}
      />

      {/* Create and search (only for my-notes tab) */}
      {activeTab === 'my-notes' && (
        <div className="note-tools-container">
          <button type="button" className="new-note-button btn-primary" onClick={onNewNote}>
            Nueva nota
          </button>

          <NoteSort notes={notes} filters={filters} onFiltersChange={onFiltersChange}>
            <button
              type="button"
              className="view-button"
              aria-label={view === 'list' ? 'Ver como tablero' : 'Ver como lista'}
              title={view === 'list' ? 'Ver como tablero' : 'Ver como lista'}
              onClick={() => onViewChange(view === 'list' ? 'board' : 'list')}
            >
              <LocalIcon className={`fas fa-${view === 'list' ? 'th-large' : 'list'}`} />
            </button>
          </NoteSort>
        </div>
      )}

      {/* Notes grid */}
      {activeTab !== 'my-notes' && listLoading && sharedNotes.length === 0 && <NotesSkeleton />}
      {activeTab === 'my-notes'
        ? (!loadError || notes.length > 0) && (
            <NotesGrid
              notes={getNotesForGroup(filteredNotes)}
              isLoading={listLoading && notes.length === 0}
              view={view}
              currentId={currentId}
              emptyText={
                getNotesForGroup(notes).length > 0
                  ? 'Ninguna nota coincide con la búsqueda o los filtros'
                  : activeGroup === 'main'
                    ? undefined
                    : 'Esta carpeta no tiene notas'
              }
            />
          )
        : ((!listLoading && !loadError) || sharedNotes.length > 0) && (
            <SharedNotesGrid
              sharedNotes={sharedNotes}
              onOpen={onOpen}
              onLeave={handleLeaveSharedNote}
              onExport={handleExportSharedNote}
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
