import { authEvents, PRIVATE_SESSION_CLOSED_EVENT } from './authEvents';
const pending = new Set<HTMLImageElement>();
function stop(image: HTMLImageElement): void {
  image.onload = null;
  image.onerror = null;
  image.removeAttribute('src');
}
export function trackPrivateImage(image: HTMLImageElement): () => void {
  pending.add(image);
  return () => {
    pending.delete(image);
    stop(image);
  };
}
export function cancelPrivateMedia(): void {
  pending.forEach(stop);
  pending.clear();
  document.querySelectorAll<HTMLImageElement>('img[src]').forEach(image => {
    const path = new URL(image.src, window.location.origin).pathname;
    if (/^\/(?:uploads\/|note-images\/|api\/media\/)/.test(path)) stop(image);
  });
}
authEvents.addEventListener(PRIVATE_SESSION_CLOSED_EVENT, cancelPrivateMedia);
