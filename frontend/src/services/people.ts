import { authEvents, PRIVATE_SESSION_CLOSED_EVENT } from '../utils/authEvents';

/** De quién habla cada `[[@id]]`. Solo se conoce a los miembros de los grupos que se han abierto. */
export interface Person {
  id: string;
  name: string;
  /** No, si ya no está en el grupo o si la nota no es de un grupo. */
  known: boolean;
}
export type PersonReader = (id: string) => Person;

let names: ReadonlyMap<string, string> = new Map();
let version = 0;
const listeners = new Set<() => void>();
const set = (next: ReadonlyMap<string, string>) => {
  names = next;
  version += 1;
  listeners.forEach(listener => listener());
};

export const people = {
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  snapshot: () => version,
  /** Los miembros del grupo que se está viendo. */
  set: (members: readonly { id: string; name: string }[]) => {
    const next = new Map(members.map(({ id, name }) => [id.toLowerCase(), name]));
    if (next.size === names.size && [...next].every(([id, name]) => names.get(id) === name)) return;
    set(next);
  },
  clear: () => set(new Map()),
};
authEvents.addEventListener(PRIVATE_SESSION_CLOSED_EVENT, people.clear);

export const readPerson: PersonReader = id => {
  const name = names.get(id);
  return { id, name: name ?? 'alguien', known: name !== undefined };
};
