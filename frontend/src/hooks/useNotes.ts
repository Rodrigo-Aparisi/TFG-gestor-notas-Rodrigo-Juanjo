import { useNoteDrafts } from './useNoteDrafts';
import { draftStore, DraftFields, isNewNoteId } from '../services/draftStore';
import {
  addNoteImage,
  hasNoteImages,
  imageRemoved,
  imagesSaved,
  waitingImages,
} from '../services/noteImages';
import { onNotesRestored, undoTrash } from '../services/undoTrash';
import { Attachment, attachments, attachmentMessage } from '../services/attachments';
import { isSessionClosedError, tokenStore } from '../services/tokenStore';
import { confirmDialog } from '../utils/confirmDialog';
import { useState, useEffect, useCallback, useLayoutEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import toast from 'react-hot-toast';
import { noteService } from '../services/api';
import { linkNotes } from '../services/noteLinkSource';
import { noteLinks } from '../services/noteLinks';
import { authService } from '../services/auth';
import { Note } from '../types';
import { cancelPrint, exportAsPDF as exportAsPDFHelper } from '../utils/exportHelpers';
import { nameLinks, withoutImages } from '../utils/noteMarkdown';
import { noteTitle } from '../utils/noteTitle';
import { toApiError } from '../utils/apiError';
import { getErrorCode, getFriendlyErrorMessage } from '../utils/errorMessages';
import { withSaved } from '../utils/savedNote';
import { clientLogger } from '../utils/clientLogger';

/** `onCreated`: una nota nueva acaba de guardarse por primera vez en esta sesión. */
export function useNotes(onCreated?: (newId: string, note: Note) => void) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [trashNotes, setTrashNotes] = useState<Note[]>([]);
  const [markedNotes, setMarkedNotes] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [trashError, setTrashError] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => () => cancelPrint(), [location.pathname, location.search]);
  const current = useRef({ notes, trashNotes, markedNotes, location, live: true });
  current.current = { notes, trashNotes, markedNotes, location, live: true };
  useEffect(() => {
    current.current.live = true;
    return () => {
      current.current.live = false;
    };
  }, []);

  // Antes de cargarlas, la lista vacía no significa que no haya notas.
  useLayoutEffect(() => {
    if (loaded) linkNotes(notes);
  }, [loaded, notes]);

  const loadNotes = useCallback(async () => {
    setIsFetching(true);
    setLoadError('');
    try {
      const response = await noteService.getNotes();
      const fetchedNotes = response.notes || [];

      setNotes(fetchedNotes);
      setLoaded(true);
      noteLinks.forget();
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

  const setImages = (id: string, items: Attachment[]) =>
    setNotes(rows =>
      rows.map(note =>
        note.id === id ? { ...note, attachments: items, images: items.map(item => item.url) } : note
      )
    );

  /** Pone en la lista lo que ha devuelto el servidor al guardar o recuperar una nota. */
  const showSaved = (saved: Note) => setNotes(previous => withSaved(previous, saved));
  /** El primer guardado de una nota nueva la crea; los demás la cambian. */
  const saveNote = async (id: string, fields: DraftFields, version?: number): Promise<Note> => {
    const epoch = draftStore.epoch();
    if (isNewNoteId(id)) {
      const attachmentIds = waitingImages(id);
      const { note } = (await noteService.createNote({
        title: fields.title ?? '',
        content: fields.content ?? '',
        attachmentIds,
      })) as { note: Note };
      imagesSaved(id, attachmentIds, note.id);
      if (epoch === draftStore.epoch()) {
        setNotes(previous => [note, ...previous.filter(other => other.id !== note.id)]);
        onCreated?.(id, note);
      }
      return note;
    }
    const response = await noteService.updateNote(id, {
      ...fields,
      ...(version === undefined ? {} : { version }),
    });
    if (epoch === draftStore.epoch()) showSaved(response.note);
    return response.note;
  };
  const drafts = useNoteDrafts(saveNote);

  const hasImages = (id: string) =>
    hasNoteImages(id) || !!current.current.notes.find(note => note.id === id)?.images?.length;
  /** Una nota recién creada que se cierra vacía: nadie la ha visto, así que no se pregunta. */
  const discardEmpty = async (id: string) => {
    try {
      await noteService.trashNotes([id]);
      setNotes(rows => rows.filter(note => note.id !== id));
    } catch {
      clientLogger.error('Error discarding empty note');
    }
  };

  const handleAddImage = async (note: Note, file: File) => {
    try {
      const added = await addNoteImage(note, drafts, id => ({ kind: 'personal', id }), file);
      if (added?.items) setImages(added.id, added.items);
    } catch (e) {
      if (isSessionClosedError(e)) return;
      toast.error(attachmentMessage(e));
    }
  };

  const handleDeleteImage = async (noteId: string, attachmentId: string) => {
    try {
      await attachments.remove({ kind: 'personal', id: noteId }, attachmentId);
      imageRemoved(noteId, attachmentId);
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

  /** Mueve a la papelera sin preguntar y deja deshacer; solo pregunta si alguien las recibe. */
  const moveToTrash = async (ids: string[]) => {
    const epoch = tokenStore.epoch();
    try {
      // Lo último que se escribió llega antes que la papelera.
      const targets = current.current.notes.filter(note => ids.includes(note.id));
      await Promise.all(targets.map(note => drafts.commit(note)));
      if (epoch !== tokenStore.epoch()) return;
      if (ids.some(id => ['error', 'conflict'].includes(drafts.state(id)))) {
        toast.error('Hay cambios sin guardar. Guárdalos o descártalos antes de mover la nota.');
        return;
      }
      try {
        await noteService.trashNotes(ids);
      } catch (error) {
        if (getErrorCode(error) !== 'NOTE_SHARED') throw error;
        const accepted = await confirmDialog({
          title: 'Mover a la papelera',
          message:
            ids.length === 1
              ? 'Esta nota está compartida: quien la recibe dejará de verla. ¿Moverla a la papelera?'
              : 'Hay notas compartidas: quien las recibe dejará de verlas. ¿Moverlas a la papelera?',
          confirmText: 'Mover a la papelera',
          danger: true,
        });
        if (!accepted || epoch !== tokenStore.epoch() || !current.current.live) return;
        await noteService.trashNotes(ids, true);
      }
      if (epoch !== tokenStore.epoch()) return;
      // Lo escrito después de guardar sigue como texto sin guardar.
      ids.forEach(id => draftStore.forget(drafts.keyOf(id)));
      setNotes(rows => rows.filter(note => !ids.includes(note.id)));
      setMarkedNotes(rows => rows.filter(id => !ids.includes(id)));
      undoTrash(ids);
    } catch (error) {
      if (isSessionClosedError(error)) return;
      clientLogger.error('Error moving notes to trash');
      toast.error(getFriendlyErrorMessage(error, 'Error al procesar la nota'));
    }
  };

  /** En la papelera, borra para siempre y pregunta antes; fuera de ella, mueve a la papelera. */
  const handleDeleteNote = async (id: string) => {
    if (window.location.pathname !== '/trash') return moveToTrash([id]);
    const epoch = tokenStore.epoch();
    const route = current.current.location;
    const accepted = await confirmDialog({
      title: 'Eliminar nota',
      message: '¿Eliminar permanentemente esta nota? Esta acción no se puede deshacer.',
      confirmText: 'Eliminar',
      danger: true,
    });
    if (
      !accepted ||
      epoch !== tokenStore.epoch() ||
      !current.current.live ||
      route !== current.current.location ||
      !current.current.trashNotes.some(note => note.id === id)
    )
      return;

    try {
      await noteService.deleteNote(id);
      noteLinks.forget();
      setTrashNotes(rows => rows.filter(note => note.id !== id));
      toast.success('Nota eliminada permanentemente');
    } catch (error) {
      clientLogger.error('Error deleting note');
      toast.error(getFriendlyErrorMessage(error, 'Error al procesar la nota'));
    }
  };

  const handleRestoreNote = async (id: string) => {
    try {
      const response = await noteService.restoreNote(id);
      if (response && response.note) {
        noteLinks.forget();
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
      noteLinks.forget();
      setTrashNotes([]);
      toast.success('Papelera vaciada exitosamente');
    } catch (error) {
      clientLogger.error('Error al vaciar papelera');
      toast.error(getFriendlyErrorMessage(error, 'Error al vaciar la papelera'));
    }
  };

  const handleDeleteMarkedNotes = async () => {
    if (!markedNotes.length) return;
    const ids = [...markedNotes];
    if (window.location.pathname !== '/trash') return moveToTrash(ids);
    const epoch = tokenStore.epoch();
    const route = current.current.location;
    const accepted = await confirmDialog({
      title: 'Eliminar notas marcadas',
      message: '¿Eliminar permanentemente las notas marcadas? Esta acción no se puede deshacer.',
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
      noteLinks.forget();
      setTrashNotes(rows => rows.filter(note => !ids.includes(note.id)));
      setMarkedNotes(rows => rows.filter(id => !ids.includes(id)));
      toast.success('Notas eliminadas permanentemente');
    } catch (error) {
      clientLogger.error('Error al procesar notas');
      toast.error(getFriendlyErrorMessage(error, 'Error al procesar las notas'));
    }
  };

  const clearMarks = async () => {
    await Promise.all(markedNotes.map(handleToggleMark));
  };

  const handleToggleMark = async (id: string) => {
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

  const handleTogglePin = async (id: string) => {
    try {
      const response = await noteService.togglePin(id);
      if (response && response.note) {
        setNotes(prevNotes =>
          prevNotes.map(note =>
            note.id === id
              ? {
                  ...note,
                  ...response.note,
                  attachments: response.note.attachments ?? note.attachments,
                }
              : note
          )
        );

        toast.success(response.note.is_pinned ? 'Nota fijada' : 'Nota desfijada');
      }
    } catch (error) {
      clientLogger.error('Error al fijar/desfijar nota');
      toast.error(getFriendlyErrorMessage(error, 'Error al actualizar la nota'));
    }
  };

  const handleExportNote = (format: string, noteId?: string) => {
    if (!noteId) return;

    const note = notes.find(n => n.id === noteId);
    if (!note) return;

    // Lo que se ve, también si aún no se ha guardado
    const title = drafts.valueOf(note, 'title');
    const content = drafts.valueOf(note, 'content');

    switch (format) {
      case 'pdf':
        void exportAsPDFHelper(title, content, { images: note.images });
        break;
      case 'txt':
        exportAsTXT(noteTitle({ title, content }), nameLinks(withoutImages(content)));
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

  useEffect(
    () =>
      onNotesRestored(() => {
        void loadNotes();
        if (window.location.pathname === '/trash') void loadTrashNotes();
      }),
    [loadNotes, loadTrashNotes]
  );

  // Inicialización de datos
  useEffect(() => {
    loadNotes();
  }, [loadNotes]);

  return {
    notes,
    trashNotes,
    isFetching,
    loadError,
    markedNotes,
    isLoading,
    loadNotes,
    loadTrashNotes,
    trashError,
    drafts,
    saveNote,
    showSaved,
    closing: { hasImages, trash: discardEmpty },
    handleAddImage,
    handleDeleteImage,
    handleDeleteNote,
    handleDeleteMarkedNotes,
    handleToggleMark,
    clearMarks,
    handleTogglePin,
    handleRestoreNote,
    handleEmptyTrash,
    setMarkedNotes,
    handleExportNote,
  };
}
