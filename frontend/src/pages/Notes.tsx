import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import '../styles/notes.css';
import NoteReminder from '../components/Notes/NoteReminder';
import NotesContent from '../components/Notes/NotesContent';
import { filterNotes, initialNoteFilters } from '../components/Notes/NoteSort';
import PersonalEditor from '../components/Notes/PersonalEditor';
import ShareNote from '../components/Notes/ShareNote';
import StartFromNotice from '../components/Templates/StartFromNotice';
import { useFolders } from '../contexts/FoldersContext';
import { NotesProvider } from '../contexts/NotesContext';
import { useGroupActions } from '../hooks/useGroupActions';
import { useHeldOrder } from '../hooks/useHeldOrder';
import { useInbox } from '../hooks/useInbox';
import { INBOX, queuedFolder, useNoteFolders } from '../hooks/useNoteFolders';
import { useNoteView, useRoomForPanel } from '../hooks/useNoteView';
import { useNotes } from '../hooks/useNotes';
import { useOpenedNote } from '../hooks/useOpenedNote';
import { useOpenNote } from '../hooks/useOpenNote';
import { useNoteLinks } from '../hooks/useNoteLinks';
import { useNoteReminders } from '../hooks/useNoteReminders';
import { NEW_REMINDER, useOpenReminder } from '../hooks/useOpenReminder';
import type { ReminderDraft } from '../components/Reminders/reminderForm';
import { isNewNoteId } from '../services/draftStore';
import { blankNote } from '../utils/blankNote';
import { noteTitle } from '../utils/noteTitle';

const Notes: React.FC = () => {
  const {
    groups,
    activeGroup,
    showGroupModal,
    newNoteGroup,
    handleCreateGroup: createGroup,
    setShowGroupModal,
    setNoteNewGroup,
    handleAddNoteToGroup,
    handleRemoveNoteFromGroup,
  } = useFolders();

  /** Lo de la bandeja, para lo que se usa antes de tener las notas. */
  const tray = useRef<{
    setInbox: (id: string, inbox: boolean) => Promise<boolean>;
    has: (id: string) => boolean;
  }>(null!);
  /** Una nota a la que se le pone carpeta ya está ordenada: sale de la bandeja. */
  const addToFolder = useCallback(
    async (groupId: string, noteId: string) => {
      if (groupId === INBOX) return tray.current.setInbox(noteId, true);
      const added = await handleAddNoteToGroup(groupId, noteId);
      if (added && tray.current.has(noteId)) await tray.current.setInbox(noteId, false);
      return added;
    },
    [handleAddNoteToGroup]
  );
  const handleCreateGroup = useCallback(
    async (noteIds: string[]) => {
      const created = await createGroup(noteIds);
      if (created)
        for (const id of noteIds) if (tray.current.has(id)) await tray.current.setInbox(id, false);
      return created;
    },
    [createGroup]
  );

  const openNote = useOpenNote();
  const [folderFor, setFolderFor] = useState<string | null>(null);
  const noteFolders = useNoteFolders({
    openId: openNote.id,
    folderId: new URLSearchParams(useLocation().search).get('group'),
    groups,
    add: addToFolder,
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
    setImages,
    removeImage,
  } = useNotes((newId, note, queued) => void noteFolders.placeCreated(newId, note, queued));

  const inbox = useInbox({
    notes,
    groups,
    drafts,
    showSaved,
    loadNotes,
    setImages,
    removeImage,
    handleAddNoteToGroup,
    handleRemoveNoteFromGroup,
    handleDeleteNote,
  });
  tray.current = {
    setInbox: inbox.setInbox,
    has: id => !!notes.find(note => note.id === id)?.inbox,
  };

  const { handleSaveGroup, handleAddNotesToGroup, handleRemoveNotesFromGroup } = useGroupActions({
    markedNotes,
    setMarkedNotes,
    loadNotes,
    handleCreateGroup,
    handleAddNoteToGroup: addToFolder,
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
  // Una nota que empieza ya escrita (desde una plantilla) se guarda al abrirse, sin esperar a que
  // se toque nada.
  const saveStarted = useRef(() => {});
  saveStarted.current = () => {
    if (!opened || savedId) return;
    if (drafts.valueOf(opened, 'title') || drafts.valueOf(opened, 'content'))
      void drafts.commit(opened);
  };
  const startedKey = opened && !savedId ? openNote.key : null;
  useEffect(() => {
    if (startedKey) saveStarted.current();
  }, [startedKey]);
  const noteReminders = useNoteReminders(savedId);

  const [view, setView] = useNoteView();
  const room = useRoomForPanel();
  /** En la lista del escritorio la nota se abre al lado, con la lista a la vista. */
  const beside = view === 'list' && room;

  const [filters, setFilters] = useState(initialNoteFilters);
  // Lo que está en la bandeja no se mezcla con lo demás hasta que se ordena, y lo del diario nunca.
  const inboxNotes = useMemo(() => notes.filter(note => note.inbox), [notes]);
  const diaryNotes = useMemo(() => notes.filter(note => note.diary_day && !note.inbox), [notes]);
  const groupNotes = useMemo(
    () =>
      activeGroup === INBOX
        ? inboxNotes
        : notes.filter(note => {
            if (activeGroup === 'main') return !note.inbox && !note.diary_day;
            const folder = groups.find(g => g.id === activeGroup);
            return (
              folder?.noteIds.includes(note.id) ||
              (folder?.kind === 'diary' && !!note.diary_day) ||
              queuedFolder(note.id) === activeGroup
            );
          }),
    [notes, inboxNotes, groups, activeGroup]
  );
  const links = useNoteLinks();
  const sortedNotes = useMemo(
    () => filterNotes(groupNotes, filters),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- los nombres de los enlaces también se buscan
    [groupNotes, filters, links]
  );
  // Al buscar en todas, también sale lo de la bandeja y lo del diario, cada uno en su apartado.
  const searching = activeGroup === 'main' && !!filters.searchText.trim();
  const inboxFound = useMemo(
    () => (searching ? filterNotes(inboxNotes, filters) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- igual que arriba
    [searching, inboxNotes, filters, links]
  );
  const diaryFound = useMemo(
    () => (searching ? filterNotes(diaryNotes, filters) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- igual que arriba
    [searching, diaryNotes, filters, links]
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
      notes,
      inbox,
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
      notes,
      inbox,
    ]
  );

  // La nota de un día tiene su propia página, se llegue desde donde se llegue.
  if (opened?.diary_day) return <Navigate to={`/day/${opened.diary_day}`} replace />;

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
          inbox={{ count: inboxNotes.length, found: inboxFound, onPaste: inbox.paste }}
          diaryFound={diaryFound}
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

      <StartFromNotice />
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
