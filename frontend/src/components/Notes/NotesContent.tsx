import React from 'react';
import { FaCheckCircle, FaInbox } from 'react-icons/fa';
import { Link } from 'react-router-dom';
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
import { ProposalsStrip } from '../Proposals/ProposalsStrip';
import { installed, phone } from '../../services/offline/phone';
import type { InboxActions } from '../../hooks/useInbox';
import { NoteView } from '../../hooks/useNoteView';
import { PasteButton } from '../Inbox/PasteButton';
import '../../styles/inbox.css';

interface NotesContentProps {
  // Group state
  activeGroup: string;
  groups: Group[];

  // Marked notes actions
  markedNotes: string[];
  onClearMarks: () => void;
  onShowGroupModal: () => void;
  onDeleteMarkedNotes: () => Promise<unknown>;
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
  /** Cuántas cosas hay en la bandeja, las que salen en la búsqueda y cómo pegar otra. */
  inbox?: { count: number; found: Note[]; onPaste: InboxActions['paste'] };
  /** Las notas del día que salen en la búsqueda. */
  diaryFound?: Note[];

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
  inbox,
  diaryFound,
  // Modal
  showGroupModal,
  newNoteGroup,
  setNoteNewGroup,
  setShowGroupModal,
  onSaveGroup,
}) => {
  const folder = groups.find(g => g.id === activeGroup);
  const inInbox = activeGroup === 'inbox';
  // Con resultados solo en la bandeja o en el diario, decir encima que nada coincide confunde.
  const onlyElsewhere =
    notes.length > 0 && !filteredNotes.length && !!(inbox?.found.length || diaryFound?.length);
  const count = inbox?.count ?? 0;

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
              <p>
                Has elegido no guardar copia en este dispositivo. Se verán al volver la conexión.
              </p>
            </>
          ) : (
            <p>{loadError}</p>
          )}
          <button type="button" aria-label="Reintentar notas" onClick={() => void onRetry()}>
            Reintentar
          </button>
        </div>
      )}

      <FolderStrip captured={count} />

      <div className="folder-header">
        <h1 className="active-group-header">
          {inInbox ? 'Bandeja' : folder?.name || 'Todas las notas'}
        </h1>
        {inInbox && inbox && <PasteButton onPaste={inbox.onPaste} />}
        {folder && !folder.isDefault && <FolderMenu folder={folder} />}
      </div>

      <InstallNotice />
      <PhoneStrip />
      {/* Mientras se busca, los avisos no se ponen delante de lo encontrado */}
      {!filters.searchText && <ProposalsStrip />}
      {activeGroup === 'main' && count > 0 && !filters.searchText && (
        <Link to="/notes?group=inbox" className="phone-strip inbox-strip">
          <FaInbox aria-hidden />
          <span>{count === 1 ? '1 cosa' : `${count} cosas`} en la bandeja</span>
          <b>Ordenar</b>
        </Link>
      )}

      {/* Bulk actions menu */}
      <BulkActionsMenu
        markedNotes={markedNotes}
        groups={groups}
        activeGroup={activeGroup}
        onClear={onClearMarks}
        onShowGroupModal={onShowGroupModal}
        onDeleteMarkedNotes={() => void onDeleteMarkedNotes()}
        onAddToGroup={onAddToGroup}
        onRemoveFromGroup={onRemoveFromGroup}
      />

      {/* Search and view */}
      <div className="note-tools-container">
        <NoteSort notes={notes} filters={filters} onFiltersChange={onFiltersChange}>
          {!inInbox && (
            <button
              type="button"
              className="view-button"
              aria-label={view === 'list' ? 'Ver como tablero' : 'Ver como lista'}
              title={view === 'list' ? 'Ver como tablero' : 'Ver como lista'}
              onClick={() => onViewChange(view === 'list' ? 'board' : 'list')}
            >
              <LocalIcon className={`fas fa-${view === 'list' ? 'th-large' : 'list'}`} />
            </button>
          )}
        </NoteSort>
      </div>

      {/* Notes grid */}
      {inInbox && !notes.length && !listLoading && !loadError ? (
        <div className="no-notes inbox-empty">
          <FaCheckCircle aria-hidden />
          <p>
            <b>Todo ordenado</b>
          </p>
          <p>Lo que compartas desde otra app aparecerá aquí.</p>
        </div>
      ) : (
        (!loadError || notes.length > 0) &&
        !onlyElsewhere && (
          <NotesGrid
            notes={filteredNotes}
            isLoading={listLoading && notes.length === 0}
            // Cada cosa lleva sus botones: en columnas estrechas no caben.
            view={inInbox ? 'list' : view}
            currentId={currentId}
            emptyText={
              notes.length > 0
                ? 'Ninguna nota coincide con la búsqueda o los filtros'
                : activeGroup === 'main'
                  ? undefined
                  : 'Esta carpeta no tiene notas'
            }
          />
        )
      )}
      {!!inbox?.found.length && (
        <section aria-labelledby="inbox-found">
          <h2 id="inbox-found" className="inbox-found">
            En la bandeja
          </h2>
          <NotesGrid notes={inbox.found} view="list" currentId={currentId} />
        </section>
      )}
      {!!diaryFound?.length && (
        <section aria-labelledby="diary-found">
          <h2 id="diary-found" className="inbox-found">
            En el diario
          </h2>
          <NotesGrid notes={diaryFound} view="list" currentId={currentId} />
        </section>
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
