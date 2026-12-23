import { useSyncExternalStore } from 'react';
import '../services/noteLinkSource';
import { noteLinks } from '../services/noteLinks';

/** Vuelve a pintar cuando cambia el nombre o el estado de alguna nota enlazada. */
export const useNoteLinks = () => useSyncExternalStore(noteLinks.subscribe, noteLinks.snapshot);
