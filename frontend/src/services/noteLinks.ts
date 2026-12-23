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
/** Las notas por su nombre. */
export type NoteNames = ReadonlyMap<string, string>;

interface Known {
  state: 'own' | 'trash';
  name: string;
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
const listeners = new Set<() => void>();
const changed = () => {
  version += 1;
  listeners.forEach(listener => listener());
};

const outdate = () => {
  stale = true;
  age += 1;
};

const same = (a: NoteNames, b: NoteNames) =>
  a.size === b.size && [...a].every(([id, name]) => b.get(id) === name);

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
    consulted = stale = false;
    changed();
  },
};
authEvents.addEventListener(PRIVATE_SESSION_CLOSED_EVENT, noteLinks.clear);

export const readLink: LinkReader = id => {
  const name = own.get(id);
  if (name !== undefined) return { id, state: 'own', text: name };
  if (stale || !consulted) ask();
  const known = seen.get(id);
  if (known?.state === 'own') return { id, state: 'own', text: known.name };
  if (known) return { id, state: 'trash', text: `${known.name} (en la papelera)` };
  return consulted
    ? { id, state: 'missing', text: 'Nota no disponible' }
    : { id, state: 'unknown', text: 'Nota enlazada' };
};
/** Para dar nombre a la nota enlazada: sus propios enlaces no se siguen, que podrían volver a ella. */
export const unreadLink: LinkReader = id => ({ id, state: 'unknown', text: 'Nota enlazada' });
