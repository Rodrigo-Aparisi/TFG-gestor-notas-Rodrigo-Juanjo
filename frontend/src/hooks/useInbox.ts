import { useMemo, useRef } from 'react';
import toast from 'react-hot-toast';
import { calendarService, noteService } from '../services/api';
import { Attachment, attachmentMessage, attachments } from '../services/attachments';
import { type Captured, PhotoError, PHOTOS, readClipboard, receive } from '../services/capture';
import { draftStore } from '../services/draftStore';
import { download } from '../services/offline/images';
import { onServer, phone } from '../services/offline/phone';
import type { SavedNote } from '../services/offline/store';
import { push } from '../services/push';
import { isSessionClosedError, tokenStore } from '../services/tokenStore';
import { undoToast } from '../services/undoToast';
import { notesRestored } from '../services/undoTrash';
import { dayName, dayOf, timeOf } from '../components/Reminders/reminderDates';
import type { Note, Group } from '../types';
import { clientLogger } from '../utils/clientLogger';
import { getErrorCode, getFriendlyErrorMessage } from '../utils/errorMessages';
import { addition, without } from '../utils/joinNotes';
import { withoutImages } from '../utils/noteMarkdown';
import { noteTitle } from '../utils/noteTitle';
import type { NoteDrafts } from './useNoteDrafts';

const CONTENT = 50_000;
const UNDO = 'undo-inbox';
const NOT_UNDONE = 'No se ha podido deshacer';

/** Un fallo que ya se explica solo. */
class Told extends Error {}

/** Lo último pegado que falló: pudo llegar, y repetirlo con el mismo id no lo duplica. */
let unsure: { id: string; captured: Captured; epoch: number } | undefined;
const sameBytes = async (a: Blob, b: Blob) => {
  if (a.size !== b.size || a.type !== b.type) return false;
  const [one, other] = (await Promise.all([a.arrayBuffer(), b.arrayBuffer()])).map(
    buffer => new Uint8Array(buffer)
  );
  return one.every((byte, index) => byte === other[index]);
};
const sameCapture = async (a: Captured, b: Captured) => {
  const [one, other] = [a.files ?? [], b.files ?? []];
  if (a.text !== b.text || one.length !== other.length) return false;
  return (await Promise.all(one.map((file, index) => sameBytes(file, other[index])))).every(
    Boolean
  );
};

export interface InboxSource {
  notes: Note[];
  groups: Group[];
  drafts: NoteDrafts<Note>;
  showSaved: (saved: SavedNote) => void;
  loadNotes: () => unknown;
  setImages: (id: string, items: Attachment[]) => void;
  removeImage: (id: string, image: string) => Promise<unknown>;
  handleAddNoteToGroup: (groupId: string, noteId: string) => Promise<boolean>;
  handleRemoveNoteFromGroup: (groupId: string, noteId: string) => Promise<boolean>;
  handleDeleteNote: (id: string) => Promise<unknown>;
}

/** "Hoy, 17:00", "Mañana, 10:00", "lun 28 dic, 9:00". */
export const whenText = (date: Date, now = new Date()) =>
  `${dayName(dayOf(date), dayOf(now))}, ${timeOf(date).replace(/^0/, '')}`;

/**
 * Lo que se hace con cada cosa de la bandeja. Con copia en el teléfono va a la cola y vale también
 * sin conexión, menos los recordatorios. Cada acción dice si salió bien y deja deshacer.
 */
export function useInbox(source: InboxSource) {
  const latest = useRef(source);
  latest.current = source;

  return useMemo(() => {
    const now = () => latest.current;
    const find = (id: string) =>
      phone.state().store?.note(id) ?? now().notes.find(note => note.id === id);

    /** Hace algo y cuenta el fallo, salvo que la sesión se haya cerrado mientras tanto. */
    const attempt = async (work: (same: () => boolean) => Promise<void>, failed: string) => {
      const epoch = tokenStore.epoch();
      const same = () => epoch === tokenStore.epoch();
      try {
        await work(same);
        return same();
      } catch (error) {
        if (isSessionClosedError(error) || !same()) return false;
        if (error instanceof Told || error instanceof PhotoError) toast.error(error.message);
        else {
          clientLogger.error('Error en la bandeja');
          toast.error(getFriendlyErrorMessage(error, failed));
        }
        return false;
      }
    };

    const move = async (id: string, inbox: boolean, folder?: string | null) => {
      const { store, sync } = phone.state();
      if (store) {
        await store.place([id], { inbox, folder });
        void sync?.request();
        return;
      }
      if (folder && !(await now().handleAddNoteToGroup(folder, id)))
        throw new Told('No se ha podido guardar en la carpeta');
      const { note } = await noteService.setInbox(id, inbox);
      now().showSaved(note);
    };

    /** Mete o saca de la bandeja sin decir nada más. */
    const setInbox = (id: string, inbox: boolean) =>
      attempt(() => move(id, inbox), 'No se ha podido cambiar la bandeja');

    /** Sale de la bandeja y va a una carpeta, o se queda solo en Todas. */
    const file = (id: string, folder: Group | null) =>
      attempt(async same => {
        const already = !!folder?.noteIds.includes(id);
        await move(id, false, folder?.id ?? null);
        if (!same()) return;
        undoToast({
          id: UNDO,
          text: folder ? `En ${folder.name}` : 'En Todas las notas',
          undo: async () => {
            const { store, sync } = phone.state();
            // Si ya había subido, la carpeta está en el servidor y hay que quitarla allí.
            await sync?.request();
            const waiting = !!folder && store?.entry(id)?.folder === folder.id;
            await move(id, true, null);
            if (!folder || already || waiting) return;
            if (!(await now().handleRemoveNoteFromGroup(folder.id, id)))
              throw new Told('Ha vuelto a la bandeja, pero también sigue en la carpeta');
          },
          failed: NOT_UNDONE,
          // El aviso sigue ahí aunque se haya cambiado de pantalla: la que esté lo tiene que ver.
          after: notesRestored,
        });
      }, 'No se ha podido guardar');

    /** Un recordatorio con la captura. Sigue en la bandeja hasta que se ordene. */
    const remind = (id: string, date: Date) =>
      attempt(async same => {
        const note = find(id);
        if (!note) return;
        await onServer(id);
        const reminder = await calendarService.createReminder({
          title: noteTitle(note),
          dateTime: date,
          hasTime: true,
          noteId: id,
          statusId: 1,
          ...(push.hasDevices()
            ? { sendEmail: true, sendPush: true, noticeBefore: 0 }
            : { sendEmail: false }),
        });
        if (!same()) return;
        const when = whenText(date);
        undoToast({
          id: UNDO,
          text: `Te lo recuerdo: ${when[0].toLowerCase()}${when.slice(1)}`,
          undo: async () => {
            await calendarService.deleteReminder(reminder.id);
          },
          failed: NOT_UNDONE,
        });
      }, 'No se ha podido crear el recordatorio');

    /** La nota con todo lo escrito ya guardado. Sin eso, juntarla perdería lo último. */
    const settled = async (id: string): Promise<Note> => {
      const { drafts } = now();
      const before = find(id);
      if (!before) throw new Told('Esa nota ya no está');
      await drafts.commit(before);
      if (['error', 'conflict'].includes(drafts.state(id)))
        throw new Told('Hay cambios sin guardar. Guárdalos antes de juntar.');
      const note = find(id) ?? before;
      return {
        ...note,
        title: drafts.valueOf(note, 'title'),
        content: drafts.valueOf(note, 'content'),
      };
    };

    const photoOf = async (url: string): Promise<Blob> => {
      const here = await phone.image(url);
      if (here) return here;
      const photo = await download(url);
      if (typeof photo !== 'string') return photo;
      throw new Told('No se ha podido traer la foto. Prueba cuando tengas conexión.');
    };

    /** Escribe en una nota como si se tecleara: la guardan los borradores, con su versión. */
    const write = async (id: string, change: (content: string) => string | undefined) => {
      const { drafts } = now();
      const note = find(id);
      if (!note) throw new Told('Esa nota ya no está');
      const content = change(drafts.valueOf(note, 'content'));
      if (content === undefined) throw new Told(NOT_UNDONE + ': la nota ha cambiado');
      drafts.setField(note, 'content', content);
      await drafts.commit(note);
      const state = drafts.state(id);
      if (state !== 'error' && state !== 'conflict') return;
      const message = drafts.message(id);
      // Todo lo demás estaba guardado: solo se quita lo que se iba a añadir.
      drafts.discard(note);
      throw new Told(
        state === 'conflict'
          ? 'Esa nota ha cambiado en otro sitio. Vuelve a intentarlo.'
          : message || 'No se han podido juntar'
      );
    };

    /** El final de `targetId` recibe el texto y las fotos de la captura, que va a la papelera. */
    const join = (id: string, targetId: string) =>
      attempt(async same => {
        const [target, captured] = [await settled(targetId), await settled(id)];
        if (!same()) return;
        const text = addition(target.content ?? '', {
          title: captured.title,
          // Las fotos pasan como adjuntos; una referencia a la nota vieja no valdría.
          content: withoutImages(captured.content ?? ''),
        });
        const images = captured.images ?? [];
        if ((target.content ?? '').length + text.length > CONTENT)
          throw new Told('No caben: la nota sería demasiado larga');
        if ((target.images ?? []).length + images.length > PHOTOS)
          throw new Told(`No caben: una nota lleva como mucho ${PHOTOS} fotos`);
        const photos = await Promise.all(images.map(photoOf));
        // Traerlas puede tardar: con otra cuenta dentro, acabarían en ella.
        if (!same()) return;

        const { store, sync } = phone.state();
        const before = new Set(target.attachments?.map(item => item.id));
        const local = photos.map(blob => ({ id: crypto.randomUUID(), blob }));
        const added: string[] = [];
        let written = false;
        const revert = async () => {
          if (store && local.length) {
            const waiting = store.entry(targetId)?.photos ?? [];
            const here = local.filter(photo => waiting.includes(photo.id));
            for (const photo of here) await store.photoDone(targetId, photo.id);
            // Las que ya subieron tienen otro id: son las que no estaban antes.
            const rest = (find(targetId)?.attachments ?? []).filter(item => !before.has(item.id));
            if (rest.length > local.length - here.length)
              throw new Told(NOT_UNDONE + ': la nota tiene fotos nuevas');
            added.push(...rest.map(item => item.id));
          }
          while (added.length) {
            await now().removeImage(targetId, added[added.length - 1]);
            added.pop();
          }
          if (written && text) await write(targetId, content => without(content, text));
          written = false;
        };

        if (store) {
          // De una vez: si la app se cierra, no quedan a la vez lo juntado y la captura.
          const seen = { title: target.title, content: target.content ?? '' };
          if (!(await store.join(id, targetId, seen, text, local)))
            throw new Told('Esa nota ha cambiado en otro sitio. Vuelve a intentarlo.');
          written = true;
        } else {
          try {
            for (const photo of photos) {
              const { id: photoId } = await attachments.upload({ kind: 'personal' }, photo);
              if (!same()) return;
              const items = await attachments.add({ kind: 'personal', id: targetId }, photoId);
              if (!same()) return;
              added.push(photoId);
              now().setImages(targetId, items);
            }
            if (text) await write(targetId, content => content + text);
            written = true;
          } catch (error) {
            if (same() && !isSessionClosedError(error))
              await revert().catch(() => clientLogger.error('No se pudo deshacer a medias'));
            if (same()) void now().loadNotes();
            throw getErrorCode(error)?.startsWith('ATTACHMENT')
              ? new Told(attachmentMessage(error))
              : error;
          }
          if (!same()) return;

          try {
            await noteService.trashNotes([id]);
          } catch (error) {
            if (isSessionClosedError(error)) throw error;
            throw new Told('La nota se ha juntado, pero la captura sigue en la bandeja');
          }
        }
        if (!same()) return;
        draftStore.forget(now().drafts.keyOf(id));
        if (store) void sync?.request();
        else void now().loadNotes();
        undoToast({
          id: UNDO,
          text: `Añadido a ${noteTitle(target)}`,
          undo: async () => {
            const { store, sync } = phone.state();
            await sync?.request();
            // Primero vuelve la captura: si algo falla después, está dos veces y no ninguna.
            const left = store ? await store.untrash([id]) : [id];
            for (const gone of left) {
              const response = await noteService.restoreNote(gone);
              if (response?.note && store?.isOpen) await store.learn(response.note);
            }
            await revert();
            void sync?.request();
          },
          failed: NOT_UNDONE,
          after: notesRestored,
        });
      }, 'No se han podido juntar');

    /** Lo copiado en otra app, a la bandeja. `empty` si no hay nada que pegar. */
    const paste = async (): Promise<'done' | 'empty' | 'failed'> => {
      let saved: Note[] = [];
      const done = await attempt(async same => {
        const captured = await readClipboard();
        if (!captured || !same()) return;
        const epoch = tokenStore.epoch();
        const last = unsure?.epoch === epoch ? unsure : undefined;
        const again = !!last && (await sameCapture(last.captured, captured));
        if (!same()) return;
        const send = (id: string) => {
          unsure = { id, captured, epoch };
          return receive({ ...captured, id });
        };
        saved = await send(again ? last.id : crypto.randomUUID());
        // Llegó y ya se tiró: esto es pegarlo de nuevo.
        if (again && saved.some(note => note.is_deleted)) saved = await send(crypto.randomUUID());
        unsure = undefined;
        if (!saved.length || !same()) return;
        const { mode, sync } = phone.state();
        if (mode !== 'on') void now().loadNotes();
        toast.success(
          sync?.state.reachable === false
            ? `Pegado. Subirá ${sync.state.locked ? 'cuando el iPhone deje usar tu sesión' : 'al volver la conexión'}`
            : 'Pegado en la bandeja'
        );
      }, 'No se ha podido pegar');
      if (!done) return 'failed';
      return saved.length ? 'done' : 'empty';
    };

    const discard = async (id: string) => (await now().handleDeleteNote(id)) === true;

    return { setInbox, file, remind, join, paste, discard };
  }, []);
}
export type InboxActions = ReturnType<typeof useInbox>;
