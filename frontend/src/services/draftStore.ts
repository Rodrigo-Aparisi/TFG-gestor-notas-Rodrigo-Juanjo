import { getErrorCode, getErrorStatus } from '../utils/errorMessages';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';
export type DraftNote = { id: string; title: string; content: string | null; version?: number };
export type DraftFields = Partial<Record<'title' | 'content', string>>;
export type SaveNote<T extends DraftNote> = (
  id: string,
  fields: DraftFields,
  version?: number
) => Promise<T>;
/**
 * Una nota que aún no existe en el servidor. Su primer guardado la crea: `save` recibe este id
 * provisional y devuelve la nota con el suyo.
 */
export const newNoteId = () => `new:${crypto.randomUUID()}`;
export const isNewNoteId = (id: string) => id.startsWith('new:');
export interface CloseNote {
  hasImages: (id: string) => boolean;
  trash: (id: string) => Promise<void>;
}
export interface DraftEntry {
  key: string;
  base: DraftNote;
  source: DraftNote;
  fields: DraftFields;
  state: SaveState;
  message: string;
  savedAt?: number;
  other?: DraftNote;
  queue: Promise<void>;
  waiting: number;
  /** Creada desde el editor que sigue abierto: si se cierra vacía, va a la papelera. */
  born?: boolean;
  closing?: boolean;
  again?: () => Promise<void>;
}
const entries = new Map<string, DraftEntry>();
const mountedCards = new Map<symbol, string>();
/** De la clave provisional de una nota nueva a la definitiva. */
const renamed = new Map<string, string>();
const listeners = new Set<() => void>();
let owner: string | null = null;
let active = false;
let revision = 0;
let generation = 0;
let guarding = false;
const resolve = (key: string) => renamed.get(key) ?? key;
const pending = (entry: DraftEntry) =>
  Object.keys(entry.fields).length > 0 || entry.state === 'saving';
/** Falló al crearse: pudo quedar creada, y otro intento la duplicaría. Solo lo repite Reintentar. */
const uncertain = (entry: DraftEntry) => entry.state === 'error' && isNewNoteId(entry.base.id);
const beforeUnload = (event: BeforeUnloadEvent) => {
  event.preventDefault();
  event.returnValue = '';
};
function emit() {
  revision++;
  const needed = Array.from(entries.values()).some(pending);
  if (needed !== guarding) {
    if (needed) window.addEventListener('beforeunload', beforeUnload);
    else window.removeEventListener('beforeunload', beforeUnload);
    guarding = needed;
  }
  listeners.forEach(fn => fn());
}
function current(note: DraftNote, entry?: DraftEntry): DraftNote {
  if (!entry || pending(entry)) return note;
  if (entry.base.version !== undefined && note.version !== undefined)
    return note.version >= entry.base.version ? note : entry.base;
  return note.title === entry.source.title && note.content === entry.source.content
    ? entry.base
    : note;
}
const isBlank = ({ fields, base }: DraftEntry) =>
  !(fields.title ?? base.title ?? '').trim() && !(fields.content ?? base.content ?? '').trim();
/**
 * La nota ha cambiado fuera de este borrador: desde el historial o en otro aparato. Con el mismo
 * texto no ha cambiado nada: es la copia del teléfono, que ya ha subido.
 */
const outdated = ({ base }: DraftEntry, note: DraftNote) =>
  note.id === base.id &&
  (note.version ?? 0) > (base.version ?? 0) &&
  (note.title !== base.title || (note.content ?? '') !== (base.content ?? ''));
function rename(entry: DraftEntry, from: string, to: string) {
  const key = entry.key.slice(0, -from.length) + to;
  // Si la nota ya se abrió desde la lista y tiene su propio borrador, ese no se pisa.
  const other = entries.get(key);
  if (other && pending(other)) return;
  entries.delete(entry.key);
  renamed.set(entry.key, key);
  entry.key = key;
  entries.set(key, entry);
}
const isLive = (entry: DraftEntry, epoch: number) =>
  active && epoch === generation && entries.get(entry.key) === entry;
/** Una sola petición a la vez por nota: cada paso espera al anterior. */
function enqueue(entry: DraftEntry, step: () => Promise<void>): Promise<void> {
  entry.waiting++;
  const run = async () => {
    try {
      await step();
    } finally {
      entry.waiting--;
    }
  };
  entry.queue = entry.queue.then(run, run);
  return entry.queue;
}
async function write<T extends DraftNote>(
  entry: DraftEntry,
  note: T,
  save: SaveNote<T>,
  epoch: number,
  { retry = false, force = false } = {}
): Promise<void> {
  const fresh = isNewNoteId(entry.base.id);
  if (!isLive(entry, epoch) || (!retry && (entry.state === 'error' || entry.state === 'conflict')))
    return;
  const fields = { ...entry.fields };
  for (const field of ['title', 'content'] as const) {
    if (fields[field] === (entry.base[field] ?? '')) {
      delete fields[field];
      delete entry.fields[field];
    }
  }
  entry.message = '';
  if (fresh ? !force && isBlank(entry) : !Object.keys(fields).length) {
    entry.state = 'idle';
    emit();
    return;
  }
  entry.state = 'saving';
  emit();
  try {
    const saved = await save(entry.base.id, fields, entry.base.version);
    if (!isLive(entry, epoch)) return;
    if (!saved?.id || (!fresh && saved.id !== entry.base.id))
      throw new Error('Respuesta de guardado inválida');
    entry.base = saved;
    if (fresh) {
      entry.born = true;
      rename(entry, note.id, saved.id);
    }
    for (const field of ['title', 'content'] as const) {
      if (fields[field] !== undefined && entry.fields[field] === fields[field])
        delete entry.fields[field];
    }
    entry.other = undefined;
    entry.state = Object.keys(entry.fields).length ? 'idle' : 'saved';
    entry.savedAt = performance.now(); // no depende de la hora del equipo
  } catch (error) {
    if (!isLive(entry, epoch)) return;
    const data = error as { note?: DraftNote; response?: { data?: { note?: DraftNote } } };
    const other = data.note ?? data.response?.data?.note;
    if (getErrorCode(error) === 'NOTE_CONFLICT' && other) {
      entry.born = false; // alguien más la ha tocado: ya no es solo un borrador
      entry.other = other;
      entry.state = 'conflict';
      entry.message = 'La nota ha cambiado. Tu texto sigue aquí.';
    } else {
      entry.state = 'error';
      entry.message = [403, 404].includes(getErrorStatus(error) ?? 0)
        ? 'La nota ya no está disponible. Puedes copiar tu texto o descartar el borrador.'
        : 'No se ha guardado';
    }
  }
  emit();
}

export const draftStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  snapshot: () => revision,
  /** Lo escrito que aún no se ha guardado, aunque haya otro guardado en marcha. */
  unsaved: (scope: string): Pick<DraftEntry, 'base' | 'fields'>[] =>
    Array.from(entries.values()).filter(
      entry =>
        entry.key.startsWith(`${scope}:`) &&
        Object.keys(entry.fields).length > 0 &&
        !(isNewNoteId(entry.base.id) && isBlank(entry))
    ),
  /** La nota sigue con otro id: lo que se escribe en el editor abierto va detrás de ella. */
  moved(from: string, to: string) {
    const old = resolve(`notes:${from}`);
    const key = `notes:${to}`;
    const entry = entries.get(old);
    if (entry) {
      entries.delete(old);
      entry.key = key;
      entry.base = { ...entry.base, id: to, version: 0 };
      entries.set(key, entry);
    }
    renamed.forEach((value, first) => {
      if (value === old) renamed.set(first, key);
    });
    renamed.set(old, key);
    emit();
  },
  epoch: () => generation,
  activate(account: string) {
    if (owner !== account) {
      entries.clear();
      renamed.clear();
      mountedCards.clear();
      generation++;
    }
    owner = account;
    active = true;
    emit();
  },
  suspend() {
    mountedCards.clear();
    active = false;
    generation++;
    for (const entry of entries.values())
      if (pending(entry)) {
        entry.state = 'error';
        entry.message = 'No se ha guardado. Inicia sesión para reintentar.';
        entry.queue = Promise.resolve();
        entry.closing = false;
      }
    emit();
  },
  clear() {
    entries.clear();
    renamed.clear();
    mountedCards.clear();
    owner = null;
    active = false;
    generation++;
    emit();
  },
  hasPending: () => Array.from(entries.values()).some(pending),
  pending: () => (active ? Array.from(entries.values()).filter(pending) : []),
  mountCard(key: string) {
    if (!active) return () => {};
    const token = Symbol();
    mountedCards.set(token, key);
    emit();
    return () => {
      mountedCards.delete(token);
      emit();
    };
  },
  isCardMounted: (key: string) =>
    Array.from(mountedCards.values()).some(mounted => resolve(mounted) === resolve(key)),
  resolve,
  get: (key: string) => (active ? entries.get(resolve(key)) : undefined),
  savedAt: (key: string) => (active ? entries.get(resolve(key))?.savedAt : undefined),
  discard(key: string) {
    if (active) {
      entries.delete(resolve(key));
      emit();
    }
  },
  /** Como `discard`, pero conserva el texto que aún no se ha guardado. */
  forget(key: string) {
    const entry = this.get(key);
    if (entry && !pending(entry)) this.discard(key);
  },
  value(note: DraftNote, key: string, field: 'title' | 'content'): string {
    const entry = this.get(key);
    return (
      entry?.fields[field] ??
      (entry && pending(entry) ? entry.base : current(note, entry))[field] ??
      ''
    );
  },
  /** El borrador en marcha de una nota, o uno nuevo que parte de lo último que se conoce de ella. */
  open(note: DraftNote, key: string): DraftEntry {
    const previous = entries.get(resolve(key));
    if (previous && (pending(previous) || previous.waiting || uncertain(previous))) return previous;
    const entry: DraftEntry = {
      key: resolve(key),
      source: note,
      base: current(note, previous),
      fields: {},
      state: 'idle',
      message: '',
      queue: Promise.resolve(),
      waiting: 0,
      born: previous?.born && !outdated(previous, note),
    };
    entries.set(entry.key, entry);
    return entry;
  },
  set(note: DraftNote, key: string, field: 'title' | 'content', value: string) {
    if (!active) return;
    const entry = this.open(note, key);
    entry.fields[field] = value;
    if (entry.state !== 'saving' && value === (entry.base[field] ?? '')) delete entry.fields[field];
    if (entry.state === 'saved' || (entry.state === 'error' && !uncertain(entry))) {
      entry.state = 'idle';
      entry.message = '';
    }
    emit();
  },
  commit<T extends DraftNote>(
    note: T,
    key: string,
    save: SaveNote<T>,
    { retry = false, force = false } = {}
  ): Promise<void> {
    const entry = this.get(key);
    if (!entry) return Promise.resolve();
    const epoch = generation;
    entry.again = () => this.commit(note, key, save, { retry: true, force });
    const run = () => write(entry, note, save, epoch, { retry, force });
    return enqueue(entry, run);
  },
  /** Crea ya una nota nueva, aunque no tenga texto. Devuelve su id, o nada si no se pudo. */
  async create<T extends DraftNote>(note: T, key: string, save: SaveNote<T>) {
    if (!active) return undefined;
    const entry = this.open(note, key);
    await this.commit(note, key, save, { retry: true, force: isNewNoteId(entry.base.id) });
    return isNewNoteId(entry.base.id) ? undefined : entry.base.id;
  },
  /**
   * Guarda lo último al cerrar el editor. Espera su turno: si la nota se está creando, decide
   * cuando ya existe. Una nota nueva que se queda vacía se descarta o va a la papelera.
   */
  close<T extends DraftNote>(
    note: T,
    key: string,
    save: SaveNote<T>,
    { hasImages, trash }: CloseNote
  ): Promise<void> {
    const entry = this.get(key);
    if (!entry) return Promise.resolve();
    const epoch = generation;
    entry.closing = true;
    emit();
    const finish = async () => {
      if (!isLive(entry, epoch)) return;
      const fresh = isNewNoteId(entry.base.id);
      const born = entry.born && !outdated(entry, note);
      if (isBlank(entry) && (fresh || (born && !hasImages(entry.base.id)))) {
        entries.delete(entry.key);
        emit();
        if (!fresh) await trash(entry.base.id);
        return;
      }
      entry.again = () => this.commit(note, key, save, { retry: true });
      await write(entry, note, save, epoch);
      entry.born = false;
      entry.closing = false;
      emit();
    };
    return enqueue(entry, finish);
  },
  useMine<T extends DraftNote>(note: T, key: string, save: SaveNote<T>) {
    const entry = this.get(key);
    if (!entry?.other) return Promise.resolve();
    entry.base = entry.other;
    entry.other = undefined;
    entry.state = 'idle';
    return this.commit(note, key, save, { retry: true });
  },
  takeOther(key: string) {
    const entry = this.get(key);
    if (!entry?.other) return;
    entry.base = entry.other;
    entry.other = undefined;
    entry.fields = {};
    entry.state = 'idle';
    entry.message = '';
    emit();
  },
};
