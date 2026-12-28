import type { Note, NoteBirth } from '../../types';
import { getErrorCode, getErrorStatus, getFriendlyErrorMessage } from '../../utils/errorMessages';
import { keychainFailed } from '../appSession';
import { type Attachment, attachmentMessage } from '../attachments';
import { isSessionClosedError } from '../tokenStore';
import type { Pending, Text } from './db';
import { unanswered } from './phoneSession';
import { type PhoneStore, sameText, type SavedNote, sending } from './store';

/** Lo que la pasada necesita del servidor. */
export interface Server {
  list(): Promise<Note[]>;
  create(
    note: Text & { id: string; inbox?: boolean } & NoteBirth
  ): Promise<{ note: SavedNote; existed?: boolean }>;
  update(id: string, change: Text & { version: number; separate?: boolean }): Promise<SavedNote>;
  trash(id: string, confirmShared: boolean): Promise<void>;
  restore(id: string): Promise<SavedNote | undefined>;
  addToFolder(folder: string, id: string): Promise<void>;
  /** Deja la nota dentro o fuera de la bandeja. Repetirlo no cambia nada. */
  inbox(id: string, inbox: boolean): Promise<SavedNote>;
  /** Sube una foto para una nota, sin ponerla aún en ella, y devuelve su id. */
  uploadPhoto(id: string, photo: Blob): Promise<string>;
  /** Pone en la nota una foto ya subida. Repetirlo no la pone dos veces. */
  attachPhoto(id: string, attachment: string): Promise<Attachment[]>;
}
export interface SyncEvents {
  /** La nota se había borrado en otro sitio: lo escrito aquí sigue en una nueva. */
  moved?: (id: string, newId: string) => void;
  /** Está compartida: no se tira sin preguntar. */
  shared?: (id: string) => void;
  /** Se creó, pero no pudo entrar en su carpeta. */
  folderFailed?: (id: string) => void;
  /** Una nota nueva ya está en su carpeta. */
  placed?: (id: string, folder: string) => void;
  /** Una nota nueva ha llegado con su día o su recordatorio. */
  born?: (birth: NoteBirth) => void;
  /** Está abierta o a medio escribir: aunque ya no esté en el servidor, no se quita aún. */
  inUse?: (id: string) => boolean;
}
export interface SyncState {
  /** Si la última petición llegó al servidor. */
  reachable: boolean;
  /** No llegó porque el iPhone no deja usar ahora la sesión guardada, no por la conexión. */
  locked?: boolean;
  running: boolean;
  /** La nota que se está subiendo ahora. */
  uploading?: string;
}

/** No se ha podido hablar con el servidor: se para y se prueba más tarde. */
class Unreachable extends Error {
  constructor(readonly locked = false) {
    super();
  }
}
/** La sesión ya no vale: no se sigue hasta que haya otra. */
class NoSession extends Error {}
/** El servidor ha fallado con esta nota; las demás siguen. */
class Failed extends Error {}
/** Una foto no ha llegado: puede ser la conexión o lo que pesa. Lo demás sigue. */
class PhotoLost extends Failed {}

async function call<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const status = getErrorStatus(error);
    if (isSessionClosedError(error) || status === 401) throw new NoSession();
    // Si falla solo el almacén de imágenes, hay conexión: lo demás puede seguir subiendo.
    const images = getErrorCode(error)?.startsWith('ATTACHMENT_');
    if (unanswered(error) && !images) throw new Unreachable(keychainFailed(error));
    if (status !== undefined && status >= 500) throw new Failed();
    throw error;
  }
}

/** Espera a que se decida en la app: no se sube sola. */
const blocked = (entry: Pending) => !!entry.error || (!!entry.other && !entry.trash);
/** Tiene texto que enviar, o enviado sin que se sepa si llegó. */
const hasText = (entry: Pending) =>
  !sameText(entry, entry.base) ||
  !!entry.then ||
  !!entry.before?.length ||
  !!entry.separate ||
  entry.sent.length > 0;
/** Se ha juntado con otra que aún no ha subido entera: si se tirara ya, se podría perder. */
const waits = (store: PhoneStore, entry: Pending) =>
  !!entry.trash &&
  !!entry.after?.some(id => {
    const target = store.entry(id);
    return (
      !!target &&
      (!!target.create ||
        hasText(target) ||
        !!target.photos?.length ||
        !!target.other ||
        !!target.error)
    );
  });
/** Lo siguiente que le toca es subir una foto. */
const photoNext = (entry: Pending) =>
  !!entry.photos?.length &&
  !entry.create &&
  !hasText(entry) &&
  (entry.trash ? !entry.other : !entry.trashed && !entry.folder && entry.inbox === undefined);
const without = (texts: Text[], text: Text) => texts.filter(sent => !sameText(sent, text));

/** Da un paso con una nota: como mucho una petición que cambie algo. */
async function step(store: PhoneStore, server: Server, id: string, events: SyncEvents) {
  // Lo que se envía se apunta antes: si la respuesta se pierde, luego se reconoce como propio.
  const entry = await store.update(id, before => {
    const next =
      before.trash && before.other
        ? {
            ...before,
            base: {
              title: before.other.title,
              content: before.other.content,
              version: before.other.version ?? 1,
            },
            other: undefined,
            separate: true,
          }
        : before;
    if (next.trashed && !next.trash) return next;
    if (next.create) {
      if (next.sent.length) {
        // La versión anterior de la app no apuntaba que ya había dicho lo de la bandeja.
        const before = next.inbox && next.inboxSent === undefined;
        return before ? { ...next, inboxSent: true } : next;
      }
      const inboxSent = next.inbox !== undefined || undefined;
      return { ...next, sent: [sending(next)], inboxSent };
    }
    if ((next.folder || next.inbox !== undefined) && !next.trash) return next;
    if (hasText(next))
      return { ...next, sent: [...without(next.sent, sending(next)), sending(next)] };
    return next.trash && !next.photos?.length ? { ...next, trashed: true } : next;
  });
  if (!entry) return;

  if (entry.trashed && !entry.trash) {
    try {
      const note = await call(() => server.restore(id));
      if (note) await store.learn(note);
    } catch (error) {
      // No estaba en la papelera: la petición de tirarla no llegó, o ya la recuperó otro.
      if (getErrorStatus(error) !== 404) throw error;
    }
    await store.update(id, now => ({ ...now, trashed: undefined }));
    return;
  }

  if (entry.create) {
    const text = entry.sent[0];
    let result: Awaited<ReturnType<Server['create']>>;
    try {
      result = await call(() =>
        server.create({ id, ...text, ...(entry.inbox ? { inbox: true } : {}), ...entry.born })
      );
    } catch (error) {
      if (getErrorCode(error) !== 'NOTE_ID_TAKEN') throw error;
      const newId = await store.renew(id);
      if (newId) events.moved?.(id, newId);
      return;
    }
    const { note, existed } = result;
    if (existed && note.is_deleted) {
      // En la papelera puede estar la que hubo antes ese día, no esta: entonces no se da por subida.
      const other = entry.born?.diaryDay && !sameText(note as Note, text);
      const base = other ? entry.base : { ...text, version: 1 };
      await gone(store, id, { ...entry, base, sent: [] }, events);
    } else if (existed && !sameText(note as Note, text)) {
      await store.clash(id, note, text);
    } else {
      await store.confirm(id, note, text);
      if (entry.born) events.born?.(entry.born);
    }
    return;
  }

  if (entry.folder && !entry.trash) {
    try {
      await call(() => server.addToFolder(entry.folder!, id));
      events.placed?.(id, entry.folder);
    } catch (error) {
      if (getErrorStatus(error) === undefined) throw error;
      events.folderFailed?.(id);
    }
    // Si mientras tanto se ha elegido otra carpeta, esa sigue pendiente.
    await store.update(id, now => ({
      ...now,
      folder: now.folder === entry.folder ? undefined : now.folder,
    }));
    return;
  }

  if (entry.inbox !== undefined && !entry.trash) {
    const { inbox } = entry;
    try {
      await store.learn(await call(() => server.inbox(id, inbox)));
    } catch (error) {
      // Ya no está en el servidor: no hay nada que ordenar.
      if (getErrorStatus(error) !== 404) throw error;
    }
    await store.update(id, now => ({
      ...now,
      inbox: now.inbox === inbox ? undefined : now.inbox,
    }));
    return;
  }

  if (entry.sent.length) {
    const text = sending(entry);
    try {
      const note = await call(() =>
        server.update(id, {
          ...text,
          version: entry.base.version,
          ...(entry.separate || entry.then || entry.before ? { separate: true } : {}),
        })
      );
      await store.confirm(id, note, text);
    } catch (error) {
      const other = (error as { note?: SavedNote }).note;
      if (getErrorCode(error) === 'NOTE_CONFLICT' && other) await store.clash(id, other);
      else if (getErrorStatus(error) === 404) await gone(store, id, entry, events);
      else throw error;
    }
    return;
  }

  if (entry.photos?.length) return sendPhoto(store, server, entry, events);

  if (entry.trash) {
    try {
      await call(() => server.trash(id, !!entry.confirmShared));
    } catch (error) {
      if (getErrorCode(error) === 'NOTE_SHARED') {
        await store.update(id, now => ({
          ...now,
          trash: undefined,
          trashed: undefined,
          confirmShared: undefined,
          after: undefined,
        }));
        events.shared?.(id);
        return;
      }
      if (getErrorStatus(error) !== 404) throw error;
    }
    await store.trashDone(id);
  }
}

/** Sube la primera foto que espera y la pone en su nota. */
async function sendPhoto(store: PhoneStore, server: Server, entry: Pending, events: SyncEvents) {
  const { id } = entry;
  const photo = await store.photo(entry.photos![0]);
  if (!photo) return store.photoDone(id, entry.photos![0]);
  try {
    let { attachment } = photo;
    if (!attachment) {
      try {
        attachment = await call(() => server.uploadPhoto(id, photo.blob));
      } catch (error) {
        throw error instanceof Unreachable ? new PhotoLost() : error;
      }
      // Se apunta ya: si se corta aquí, la próxima vez no se sube otra vez entera.
      await store.photoSent(photo.id, attachment);
    }
    const items = await call(() => server.attachPhoto(id, attachment));
    await store.photoDone(id, photo.id, {
      id,
      attachments: items,
      images: items.map(item => item.url),
    });
  } catch (error) {
    const status = getErrorStatus(error);
    if (status === undefined) throw error;
    if (photo.attachment && (status === 404 || getErrorCode(error) === 'ATTACHMENT_EXPIRED')) {
      // Esperó demasiado y el servidor ya la ha borrado: se sube otra vez.
      await store.photoSent(photo.id);
    } else if (status === 404) await gone(store, id, entry, events);
    // Va a la papelera: que no acepte la foto no puede impedirlo.
    else if (entry.trash) await store.photoDone(id, photo.id);
    else throw error;
  }
}

/** La nota ya no está en el servidor. Lo que no llegó a subir sigue en otra, aunque sea para tirarla. */
async function gone(store: PhoneStore, id: string, sent: Pending, events: SyncEvents) {
  const entry = store.entry(id) ?? sent;
  const more = entry.then || entry.before?.length || entry.photos?.length;
  if (!more && sameText(entry, sent.base)) return store.drop(id);
  const newId = await store.renew(id);
  if (newId) events.moved?.(id, newId);
}

/** Pasos seguidos con una nota antes de dejarla para la pasada siguiente. */
const MAX_STEPS = 20;
const RETRIES = [5, 15, 30, 60, 120, 300].map(seconds => seconds * 1000);
const LOCK = 'olympus-sync';

const exclusive = <T>(work: () => Promise<T>): Promise<T> =>
  typeof navigator !== 'undefined' && navigator.locks
    ? (navigator.locks.request(LOCK, work) as Promise<T>)
    : work();

/** El mismo servidor, avisando cada vez que contesta bien. */
function heard(server: Server, answered: () => void): Server {
  const tell =
    <A extends unknown[], R>(request: (...args: A) => Promise<R>) =>
    async (...args: A) => {
      const result = await request(...args);
      answered();
      return result;
    };
  return {
    list: tell(() => server.list()),
    create: tell(note => server.create(note)),
    update: tell((id, change) => server.update(id, change)),
    trash: tell((id, confirmShared) => server.trash(id, confirmShared)),
    restore: tell(id => server.restore(id)),
    addToFolder: tell((folder, id) => server.addToFolder(folder, id)),
    inbox: tell((id, inbox) => server.inbox(id, inbox)),
    uploadPhoto: tell((id, photo) => server.uploadPhoto(id, photo)),
    attachPhoto: tell((id, attachment) => server.attachPhoto(id, attachment)),
  };
}

/** Sube lo pendiente y baja la lista, una pasada a la vez entre todas las ventanas. */
export class Sync {
  state: SyncState = { reachable: true, running: false };
  private listeners = new Set<() => void>();
  private current?: Promise<void>;
  private again = false;
  private wantsPull = false;
  private failures = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private live = true;

  private server: Server;

  constructor(
    private store: PhoneStore,
    server: Server,
    private events: SyncEvents = {}
  ) {
    store.inUse = id => !!events.inUse?.(id);
    // Hay conexión desde la primera respuesta, no desde que acaba la pasada.
    this.server = heard(server, () => {
      if (this.live && !this.state.reachable) this.set({ reachable: true, locked: false });
    });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private set(state: Partial<SyncState>) {
    this.state = { ...this.state, ...state };
    this.listeners.forEach(listener => listener());
  }

  stop() {
    this.live = false;
    clearTimeout(this.timer);
    this.listeners.clear();
  }

  /**
   * Se sabe por otra petición que no se llega al servidor, y si es por el llavero del iPhone. Sin
   * `locked` no se sabe la causa: se queda la que hubiera.
   */
  lost(locked?: boolean) {
    if (!this.live) return;
    if (!this.state.reachable) {
      if (locked !== undefined && locked !== !!this.state.locked) this.set({ locked });
      return;
    }
    this.wantsPull = true;
    this.set({ reachable: false, locked: !!locked });
    this.later();
  }

  /** Pide una pasada; si hay una en marcha, se repite al terminar. Nunca falla. */
  request({ pull = false } = {}): Promise<void> {
    if (!this.live) return Promise.resolve();
    this.wantsPull ||= pull;
    if (this.current) {
      this.again = true;
      return this.current;
    }
    clearTimeout(this.timer);
    this.current = this.loop().finally(() => {
      this.current = undefined;
    });
    return this.current;
  }

  private async loop() {
    this.set({ running: true });
    let retry = false;
    try {
      do {
        this.again = false;
        retry = await exclusive(() => this.pass());
      } while (this.again && !retry && this.live);
      this.failures = retry ? this.failures : 0;
      if (!retry) this.set({ reachable: true, locked: false });
      // El servidor ha contestado que falla: la sesión sí se ha podido usar.
      else if (this.state.locked) this.set({ locked: false });
    } catch (error) {
      if (error instanceof NoSession) return;
      retry = true;
      if (error instanceof Unreachable) {
        // Al volver, también hay que ver qué ha cambiado en otros sitios.
        this.wantsPull = true;
        this.set({ reachable: false, locked: error.locked });
      }
    } finally {
      this.set({ running: false, uploading: undefined });
      if (retry) this.later();
    }
  }

  private later() {
    if (!this.live) return;
    clearTimeout(this.timer);
    const wait = RETRIES[Math.min(this.failures, RETRIES.length - 1)];
    this.failures += 1;
    this.timer = setTimeout(() => void this.request(), wait);
  }

  /** Devuelve si ha quedado algo que probar más tarde. */
  private async pass(): Promise<boolean> {
    const steps = new Map<string, number>();
    const failed = new Set<string>();
    let photos = true;
    for (;;) {
      if (!this.live || !this.store.isOpen) return false;
      const ready = this.store
        .pending()
        .filter(
          entry =>
            !blocked(entry) &&
            !waits(this.store, entry) &&
            !failed.has(entry.id) &&
            (steps.get(entry.id) ?? 0) < MAX_STEPS
        );
      // Las fotos van al final: una que pesa no hace esperar a lo escrito en otras notas.
      const next = ready.find(entry => !photoNext(entry)) ?? (photos ? ready[0] : undefined);
      if (!next) break;
      steps.set(next.id, (steps.get(next.id) ?? 0) + 1);
      if (this.state.uploading !== next.id) this.set({ uploading: next.id });
      try {
        await step(this.store, this.server, next.id, this.events);
      } catch (error) {
        if (error instanceof PhotoLost) {
          // Puede que no haya conexión o que sea lenta para una foto: lo dirá la lista.
          photos = false;
          this.wantsPull = true;
        }
        if (error instanceof Failed) failed.add(next.id);
        else if (getErrorStatus(error) !== undefined) await this.reject(next.id, error);
        else throw error;
      }
    }
    if (this.state.uploading) this.set({ uploading: undefined });
    if (this.wantsPull) {
      this.wantsPull = false;
      try {
        await this.store.pull(() => call(() => this.server.list()));
      } catch (error) {
        this.wantsPull = true;
        if (error instanceof Failed) return true;
        throw error;
      }
    }
    return failed.size > 0 || Array.from(steps.values()).some(count => count >= MAX_STEPS);
  }

  /** El servidor no acepta lo que se ha enviado: se dice en la nota y no se repite. */
  private async reject(id: string, error: unknown) {
    const message = getErrorCode(error)?.startsWith('ATTACHMENT_')
      ? attachmentMessage(error)
      : getFriendlyErrorMessage(error, 'El servidor no la ha aceptado');
    const entry = this.store.entry(id);
    // Nunca llegó a existir allí y aquí ya se ha tirado: no queda nada que decir ni que subir.
    if (entry?.create && entry.trash) return this.store.drop(id);
    await this.store.update(id, entry => ({
      ...entry,
      sent: entry.create ? [] : without(entry.sent, sending(entry)),
      trashed: undefined,
      error: message,
    }));
  }
}
