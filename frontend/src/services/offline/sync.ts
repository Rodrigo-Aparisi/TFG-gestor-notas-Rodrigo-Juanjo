import type { Note } from '../../types';
import { getErrorCode, getErrorStatus, getFriendlyErrorMessage } from '../../utils/errorMessages';
import { isSessionClosedError } from '../tokenStore';
import type { Pending, Text } from './db';
import { unanswered } from './phoneSession';
import { type PhoneStore, sameText, type SavedNote } from './store';

/** Lo que la pasada necesita del servidor. */
export interface Server {
  list(): Promise<Note[]>;
  create(note: Text & { id: string }): Promise<{ note: SavedNote; existed?: boolean }>;
  update(id: string, change: Text & { version: number; separate?: boolean }): Promise<SavedNote>;
  trash(id: string, confirmShared: boolean): Promise<void>;
  restore(id: string): Promise<SavedNote | undefined>;
  addToFolder(folder: string, id: string): Promise<void>;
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
}
export interface SyncState {
  /** Si la última petición llegó al servidor. */
  reachable: boolean;
  running: boolean;
  /** La nota que se está subiendo ahora. */
  uploading?: string;
}

/** No se ha podido hablar con el servidor: se para y se prueba más tarde. */
class Unreachable extends Error {}
/** La sesión ya no vale: no se sigue hasta que haya otra. */
class NoSession extends Error {}
/** El servidor ha fallado con esta nota; las demás siguen. */
class Failed extends Error {}

async function call<T>(request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const status = getErrorStatus(error);
    if (isSessionClosedError(error) || status === 401) throw new NoSession();
    if (unanswered(error)) throw new Unreachable();
    if (status !== undefined && status >= 500) throw new Failed();
    throw error;
  }
}

const sending = (entry: Pending): Text => ({ title: entry.title, content: entry.content });
/** Espera a que se decida en la app: no se sube sola. */
const blocked = (entry: Pending) => !!entry.error || (!!entry.other && !entry.trash);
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
    if (next.create) return { ...next, sent: next.sent.length ? next.sent : [sending(next)] };
    if (next.folder && !next.trash) return next;
    const text =
      !sameText(next, next.base) || !!next.then || !!next.separate || next.sent.length > 0;
    if (text) return { ...next, sent: [...without(next.sent, next), sending(next)] };
    return next.trash ? { ...next, trashed: true } : next;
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
      result = await call(() => server.create({ id, ...text }));
    } catch (error) {
      if (getErrorCode(error) !== 'NOTE_ID_TAKEN') throw error;
      const newId = await store.renew(id);
      if (newId) events.moved?.(id, newId);
      return;
    }
    const { note, existed } = result;
    if (existed && note.is_deleted) {
      await gone(store, id, { ...entry, base: { ...text, version: 1 }, sent: [] }, events);
    } else if (existed && !sameText(note as Note, text)) {
      await store.update(id, now => ({
        ...now,
        base: { ...text, version: 1 },
        sent: without(now.sent, text),
      }));
      await store.clash(id, note);
    } else {
      await store.confirm(id, note, text);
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
    await store.update(id, now => ({ ...now, folder: undefined }));
    return;
  }

  if (entry.sent.length) {
    const text = sending(entry);
    try {
      const note = await call(() =>
        server.update(id, {
          ...text,
          version: entry.base.version,
          ...(entry.separate || entry.then ? { separate: true } : {}),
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
        }));
        events.shared?.(id);
        return;
      }
      if (getErrorStatus(error) !== 404) throw error;
    }
    await store.trashDone(id);
  }
}

/** La nota ya no está en el servidor. Lo que no llegó a subir sigue en otra, aunque sea para tirarla. */
async function gone(store: PhoneStore, id: string, sent: Pending, events: SyncEvents) {
  const entry = store.entry(id) ?? sent;
  if (!entry.then && sameText(entry, sent.base)) return store.drop(id);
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
    // Hay conexión desde la primera respuesta, no desde que acaba la pasada.
    this.server = heard(server, () => {
      if (this.live && !this.state.reachable) this.set({ reachable: true });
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

  /** Se sabe por otra petición que no hay conexión. */
  lost() {
    if (!this.state.reachable || !this.live) return;
    this.wantsPull = true;
    this.set({ reachable: false });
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
      if (!retry) this.set({ reachable: true });
    } catch (error) {
      if (error instanceof NoSession) return;
      retry = true;
      if (error instanceof Unreachable) {
        // Al volver, también hay que ver qué ha cambiado en otros sitios.
        this.wantsPull = true;
        this.set({ reachable: false });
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
    for (;;) {
      if (!this.live || !this.store.isOpen) return false;
      const next = this.store
        .pending()
        .find(
          entry =>
            !blocked(entry) && !failed.has(entry.id) && (steps.get(entry.id) ?? 0) < MAX_STEPS
        );
      if (!next) break;
      steps.set(next.id, (steps.get(next.id) ?? 0) + 1);
      if (this.state.uploading !== next.id) this.set({ uploading: next.id });
      try {
        await step(this.store, this.server, next.id, this.events);
      } catch (error) {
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
    const message = getFriendlyErrorMessage(error, 'El servidor no la ha aceptado');
    await this.store.update(id, entry => ({
      ...entry,
      sent: entry.create ? [] : without(entry.sent, entry),
      trashed: undefined,
      error: message,
    }));
  }
}
