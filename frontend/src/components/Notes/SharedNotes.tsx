import React from 'react';
import { useNoteDrafts } from '../../hooks/useNoteDrafts';
import { useOpenedNote } from '../../hooks/useOpenedNote';
import { useOpenNote } from '../../hooks/useOpenNote';
import { useSharedNotes } from '../../hooks/useSharedNotes';
import { SharedNote } from '../../types';
import NotesSkeleton from './NotesSkeleton';
import SharedEditor from './SharedEditor';
import SharedNotesGrid from './SharedNotesGrid';

/** Las notas sueltas que otras personas me comparten, y la que tenga abierta. */
const SharedNotes: React.FC<{ offline?: boolean }> = ({ offline = false }) => {
  const {
    sharedNotes,
    isLoading,
    loadError,
    loadSharedNotes,
    saveSharedNote,
    handleLeaveSharedNote,
    handleExportSharedNote,
  } = useSharedNotes();
  const drafts = useNoteDrafts<SharedNote>(saveSharedNote, 'shared');
  const openNote = useOpenNote();
  const opened = useOpenedNote({
    openNote,
    idOf: drafts.idOf,
    notes: sharedNotes,
    ready: !isLoading && !loadError,
  });

  return (
    <div className="shared-part">
      {/* Sin conexión se esconde la lista, no la nota que tenga abierta. */}
      <div hidden={offline}>
        <h2>Notas compartidas conmigo</h2>
        {isLoading && (
          <p role="status" className="sr-only" aria-label="Carga de notas compartidas">
            Cargando notas compartidas...
          </p>
        )}
        {loadError && (
          <div role="alert">
            <p>{loadError}</p>
            <button
              type="button"
              aria-label="Reintentar notas compartidas"
              onClick={() => void loadSharedNotes()}
            >
              Reintentar
            </button>
          </div>
        )}
        {isLoading && sharedNotes.length === 0 && <NotesSkeleton />}
        {((!isLoading && !loadError) || sharedNotes.length > 0) && (
          <SharedNotesGrid
            sharedNotes={sharedNotes}
            onOpen={openNote.open}
            onLeave={handleLeaveSharedNote}
            onExport={handleExportSharedNote}
          />
        )}
      </div>
      {opened && (
        <SharedEditor
          key={opened.id}
          note={opened}
          drafts={drafts}
          onClose={openNote.close}
          onLeave={handleLeaveSharedNote}
          onExport={handleExportSharedNote}
        />
      )}
    </div>
  );
};

export default SharedNotes;
