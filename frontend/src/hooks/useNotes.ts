import { useNoteDrafts } from './useNoteDrafts';
import { waitingFolder, waitingInbox } from './useNoteFolders';
import { useBackOnline, usePhone } from './usePhone';
import { useKeepFresh } from './useKeepFresh';
import { draftStore, DraftFields, isNewNoteId } from '../services/draftStore';
import {
  addNoteImage,
  hasNoteImages,
  imageRemoved,
  imagesSaved,
  waitingImages,
} from '../services/noteImages';
import { sharedTrash } from '../services/offline/events';
import { cached, onServer, phone } from '../services/offline/phone';
import { unanswered } from '../services/offline/phoneSession';
import { newNote } from '../services/newNote';
import { dropDiscarded, noteDown } from '../services/offline/lastWords';
import { baseOf, sameText, type PhoneStore, type SavedNote } from '../services/offline/store';
import { onNotesRestored, undoTrash } from '../services/undoTrash';
import { Attachment, attachments, attachmentMessage } from '../services/attachments';
import { isSessionClosedError, tokenStore } from '../services/tokenStore';
import { confirmDialog } from '../utils/confirmDialog';
import { useState, useEffect, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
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
import { getErrorCode, getFriendlyErrorMessage, noAnswerMessage } from '../utils/errorMessages';
import { photoIdOf } from '../utils/localPhoto';
import { withSaved } from '../utils/savedNote';
import { clientLogger } from '../utils/clientLogger';

const NOTHING = { title: '', content: '', version: 0 };
const uuidOf = (newId: string) => newId.slice('new:'.length);
const marksOf = (notes: Note[]) => notes.filter(note => note.is_marked).map(note => note.id);

/** Lo que se apuntó al ocultarse la app y después se descartó no puede volver a aparecer. */
const forgetDiscarded = () => {
  const { store: copy } = phone.state();
  if (!copy?.isOpen) return;
  const written = draftStore.unsaved('notes').map(({ base: { id } }) => id);
  dropDiscarded(
    copy.account,
    written.map(id => (isNewNoteId(id) ? uuidOf(id) : id))
  );
};

/** La app se oculta o se cierra: se apunta lo que aún no ha llegado a la copia del teléfono. */
const keepLastWords = () => {
  forgetDiscarded();
  const { store: copy } = phone.state();
  if (!copy?.isOpen) return;
  for (const { base, fields } of draftStore.unsaved('notes')) {
    const { id, title, content, version } = base;
    noteDown(
      copy.account,
      isNewNoteId(id)
        ? {
            id: uuidOf(id),
            fields,
            base: NOTHING,
            folder: waitingFolder(id),
            inbox: waitingInbox(id),
            born: newNote.birth(id),
          }
        : {
            id,
            fields,
            base: copy.knownBase(
              id,
              baseOf({ title: title ?? '', content: content ?? '', version })
            ),
          },
      true
    );
  }
};

// La sesión que se cierra sola deja la pantalla de entrada encima, igual que si la app se ocultara.
phone.beforeClosing(keepLastWords);

/**
 * Al volver a entrar, lo que se apuntó al cerrarse la sesión ya está en la copia del teléfono: su
 * borrador deja de decir que no se ha guardado.
 */
const settleKept = (copy: PhoneStore) => {
  for (const { base, fields } of draftStore.unsaved('notes')) {
    const key = `notes:${base.id}`;
    if (isNewNoteId(base.id) || draftStore.get(key)?.state !== 'error') continue;
    const kept = copy.note(base.id);
    const written = {
      title: fields.title ?? base.title ?? '',
      content: fields.content ?? base.content ?? '',
    };
    if (kept && sameText(written, { title: kept.title ?? '', content: kept.content ?? '' }))
      draftStore.discard(key);
  }
};

const imageError = (error: unknown) =>
  phone.state().store && unanswered(error) ? noAnswerMessage(error) : attachmentMessage(error);

/**
 * Las notas de la cuenta. Con copia en el teléfono, la lista es la suya y los cambios de texto y la
 * papelera se guardan ahí antes de subir; sin ella, todo va directo al servidor.
 *
 * `onCreated`: una nota nueva acaba de guardarse por primera vez en esta sesión. `queued`: está en
 * el teléfono y aún tiene que subir.
 */
export function useNotes(onCreated?: (newId: string, note: Note, queued: boolean) => void) {
  const { mode, store, notes: phoneNotes } = usePhone();
  const [list, setNotes] = useState<Note[]>([]);
  const notes = phoneNotes ?? list;
  // Si la copia se borra con la lista a la vista, se sigue viendo lo que había.
  const lastPhoneNotes = useRef(phoneNotes);
  useLayoutEffect(() => {
    if (!phoneNotes && lastPhoneNotes.current) setNotes(lastPhoneNotes.current);
    lastPhoneNotes.current = phoneNotes;
  }, [phoneNotes]);
  useEffect(() => {
    if (store) settleKept(store);
  }, [store]);
  const [serverTrash, setTrashNotes] = useState<Note[]>([]);
  const [markedNotes, setMarkedNotes] = useState<string[]>([]);
  const trashNotes = useMemo(() => {
    if (!store) return serverTrash;
    const going = store.trashed();
    const here = new Set([...going, ...(phoneNotes ?? [])].map(note => note.id));
    return [...going, ...serverTrash.filter(note => !here.has(note.id))];
  }, [store, phoneNotes, serverTrash]);
  const [loaded, setLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [trashError, setTrashError] = useState('');
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => () => cancelPrint(), [location.pathname, location.search]);
  useEffect(() => {
    const hidden = () => {
      if (document.visibilityState === 'hidden') keepLastWords();
    };
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', keepLastWords);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', keepLastWords);
      forgetDiscarded();
    };
  }, []);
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
    if (store ? store.complete : loaded) linkNotes(notes);
  }, [store, loaded, notes]);

  const marks = phoneNotes
    ?.filter(note => note.is_marked)
    .map(note => note.id)
    .join(',');
  useEffect(() => {
    if (marks !== undefined) setMarkedNotes(marks ? marks.split(',') : []);
  }, [marks]);

  const loadNotes = useCallback(async () => {
    setIsFetching(true);
    setLoadError('');
    if (phone.state().mode === 'opening') await phone.ready();
    const { store: copy, sync } = phone.state();
    if (copy && sync) {
      await sync.request({ pull: true });
      noteLinks.forget();
      if (!copy.complete && !copy.notes().length) setLoadError('No se pudieron cargar las notas');
      setIsFetching(false);
      return;
    }
    try {
      const response = await noteService.getNotes();
      const fetchedNotes = response.notes || [];

      setNotes(fetchedNotes);
      setLoaded(true);
      noteLinks.forget();
      setMarkedNotes(marksOf(fetchedNotes));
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

  // Lo cambiado en otros aparatos llega solo, sin enseñar que se carga ni que no se ha podido.
  const refreshing = useRef(false);
  const marking = useRef(0);
  useKeepFresh(async () => {
    const { mode: now, store: copy, sync } = phone.state();
    if (copy && sync) {
      if (!sync.state.running) void sync.request({ pull: true });
      return;
    }
    if (now === 'opening' || isFetching || refreshing.current || marking.current) return;
    refreshing.current = true;
    const epoch = tokenStore.epoch();
    try {
      const fetched: Note[] = (await noteService.getNotes()).notes || [];
      if (epoch !== tokenStore.epoch() || !current.current.live) return;
      // Tirada en otro aparato, pero abierta o con texto sin guardar aquí: sigue, para no cerrarla.
      const writing = new Set(draftStore.pending().map(({ key }) => key));
      const inUse = (key: string) => writing.has(key) || draftStore.isCardMounted(key);
      const rows = [
        ...fetched,
        ...list.filter(
          note => inUse(drafts.keyOf(note.id)) && !fetched.some(({ id }) => id === note.id)
        ),
      ];
      // Si mientras tanto ha cambiado algo aquí, esta respuesta puede ser anterior: no vale.
      if (JSON.stringify(rows) !== JSON.stringify(list)) {
        setNotes(previous => (previous === list ? rows : previous));
        noteLinks.forget();
      }
      const marked = marksOf(rows);
      if ([...marked].sort().join() !== [...markedNotes].sort().join())
        setMarkedNotes(previous => (previous === markedNotes ? marked : previous));
      setLoaded(true);
      setLoadError('');
    } catch {
      // Ya se volverá a pedir. Si la sesión ha caducado, la cierra quien hace las peticiones.
    } finally {
      refreshing.current = false;
    }
  });

  const loadTrashNotes = useCallback(async () => {
    try {
      setIsLoading(true);
      setTrashError('');
      const response = await cached('trash', () => noteService.getTrashNotes());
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

  /** Pone en la lista lo que ha devuelto el servidor al guardar, fijar o recuperar una nota. */
  const showSaved = (saved: SavedNote) => {
    setNotes(previous => withSaved(previous, saved));
    const copy = phone.state().store;
    if (copy)
      copy.learn(saved).catch(() => clientLogger.error('No se pudo guardar en el teléfono'));
  };
  const setImages = (id: string, items: Attachment[]) =>
    showSaved({ id, attachments: items, images: items.map(item => item.url) });
  /** El primer guardado de una nota nueva la crea; los demás la cambian. */
  const saveNote = async (id: string, fields: DraftFields, version?: number): Promise<Note> => {
    const epoch = draftStore.epoch();
    const { store: copy, sync } = phone.state();
    if (isNewNoteId(id)) {
      const attachmentIds = waitingImages(id);
      const text = { title: fields.title ?? '', content: fields.content ?? '' };
      // Nace con el id del borrador: si se pierde la respuesta y se repite, no salen dos notas.
      const uuid = uuidOf(id);
      let ownId = newNote.apartId(id) ?? uuid;
      const born = newNote.birth(id);
      const queue = async () => {
        const note = await copy!.save(
          ownId,
          text,
          NOTHING,
          waitingFolder(id),
          born,
          waitingInbox(id)
        );
        newNote.created(id);
        void sync?.request();
        if (epoch === draftStore.epoch()) onCreated?.(id, note, true);
        return note;
      };
      if (copy && !attachmentIds.length) return queue();
      let note: Note;
      try {
        const create = async () =>
          (await noteService.createNote({
            id: ownId,
            ...text,
            ...born,
            ...(waitingInbox(id) && { inbox: true }),
            attachmentIds,
          })) as { note: SavedNote; existed?: boolean };
        let created = await create();
        const differs = () => !sameText(baseOf({ title: '', content: '', ...created.note }), text);
        // Está en la papelera, o ya se escribió en ella en otro sitio: esto va en una nota aparte.
        // La de un día tiene el mismo id en todos los aparatos; la aparte solo la conoce este.
        while (
          created.existed &&
          (created.note.is_deleted ||
            (differs() && ((ownId === uuid && born?.diaryDay) || created.note.version !== 1)))
        ) {
          ownId = newNote.setApart(id);
          created = await create();
        }
        note = created.note as Note;
        if (created.existed) {
          // Se creó y se perdió la respuesta: lo escrito y las imágenes de después aún no están.
          if (differs())
            note = (await noteService.updateNote(ownId, { ...text, version: note.version })).note;
          for (const image of attachmentIds) {
            const items = await attachments.add({ kind: 'personal', id: ownId }, image);
            note = { ...note, attachments: items, images: items.map(item => item.url) };
          }
        }
      } catch (error) {
        // Sin conexión la imagen no puede ir, pero el texto no se pierde.
        if (copy?.isOpen && unanswered(error) && (text.title + text.content).trim()) return queue();
        throw error;
      }
      imagesSaved(id, attachmentIds, note.id);
      newNote.created(id);
      if (born) newNote.arrived(born);
      if (copy?.isOpen) await copy.learn(note);
      if (epoch === draftStore.epoch()) {
        setNotes(previous => [note, ...previous.filter(other => other.id !== note.id)]);
        onCreated?.(id, note, false);
      }
      return note;
    }
    if (copy) {
      const known = draftStore.get(drafts.keyOf(id))?.base ?? copy.note(id);
      const base = {
        ...baseOf({ title: known?.title ?? '', content: known?.content ?? '' }),
        version: version ?? known?.version ?? 1,
      };
      const note = await copy.save(id, fields, base);
      void sync?.request();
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
    const { store: copy, sync } = phone.state();
    try {
      if (copy) {
        await copy.trash([id]);
        void sync?.request();
        return;
      }
      await noteService.trashNotes([id]);
      setNotes(rows => rows.filter(note => note.id !== id));
    } catch {
      clientLogger.error('Error discarding empty note');
    }
  };

  const handleAddImage = async (note: Note, file: File) => {
    try {
      const added = await addNoteImage(
        note,
        drafts,
        id => ({ kind: 'personal', id }),
        file,
        onServer
      );
      if (added?.items) setImages(added.id, added.items);
    } catch (e) {
      if (isSessionClosedError(e)) return;
      toast.error(imageError(e));
    }
  };

  /** Quita una imagen subida o, si es la dirección de una foto de este teléfono, esa foto. */
  const removeImage = async (noteId: string, image: string) => {
    const photo = photoIdOf(image);
    if (photo) return phone.state().store?.photoDone(noteId, photo);
    await attachments.remove({ kind: 'personal', id: noteId }, image);
    imageRemoved(noteId, image);
    const items = current.current.notes.find(n => n.id === noteId)?.attachments ?? [];
    setImages(
      noteId,
      items.filter(a => a.id !== image)
    );
  };
  const handleDeleteImage = async (noteId: string, image: string) => {
    try {
      await removeImage(noteId, image);
      toast.success('Imagen eliminada');
    } catch (e) {
      if (isSessionClosedError(e)) return;
      toast.error(imageError(e));
    }
  };

  /** Mueve a la papelera sin preguntar y deja deshacer; solo pregunta si alguien las recibe. */
  /** `true` si han ido a la papelera. */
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
      const { store: copy, sync } = phone.state();
      try {
        // Con copia, si están compartidas se sabrá al subirlo, y entonces se pregunta.
        if (copy) await copy.trash(ids);
        else await noteService.trashNotes(ids);
      } catch (error) {
        if (getErrorCode(error) !== 'NOTE_SHARED') throw error;
        const accepted = await confirmDialog(sharedTrash(ids.length));
        if (!accepted || epoch !== tokenStore.epoch() || !current.current.live) return;
        await noteService.trashNotes(ids, true);
      }
      if (epoch !== tokenStore.epoch()) return;
      // Lo escrito después de guardar sigue como texto sin guardar.
      ids.forEach(id => draftStore.forget(drafts.keyOf(id)));
      setNotes(rows => rows.filter(note => !ids.includes(note.id)));
      setMarkedNotes(rows => rows.filter(id => !ids.includes(id)));
      undoTrash(ids);
      void sync?.request();
      return true;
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
      await onServer(id);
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
    const { store: copy, sync } = phone.state();
    try {
      if (copy && !(await copy.untrash([id])).length) {
        void sync?.request();
        toast.success('Nota recuperada');
        return;
      }
      const response = await noteService.restoreNote(id);
      if (response && response.note) {
        noteLinks.forget();
        if (copy?.isOpen) await copy.learn(response.note);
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
      await onServer(...trashNotes.map(note => note.id));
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
      await onServer(...ids);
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
    marking.current += 1;
    try {
      // Actualizar solo el estado local para mejor UX
      setMarkedNotes(prev => {
        const isCurrentlyMarked = prev.includes(id);
        return isCurrentlyMarked ? prev.filter(noteId => noteId !== id) : [...prev, id];
      });

      // Llamada a la API sin actualizar el estado de las notas
      const marked = !current.current.markedNotes.includes(id);
      await onServer(id);
      await noteService.toggleMark(id);
      await phone.state().store?.learn({ id, is_marked: marked });
    } catch (error) {
      if (phone.state().store && unanswered(error))
        toast.error(noAnswerMessage(error), { id: 'marks' });
      clientLogger.error('Error al marcar/desmarcar nota');
      // Restaurar el estado anterior en caso de error
      setMarkedNotes(prev => {
        const wasMarked = !prev.includes(id);
        return wasMarked ? [...prev, id] : prev.filter(noteId => noteId !== id);
      });
    } finally {
      marking.current -= 1;
    }
  };

  const handleTogglePin = async (id: string) => {
    try {
      await onServer(id);
      const response = await noteService.togglePin(id);
      if (response && response.note) {
        showSaved(response.note);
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

  // La papelera del servidor, al volver la conexión o cuando le llega algo tirado aquí.
  const reloadTrash = useCallback(() => {
    if (window.location.pathname === '/trash') void loadTrashNotes();
  }, [loadTrashNotes]);
  useBackOnline(reloadTrash);
  const going = store
    ?.trashed()
    .map(note => note.id)
    .join(',');
  const wasGoing = useRef(going);
  useEffect(() => {
    if (wasGoing.current && going !== undefined && wasGoing.current !== going) reloadTrash();
    wasGoing.current = going;
  }, [going, reloadTrash]);

  // Inicialización de datos: al montar, y al encenderse la copia del teléfono.
  const before = useRef<string>();
  useEffect(() => {
    const was = before.current;
    before.current = mode;
    if (mode === 'opening' || (was === 'on' && mode === 'off')) return;
    void loadNotes();
  }, [mode, loadNotes]);

  return {
    notes,
    trashNotes,
    isFetching:
      mode === 'opening' || (store ? isFetching && !store.complete && !notes.length : isFetching),
    loadError: store && (store.complete || notes.length) ? '' : loadError,
    markedNotes,
    isLoading: isLoading && !(store && trashNotes.length),
    loadNotes,
    loadTrashNotes,
    trashError: store && trashNotes.length ? '' : trashError,
    drafts,
    saveNote,
    showSaved,
    closing: { hasImages, trash: discardEmpty },
    handleAddImage,
    handleDeleteImage,
    setImages,
    removeImage,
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
