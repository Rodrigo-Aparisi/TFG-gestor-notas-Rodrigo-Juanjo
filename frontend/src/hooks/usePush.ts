import { useSyncExternalStore } from 'react';
import { push } from '../services/push';

/** Los avisos en este aparato y los ajustes de la cuenta. */
export const usePush = () => useSyncExternalStore(push.subscribe, push.state);

/** Lo que hace falta para crear un recordatorio: si hay avisos y si la cuenta tiene dónde. */
export function usePushVia() {
  const { account } = usePush();
  return { offered: !!account?.publicKey, devices: !!account?.devices.length };
}
