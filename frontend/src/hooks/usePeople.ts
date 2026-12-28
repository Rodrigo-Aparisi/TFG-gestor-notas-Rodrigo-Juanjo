import { useSyncExternalStore } from 'react';
import { people } from '../services/people';

/** Vuelve a pintar cuando se sabe el nombre de alguien, cambia o deja el grupo. */
export const usePeople = () => useSyncExternalStore(people.subscribe, people.snapshot);
