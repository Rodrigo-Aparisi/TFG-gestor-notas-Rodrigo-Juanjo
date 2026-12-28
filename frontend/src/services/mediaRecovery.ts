import { getErrorCode } from '../utils/errorMessages';
import { authService } from './auth';
import { mediaFetch } from './mediaFetch';
import { tokenStore } from './tokenStore';
import { mediaCookieRevision } from './sessionLifecycle';
interface Ports {
  check(): Promise<string>;
  refresh(revision: string): Promise<unknown>;
  revision(): string;
  epoch(): number;
}
export function createMediaRecovery(ports: Ports) {
  let flight: { epoch: number; promise: Promise<boolean> } | undefined;
  return function recover(): Promise<boolean> {
    const epoch = ports.epoch();
    if (flight?.epoch === epoch) return flight.promise;
    const revision = ports.revision();
    const promise = (async () => {
      try {
        const code = await ports.check();
        if (epoch !== ports.epoch()) return false;
        if (code !== 'MISSING' && code !== 'EXPIRED') return false;
        await ports.refresh(revision);
        return epoch === ports.epoch();
      } catch {
        return false;
      }
    })().finally(() => {
      if (flight?.promise === promise) flight = undefined;
    });
    flight = { epoch, promise };
    return promise;
  };
}
export const recoverMedia = createMediaRecovery({
  revision: mediaCookieRevision,
  epoch: tokenStore.epoch,
  refresh: revision => authService.refreshMediaCookies(revision),
  check: async () => {
    const abort = new AbortController();
    const unsubscribe = tokenStore.subscribeClose(() => abort.abort());
    const timer = setTimeout(() => abort.abort(), 5000);
    try {
      const r = await mediaFetch('/api/media/session', {
        cache: 'no-store',
        signal: abort.signal,
      });
      if (r.status === 204) return 'VALID';
      if (r.status !== 401) return 'UNAVAILABLE';
      const body = await r.json();
      return getErrorCode({ response: { data: body } }) === 'MEDIA_RENEW' ? 'EXPIRED' : 'CLOSED';
    } finally {
      clearTimeout(timer);
      unsubscribe();
    }
  },
});
