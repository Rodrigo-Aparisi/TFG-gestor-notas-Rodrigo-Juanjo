import { useNoteDrafts } from './useNoteDrafts';
import { draftStore, DraftFields } from '../services/draftStore';
import { attachments, attachmentMessage } from '../services/attachments';
import { isSessionClosedError, tokenStore } from '../services/tokenStore';
import { confirmDialog } from '../utils/confirmDialog';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import toast from 'react-hot-toast';
import { noteService } from '../services/api';
import { authService } from '../services/auth';
import { Note, DraftNote } from '../types';
import { cancelPrint, exportAsPDF as exportAsPDFHelper } from '../utils/exportHelpers';
import { noteTitle } from '../utils/noteTitle';
import { toApiError } from '../utils/apiError';
import { getFriendlyErrorMessage } from '../utils/errorMessages';
import { clientLogger } from '../utils/clientLogger';
import { draftAfterCreate, KEPT_DRAFT_MESSAGE } from '../utils/draftAfterCreate';

export function useNotes() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [trashNotes, setTrashNotes] = useState<Note[]>([]);
  const [newNote, setNewNote] = useState<DraftNote>({ title: '', content: '', images: [] });
  const [markedNotes, setMarkedNotes] = useState<string[]>([]);
  const [filteredNotes, setFilteredNotes] = useState<Note[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [trashError, setTrashError] = useState('');
  const [sortKey, setSortKey] = useState<number>(0);
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => () => cancelPrint(), [location.pathname, location.search]);
  const current = useRef({ notes, trashNotes, markedNotes, newNote, location, live: true });
  current.current = { notes, trashNotes, markedNotes, newNote, location, live: true };
  useEffect(() => {
    current.current.live = true;
    return () => {
      current.current.live = false;
    };
  }, []);

  const loadNotes = useCallback(async () => {
    setIsFetching(true);
    setLoadError('');
    try {
      const response = await noteService.getNotes();
      const fetchedNotes = response.notes || [];

      setNotes(fetchedNotes);
      setMarkedNotes(
        fetchedNotes.filter((note: Note) => note.is_marked).map((note: Note) => note.id)
      );
    } catch (err) {
      const apiErr = toApiError(err);
      setLoadError('No se pudieron cargar las notas');
      clientLogger.error('Error loading notes');
      if (apiErr.status === 401) {
        authService.logout();
        navigate('/login', { replace: true });
      }
    } finally {
      setIsFetching(false);
    }
  }, [navigate]);

  const loadTrashNotes = useCallback(async () => {
    try {
      setIsLoading(true);
      setTrashError('');
      const response = await noteService.getTrashNotes();
      setTrashNotes(response.notes || []);
    } catch (err) {
      const apiErr = toApiError(err);
      setTrashError('No se pudo cargar la papelera');
      clientLogger.error('Error loading trash notes');
      if (apiErr.status === 401) {
        authService.logout();
        navigate('/login', { replace: true });
      }
    } finally {
      setIsLoading(false);
    }
  }, [navigate]);

  const handleCreateNote = async () => {
    if (!newNote.title.trim()) {
      toast.error('El título es requerido');
      return false;
    }

    setIsLoading(true);
    try {
      const result = await noteService.createNote({
        title: newNote.title.trim(),
        content: newNote.content.trim(),
        attachmentIds: (newNote.attachments || []).map(a => a.id),
      });

      if (result && result.note) {
        setNotes(prevNotes => [result.note, ...prevNotes]);
        const rest = draftAfterCreate(newNote, current.current.newNote);
        setNewNote(rest ?? { title: '', content: '', images: [] });

        forceReorder();
        toast.success(rest ? KEPT_DRAFT_MESSAGE : 'Nota creada exitosamente');
        return !rest;
      }
    } catch (error: unknown) {
      clientLogger.error('Error creating note');
      toast.error(getFriendlyErrorMessage(error, 'Error al crear la nota'));
    } finally {
      setIsLoading(false);
    }
    return false;
  };

  const saveNote = async (id: string, fields: DraftFields, version?: number): Promise<Note> => {
    const epoch = draftStore.epoch();
    const response = await noteService.updateNote(id, {
      ...fields,
      ...(version === undefined ? {} : { version }),
    });
    if (epoch === draftStore.epoch())
      setNotes(previous =>
        previous.map(note =>
          note.id === id
            ? {
                ...note,
                ...response.note,
                attachments: response.note.attachments ?? note.attachments,
              }
            : note
        )
      );
    return response.note;
  };
  const drafts = useNoteDrafts(saveNote);
  const editingNote = Object.fromEntries(
    notes.map(note => [
      note.id,
      { title: drafts.valueOf(note, 'title'), content: drafts.valueOf(note, 'content') },
    ])
  );
  const handleNoteChange = (id: string, field: 'title' | 'content', value: string) => {
    const note = notes.find(n => n.id === id);
    if (note) drafts.setField(note, field, value);
  };
  const handleUpdateNote = async (id: string, _field: 'title' | 'content') => {
    const note = notes.find(n => n.id === id);
    if (note) await drafts.commit(note);
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>, noteId: string) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const t = { kind: 'personal' as const, id: noteId === 'new' ? undefined : noteId };
      const a = await attachments.upload(t, file);
      if (noteId === 'new')
        setNewNote(n => ({
          ...n,
          attachments: [...(n.attachments || []), a],
          images: [...n.images, a.url],
        }));
      else {
        const items = await attachments.add(t, a.id);
        setNotes(ns =>
          ns.map(n =>
            n.id === noteId ? { ...n, attachments: items, images: items.map(x => x.url) } : n
          )
        );
      }
      toast.success('Imagen añadida');
    } catch (e) {
      if (isSessionClosedError(e)) return;
      toast.error(attachmentMessage(e));
    } finally {
      e.target.value = '';
    }
  };

  const handleDeleteImage = async (noteId: string, attachmentId: string) => {
    try {
      await attachments.remove({ kind: 'personal', id: noteId }, attachmentId);
      setNotes(ns =>
        ns.map(n => {
          if (n.id !== noteId) return n;
          const items = (n.attachments || []).filter(a => a.id !== attachmentId);
          return { ...n, attachments: items, images: items.map(a => a.url) };
        })
      );
      toast.success('Imagen eliminada');
    } catch (e) {
      if (isSessionClosedError(e)) return;
      toast.error(attachmentMessage(e));
    }
  };

  const handleDeleteNote = async (id: string) => {
    const epoch = tokenStore.epoch();
    const route = current.current.location;
    const target = [...notes, ...trashNotes].find(note => note.id === id);
    const message =
      window.location.pathname === '/trash'
        ? '¿Eliminar permanentemente esta nota? Esta acción no se puede deshacer.'
        : 'Enviar a la papelera revoca los permisos. Al restaurar tendrás que compartir de nuevo. ¿Continuar?';
    const accepted = await confirmDialog({
      title: 'Eliminar nota',
      message,
      confirmText: 'Eliminar',
      danger: true,
    });
    if (
      !accepted ||
      epoch !== tokenStore.epoch() ||
      !current.current.live ||
      route !== current.current.location ||
      (target &&
        ![...current.current.notes, ...current.current.trashNotes].some(note => note.id === id))
    )
      return;

    try {
      await noteService.deleteNote(id);

      if (window.location.pathname === '/trash') {
        setTrashNotes(prevNotes => prevNotes.filter(note => note.id !== id));
        toast.success('Nota eliminada permanentemente');
      } else {
        // Actualizamos la lista de notas
        setNotes(prevNotes => prevNotes.filter(note => note.id !== id));

        // Actualizamos la lista de notas marcadas
        setMarkedNotes(prev => prev.filter(noteId => noteId !== id));

        // También actualizamos filteredNotes para que se actualice la UI inmediatamente
        setFilteredNotes(prevFiltered => prevFiltered.filter(note => note.id !== id));

        toast.success('Nota movida a la papelera');
      }
    } catch (error) {
      clientLogger.error('Error deleting note');
      toast.error(getFriendlyErrorMessage(error, 'Error al procesar la nota'));
    }
  };

  const handleRestoreNote = async (id: string) => {
    try {
      const response = await noteService.restoreNote(id);
      if (response && response.note) {
        setTrashNotes(prevNotes => prevNotes.filter(note => note.id !== id));
        toast.success('Nota restaurada en privado. Puedes compartirla de nuevo.');
      }
    } catch (error) {
      clientLogger.error('Error al restaurar nota');
      toast.error(getFriendlyErrorMessage(error, 'Error al restaurar la nota'));
    }
  };

  const handleEmptyTrash = async () => {
    const epoch = tokenStore.epoch();
    const route = current.current.location;
    const ids = trashNotes
      .map(note => note.id)
      .sort()
      .join(',');
    const accepted = await confirmDialog({
      title: 'Vaciar papelera',
      message: '¿Estás seguro de vaciar la papelera? Esta acción no se puede deshacer.',
      confirmText: 'Vaciar papelera',
      danger: true,
    });
    if (
      !accepted ||
      epoch !== tokenStore.epoch() ||
      !current.current.live ||
      route !== current.current.location ||
      ids !==
        current.current.trashNotes
          .map(note => note.id)
          .sort()
          .join(',')
    )
      return;

    try {
      await noteService.emptyTrash();
      setTrashNotes([]);
      toast.success('Papelera vaciada exitosamente');
    } catch (error) {
      clientLogger.error('Error al vaciar papelera');
      toast.error(getFriendlyErrorMessage(error, 'Error al vaciar la papelera'));
    }
  };

  const handleDeleteMarkedNotes = async () => {
    if (!markedNotes.length) return;
    const ids = [...markedNotes],
      permanent = window.location.pathname === '/trash';
    const message = permanent
      ? '¿Eliminar permanentemente las notas marcadas? Esta acción no se puede deshacer.'
      : 'Enviar a la papelera revoca los permisos. Al restaurar tendrás que compartir de nuevo. ¿Continuar con las notas marcadas?';
    const epoch = tokenStore.epoch();
    const route = current.current.location;
    const accepted = await confirmDialog({
      title: 'Eliminar notas marcadas',
      message,
      confirmText: 'Eliminar',
      danger: true,
    });
    if (
      !accepted ||
      epoch !== tokenStore.epoch() ||
      !current.current.live ||
      route !== current.current.location ||
      ids.length !== current.current.markedNotes.length ||
      !ids.every(id => current.current.markedNotes.includes(id))
    )
      return;
    try {
      await noteService.deleteMultipleNotes(ids);
      if (permanent) setTrashNotes(rows => rows.filter(note => !ids.includes(note.id)));
      else {
        setNotes(rows => rows.filter(note => !ids.includes(note.id)));
        setFilteredNotes(rows => rows.filter(note => !ids.includes(note.id)));
      }
      setMarkedNotes(rows => rows.filter(id => !ids.includes(id)));
      toast.success(permanent ? 'Notas eliminadas permanentemente' : 'Notas movidas a la papelera');
    } catch (error) {
      clientLogger.error('Error al procesar notas');
      toast.error(getFriendlyErrorMessage(error, 'Error al procesar las notas'));
    }
  };

  // En el hook useNotes.ts
  const handleToggleMark = async (id: string, event: React.MouseEvent) => {
    event.stopPropagation();

    try {
      // Actualizar solo el estado local para mejor UX
      setMarkedNotes(prev => {
        const isCurrentlyMarked = prev.includes(id);
        return isCurrentlyMarked ? prev.filter(noteId => noteId !== id) : [...prev, id];
      });

      // Llamada a la API sin actualizar el estado de las notas
      await noteService.toggleMark(id);
    } catch {
      clientLogger.error('Error al marcar/desmarcar nota');
      // Restaurar el estado anterior en caso de error
      setMarkedNotes(prev => {
        const wasMarked = !prev.includes(id);
        return wasMarked ? [...prev, id] : prev.filter(noteId => noteId !== id);
      });
    }
  };

  const handleTogglePin = async (id: string, event: React.MouseEvent) => {
    event.stopPropagation();
    try {
      const response = await noteService.togglePin(id);
      if (response && response.note) {
        setNotes(prevNotes => prevNotes.map(note => (note.id === id ? response.note : note)));

        forceReorder();

        toast.success(response.note.is_pinned ? 'Nota fijada' : 'Nota desfijada');
      }
    } catch (error) {
      clientLogger.error('Error al fijar/desfijar nota');
      toast.error(getFriendlyErrorMessage(error, 'Error al actualizar la nota'));
    }
  };

  const forceReorder = () => {
    setSortKey(prev => prev + 1);
  };

  const handleFilteredNotes = (filtered: Note[]) => {
    // Siempre aplicamos el ordenamiento por pins primero
    const orderedFiltered = [...filtered].sort((a, b) => {
      // Primero ordenar por pin
      if (a.is_pinned && !b.is_pinned) return -1;
      if (!a.is_pinned && b.is_pinned) return 1;
      return 0; // Mantener el orden que viene del componente NoteSort
    });

    setFilteredNotes(orderedFiltered);
  };

  const handleExportNote = (format: string, noteId?: string) => {
    if (!noteId) return;

    const note = notes.find(n => n.id === noteId);
    if (!note) return;

    const content = note.content;

    switch (format) {
      case 'pdf':
        void exportAsPDFHelper(note.title, content, { images: note.images });
        break;
      case 'txt':
        exportAsTXT(noteTitle(note), content);
        break;
      default:
        break;
    }
  };

  const exportAsTXT = (title: string, content: string) => {
    const element = document.createElement('a');
    const file = new Blob([content], { type: 'text/plain' });
    element.href = URL.createObjectURL(file);
    element.download = `${title}.txt`;
    document.body.appendChild(element);
    element.click();
    URL.revokeObjectURL(element.href);
    document.body.removeChild(element);
    toast.success('Nota exportada como TXT');
  };

  // Inicialización de datos
  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  return {
    notes,
    trashNotes,
    isFetching,
    loadError,
    newNote,
    editingNote,
    markedNotes,
    filteredNotes,
    isLoading,
    sortKey,
    loadNotes,
    loadTrashNotes,
    trashError,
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
    handleRestoreNote,
    handleEmptyTrash,
    setNewNote,
    setMarkedNotes,
    setFilteredNotes,
    forceReorder,
    handleFilteredNotes,
    handleExportNote,
  };
}
