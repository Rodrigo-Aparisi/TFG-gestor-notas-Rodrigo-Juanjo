import { recoverMedia } from '../services/mediaRecovery';
import { tokenStore } from '../services/tokenStore';
import { phone } from '../services/offline/phone';
import { mediaPath } from './mediaDescriptor';
import { trackPrivateImage } from './privateMedia';
export async function loadMediaImage(
  image: HTMLImageElement,
  value: string,
  signal: AbortSignal
): Promise<boolean> {
  let url: string;
  try {
    url = mediaPath(value);
  } catch {
    return false;
  }
  const epoch = tokenStore.epoch(),
    abort = new AbortController();
  const stop = () => abort.abort();
  signal.addEventListener('abort', stop, { once: true });
  const unsubscribe = tokenStore.subscribeClose(stop),
    dispose = trackPrivateImage(image);
  if (signal.aborted) abort.abort();
  let local = '';
  const attempt = (src: string) =>
    new Promise<boolean>(resolve => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        image.onload = null;
        image.onerror = null;
        abort.signal.removeEventListener('abort', failed);
        if (!ok) image.removeAttribute('src');
        resolve(ok);
      };
      const failed = () => finish(false);
      const timer = setTimeout(failed, 10000);
      // waitForImage recibe img nuevas del iframe e instala handlers antes de src; no necesita image.complete.
      image.onload = () => finish(true);
      image.onerror = failed;
      abort.signal.addEventListener('abort', failed, { once: true });
      if (abort.signal.aborted) {
        failed();
        return;
      }
      image.src = src;
    });
  let ok = false;
  try {
    // Lo guardado en el teléfono, sin esperar a la red.
    const saved = phone.state().mode === 'off' ? undefined : await phone.image(url);
    if (saved && !abort.signal.aborted) {
      local = URL.createObjectURL(saved);
      ok = await attempt(local);
    }
    if (!ok) ok = await attempt(url);
    if (
      !ok &&
      !abort.signal.aborted &&
      epoch === tokenStore.epoch() &&
      (await recoverMedia()) &&
      !abort.signal.aborted &&
      epoch === tokenStore.epoch()
    )
      ok = await attempt(url);
    return ok && !abort.signal.aborted && epoch === tokenStore.epoch();
  } finally {
    unsubscribe();
    signal.removeEventListener('abort', stop);
    const release = () => {
      dispose();
      if (local) URL.revokeObjectURL(local);
    };
    if (!ok || abort.signal.aborted) release();
    else signal.addEventListener('abort', release, { once: true });
  }
}
