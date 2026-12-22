import { getErrorCode, getErrorStatus } from '../utils/errorMessages';

export type SaveState = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';
export type DraftNote = { id: string; title: string; content: string | null; version?: number };
export type DraftFields = Partial<Record<'title' | 'content', string>>;
export type SaveNote<T extends DraftNote> = (
  id: string,
  fields: DraftFields,
  version?: number
) => Promise<T>;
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
}
const entries = new Map<string, DraftEntry>();
const mountedCards = new Map<string, Set<symbol>>();
const listeners = new Set<() => void>();
let owner: string | null = null;
let active = false;
let revision = 0;
let generation = 0;
let guarding = false;
const pending = (entry: DraftEntry) =>
  Object.keys(entry.fields).length > 0 || entry.state === 'saving';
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

export const draftStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  },
  snapshot: () => revision,
  epoch: () => generation,
  activate(account: string) {
    if (owner !== account) {
      entries.clear();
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
      }
    emit();
  },
  clear() {
    entries.clear();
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
    const cards = mountedCards.get(key) ?? new Set<symbol>();
    cards.add(token);
    mountedCards.set(key, cards);
    emit();
    return () => {
      cards.delete(token);
      if (!cards.size && mountedCards.get(key) === cards) mountedCards.delete(key);
      emit();
    };
  },
  isCardMounted: (key: string) => mountedCards.has(key),
  get: (key: string) => (active ? entries.get(key) : undefined),
  savedAt: (key: string) => (active ? entries.get(key)?.savedAt : undefined),
  discard(key: string) {
    if (active) {
      entries.delete(key);
      emit();
    }
  },
  value(note: DraftNote, key: string, field: 'title' | 'content'): string {
    const entry = this.get(key);
    return (
      entry?.fields[field] ??
      (entry && pending(entry) ? entry.base : current(note, entry))[field] ??
      ''
    );
  },
  set(note: DraftNote, key: string, field: 'title' | 'content', value: string) {
    if (!active) return;
    let entry = entries.get(key);
    if (!entry || !pending(entry)) {
      const base = current(note, entry);
      entry = {
        key,
        source: note,
        base,
        fields: {},
        state: 'idle',
        message: '',
        queue: Promise.resolve(),
      };
      entries.set(key, entry);
    }
    entry.fields[field] = value;
    if (entry.state !== 'saving' && value === (entry.base[field] ?? '')) delete entry.fields[field];
    if (entry.state === 'saved' || entry.state === 'error') {
      entry.state = 'idle';
      entry.message = '';
    }
    emit();
  },
  commit<T extends DraftNote>(
    note: T,
    key: string,
    save: SaveNote<T>,
    retry = false
  ): Promise<void> {
    const entry = this.get(key);
    if (!entry) return Promise.resolve();
    const epoch = generation;
    const valid = () => active && epoch === generation && entries.get(key) === entry;
    const run = async () => {
      if (!valid() || (!retry && (entry.state === 'error' || entry.state === 'conflict'))) return;
      const fields = { ...entry.fields };
      for (const field of ['title', 'content'] as const) {
        if (fields[field] === (entry.base[field] ?? '')) {
          delete fields[field];
          delete entry.fields[field];
        }
      }
      const emptyTitle = fields.title !== undefined && !fields.title.trim();
      if (emptyTitle) delete fields.title;
      entry.message = emptyTitle ? 'El título no puede estar vacío' : '';
      if (!Object.keys(fields).length) {
        entry.state = emptyTitle ? 'error' : 'idle';
        emit();
        return;
      }
      entry.state = 'saving';
      emit();
      try {
        const saved = await save(note.id, fields, entry.base.version);
        if (!valid()) return;
        if (!saved || saved.id !== note.id) throw new Error('Respuesta de guardado inválida');
        entry.base = saved;
        for (const field of ['title', 'content'] as const) {
          if (fields[field] !== undefined && entry.fields[field] === fields[field])
            delete entry.fields[field];
        }
        entry.other = undefined;
        entry.state = emptyTitle ? 'error' : Object.keys(entry.fields).length ? 'idle' : 'saved';
        entry.savedAt = performance.now(); // no depende de la hora del equipo
      } catch (error) {
        if (!valid()) return;
        const data = error as { note?: DraftNote; response?: { data?: { note?: DraftNote } } };
        const other = data.note ?? data.response?.data?.note;
        if (getErrorCode(error) === 'NOTE_CONFLICT' && other) {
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
    };
    entry.queue = entry.queue.then(run, run);
    return entry.queue;
  },
  useMine<T extends DraftNote>(note: T, key: string, save: SaveNote<T>) {
    const entry = this.get(key);
    if (!entry?.other) return Promise.resolve();
    entry.base = entry.other;
    entry.other = undefined;
    entry.state = 'idle';
    return this.commit(note, key, save, true);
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
