import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { phone } from '../services/offline/phone';
import { SESSION_LOCKED } from '../utils/errorMessages';

const idle = () => () => undefined;

/** La copia de este teléfono, si la hay: sus notas y cómo va la subida. */
export function usePhone() {
  const state = useSyncExternalStore(phone.subscribe, phone.state);
  const { store, sync } = state;
  const onStore = useCallback((fn: () => void) => (store ? store.subscribe(fn) : idle()), [store]);
  const onSync = useCallback((fn: () => void) => (sync ? sync.subscribe(fn) : idle()), [sync]);
  const notes = useSyncExternalStore(onStore, () => store?.notes());
  const progress = useSyncExternalStore(onSync, () => sync?.state);
  return { ...state, notes, progress };
}

/** Si se está usando la copia porque no hay conexión. */
export function useOffline(): boolean {
  const { mode, progress } = usePhone();
  return mode === 'on' && progress?.reachable === false;
}

/** Si lo que falla no es la conexión: el iPhone no deja usar ahora la sesión guardada. */
export const useLocked = (): boolean => !!usePhone().progress?.locked;

/** Por qué algo no se puede hacer ahora: `offlineText`, salvo que lo que falle sea la sesión. */
export const useWhyNot = (offlineText: string): string =>
  useLocked() ? SESSION_LOCKED : offlineText;

/** Llama a `again` cuando vuelve la conexión, para traer lo que no se pudo cargar sin ella. */
export function useBackOnline(again: () => void) {
  const { progress } = usePhone();
  const reachable = progress?.reachable;
  const before = useRef(reachable);
  const latest = useRef(again);
  useEffect(() => {
    latest.current = again;
  });
  useEffect(() => {
    if (before.current === false && reachable) latest.current();
    before.current = reachable;
  }, [reachable]);
}
