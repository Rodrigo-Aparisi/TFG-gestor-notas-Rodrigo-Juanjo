import React from 'react';
import { Note, Group } from '../../types';
import BulkActionsMenu from './BulkActionsMenu';
import NotesGrid from './NotesGrid';
import NoteSort, { NoteFilters } from './NoteSort';
import { FolderMenu } from './FolderMenu';
import { FolderStrip } from './FolderStrip';
import GroupModal from './GroupModal';
import { LocalIcon } from '../LocalIcon';
import { InstallNotice } from '../Phone/Install';
import { PhoneStrip } from '../Phone/PhoneStrip';
import { installed, phone } from '../../services/offline/phone';
import { NoteView } from '../../hooks/useNoteView';

interface NotesContentProps {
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

  // Modal state
  showGroupModal: boolean;
  newNoteGroup: { name: string; color: string };
  setNoteNewGroup: React.Dispatch<React.SetStateAction<{ name: string; color: string }>>;
  setShowGroupModal: React.Dispatch<React.SetStateAction<boolean>>;
  onSaveGroup: () => Promise<void>;
}

/**
 * NotesContent - Main content area of the Notes page
 * Contains the note grid and the folder modal
 */
const NotesContent: React.FC<NotesContentProps> = ({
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
  // Modal
  showGroupModal,
  newNoteGroup,
  setNoteNewGroup,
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

  const folder = groups.find(g => g.id === activeGroup);

  // Instalada pero sin copia: sin conexión no hay nada que enseñar.
  const noCopy = phone.state().mode === 'off' && installed() && !navigator.onLine;

  // Close modal handler
  const handleCloseModal = () => {
    setShowGroupModal(false);
    setNoteNewGroup({ name: '', color: '#f1c40f' });
  };

  return (
    <div className="notes-main">
      {listLoading && (
        <p role="status" className="sr-only" aria-label="Carga de notas">
          Cargando notas...
        </p>
      )}
      {loadError && (
        <div role="alert">
          {noCopy ? (
            <>
              <h2>Aquí no hay notas guardadas</h2>
              <p>Has elegido no guardar copia en este teléfono. Se verán al volver la conexión.</p>
            </>
          ) : (
            <p>{loadError}</p>
          )}
          <button type="button" aria-label="Reintentar notas" onClick={() => void onRetry()}>
            Reintentar
          </button>
        </div>
      )}

      <FolderStrip />

      <div className="folder-header">
        <h1 className="active-group-header">{folder?.name || 'Todas las notas'}</h1>
        {folder && !folder.isDefault && <FolderMenu folder={folder} />}
      </div>

      <InstallNotice />
      <PhoneStrip />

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

      {/* Search and view */}
      <div className="note-tools-container">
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

      {/* Notes grid */}
      {(!loadError || notes.length > 0) && (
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
      )}

      {/* Group modal */}
      {showGroupModal && (
        <GroupModal
          isEdit={false}
          newGroup={newNoteGroup}
          setNewGroup={setNoteNewGroup}
          onClose={handleCloseModal}
          onCreateGroup={onSaveGroup}
        />
      )}
    </div>
  );
};

export default NotesContent;
