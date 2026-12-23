import { useSyncExternalStore } from 'react';

const WIDE = '(min-width: 1024px)';
const watchWidth = (changed: () => void) => {
  const query = window.matchMedia?.(WIDE);
  query?.addEventListener?.('change', changed);
  return () => query?.removeEventListener?.('change', changed);
};
const isWide = () => !!window.matchMedia?.(WIDE)?.matches;

/** Hay sitio para dos cosas una al lado de la otra. */
export const useWide = () => useSyncExternalStore(watchWidth, isWide);
