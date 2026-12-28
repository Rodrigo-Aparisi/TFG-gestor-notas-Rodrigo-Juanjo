import { closeAppSession } from './appSession';
import { logoutsSettled, sessionClosedError, tokenStore } from './tokenStore';
const VERSION = 'olympus.session.version';
const LOGOUT = 'olympus.session.logout.';
export const sessionVersion = (): string => localStorage.getItem(VERSION) || 'legacy';
/** Ata un trabajo a la sesión de ahora: lo que devuelve falla si ya se ha cerrado o es otra. */
export function sameSession(): () => void {
  const version = sessionVersion();
  const epoch = tokenStore.epoch();
  return () => {
    if (version !== sessionVersion() || epoch !== tokenStore.epoch()) throw sessionClosedError();
  };
}
let localVersion = sessionVersion();
export const localSessionVersion = (): string => localVersion;
export function synchronizeSession(): boolean {
  const current = sessionVersion();
  if (current === localVersion) return false;
  localVersion = current;
  tokenStore.clear();
  return true;
}
window.addEventListener('storage', event => {
  if (event.key === VERSION || event.key === null) synchronizeSession();
});
export function beginSession(): void {
  // randomUUID requiere HTTPS o localhost, presentes en producción y e2e.
  localVersion = crypto.randomUUID();
  localStorage.setItem(VERSION, localVersion);
  localStorage.removeItem('user');
  tokenStore.clear();
}
/** El cierre que decide este dispositivo. `beginLogout` no pasa por aquí: su aviso ya tira la llave. */
export function closeSession(): void {
  beginSession();
  closeAppSession();
}
export function beginLogout(): () => void {
  const key = LOGOUT + crypto.randomUUID();
  localStorage.setItem(key, String(Date.now() + 3000));
  beginSession();
  return () => localStorage.removeItem(key);
}
export async function waitForSessionLogouts(): Promise<void> {
  for (;;) {
    await logoutsSettled();
    const now = Date.now();
    let until = now;
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(LOGOUT)) continue;
      const deadline = Number(localStorage.getItem(key));
      if (!Number.isFinite(deadline) || deadline <= now || deadline > now + 3000)
        localStorage.removeItem(key);
      else until = Math.max(until, deadline);
    }
    if (until === now) return;
    await new Promise<void>(resolve => setTimeout(resolve, Math.min(50, until - now)));
  }
}

const MEDIA_REVISION = 'olympus.session.media-revision';
export const mediaCookieRevision = (): string => localStorage.getItem(MEDIA_REVISION) || 'initial';
export const markMediaCookies = (): void =>
  localStorage.setItem(MEDIA_REVISION, crypto.randomUUID());
