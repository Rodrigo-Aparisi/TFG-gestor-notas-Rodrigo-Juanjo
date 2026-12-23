import { authEvents, PRIVATE_SESSION_CLOSED_EVENT } from '../utils/authEvents';

/**
 * A qué lleva cada `[[id]]`. Solo cuentan las notas propias: de las demás no se dice nada, ni
 * siquiera que existen.
 */
export type LinkState = 'own' | 'trash' | 'missing' | 'unknown';
export interface NoteLink {
  id: string;
  state: LinkState;
  /** Lo que se lee en lugar del enlace. */
  text: string;
}
export type LinkReader = (id: string) => NoteLink;
/** Una nota sin título se llama como su primera línea, que puede llevar enlaces a otras. */
export interface NoteName {
  /** De dónde sale: si no cambia, el nombre solo cambia con el de las notas que enlaza. */
  source: string;
  read: (links: LinkReader) => string;
}
export type NoteNames = ReadonlyMap<string, NoteName>;

interface Known {
  state: 'own' | 'trash';
  name: NoteName;
}

/** Lo que tiene ahora la lista de notas: manda sobre lo consultado. */
let own: NoteNames = new Map();
/** Lo consultado al encontrar un enlace que no está en la lista. */
let seen = new Map<string, Known>();
let consulted = false;
let stale = false;
/** Sube cada vez que lo consultado deja de valer, también con una consulta en camino. */
let age = 0;
let version = 0;
let ask = () => {};
/** Falta saber a qué lleva algún enlace, quizá uno que está dentro de un nombre ya leído. */
let wanted = false;
/** Los nombres ya leídos, hasta el próximo cambio. */
const read = new Map<string, string>();
/** Los que se están leyendo: si uno vuelve a aparecer, los enlaces dan la vuelta. */
const reading = new Set<string>();
const DEEPEST = 50;
const listeners = new Set<() => void>();
const changed = () => {
  version += 1;
  read.clear();
  listeners.forEach(listener => listener());
};

const outdate = () => {
  stale = true;
  age += 1;
};

const same = (a: NoteNames, b: NoteNames) =>
  a.size === b.size && [...a].every(([id, name]) => b.get(id)?.source === name.source);

export const noteLinks = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  snapshot: () => version,
  /** Quién consulta cuando un enlace no se conoce. Avisa con `found`. */
  onAsk: (consult: () => void) => {
    ask = consult;
  },

  /** La lista de notas, cada vez que cambia. */
  setOwn: (names: NoteNames) => {
    if (same(own, names)) return;
    const gone = [...own, ...[...seen].map(([id, { name }]) => [id, name] as const)];
    for (const [id, name] of gone) {
      if (names.has(id) || seen.get(id)?.state === 'trash') continue;
      // Lo normal es que esté en la papelera. Se comprueba en cuanto haga falta.
      seen.set(id, { state: 'trash', name });
      outdate();
    }
    own = names;
    changed();
  },
  age: () => age,
  /** Lo que ha contestado el servidor a lo que se preguntó en `asked`: lo que no aparezca no existe. */
  found: (notes: NoteNames, trash: NoteNames, asked: number) => {
    seen = new Map<string, Known>([
      ...[...trash].map(([id, name]) => [id, { state: 'trash', name }] as const),
      ...[...notes].map(([id, name]) => [id, { state: 'own', name }] as const),
    ]);
    consulted = true;
    wanted = false;
    stale = asked !== age;
    changed();
  },
  /** Puede haber cambiado: se sigue enseñando lo que había y se vuelve a consultar. */
  forget: () => {
    outdate();
    if (consulted) changed();
  },
  clear: () => {
    own = new Map();
    seen = new Map();
    consulted = stale = wanted = false;
    changed();
  },
};
authEvents.addEventListener(PRIVATE_SESSION_CLOSED_EVENT, noteLinks.clear);

const unread = 'Nota enlazada';
const textOf = (id: string, name: NoteName): string => {
  const known = read.get(id);
  if (known !== undefined) return known;
  if (reading.has(id) || reading.size >= DEEPEST) return unread;
  reading.add(id);
  try {
    const text = name.read(readLink);
    read.set(id, text);
    return text;
  } finally {
    reading.delete(id);
  }
};

export const readLink: LinkReader = id => {
  const name = own.get(id);
  if (name === undefined && (stale || !consulted)) wanted = true;
  if (wanted) ask();
  if (name !== undefined) return { id, state: 'own', text: textOf(id, name) };
  const known = seen.get(id);
  if (known?.state === 'own') return { id, state: 'own', text: textOf(id, known.name) };
  if (known) return { id, state: 'trash', text: `${textOf(id, known.name)} (en la papelera)` };
  return consulted ? { id, state: 'missing', text: 'Nota no disponible' } : unreadLink(id);
};
/** Un enlace sin mirar a dónde lleva. */
export const unreadLink: LinkReader = id => ({ id, state: 'unknown', text: unread });
