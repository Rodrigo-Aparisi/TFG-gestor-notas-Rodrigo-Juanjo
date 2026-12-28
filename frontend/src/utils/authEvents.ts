/**
 * Event bus for auth events outside the React tree.
 * Allows api.ts to signal session expiry without window.location.href.
 */
export const authEvents = new EventTarget();

export const SESSION_EXPIRED_EVENT = 'session-expired';

export function emitSessionExpired(): void {
  authEvents.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}

/** El servidor no ha contestado a tiempo si la sesión sigue viva: no se enseña nada privado sin saberlo. */
export const SESSION_UNCONFIRMED_EVENT = 'session-unconfirmed';
export function emitSessionUnconfirmed(): void {
  authEvents.dispatchEvent(new Event(SESSION_UNCONFIRMED_EVENT));
}

export const PRIVATE_SESSION_CLOSED_EVENT = 'private-session-closed';
export function emitPrivateSessionClosed(): void {
  authEvents.dispatchEvent(new Event(PRIVATE_SESSION_CLOSED_EVENT));
}

export const TOKEN_UPDATED_EVENT = 'token-updated';
