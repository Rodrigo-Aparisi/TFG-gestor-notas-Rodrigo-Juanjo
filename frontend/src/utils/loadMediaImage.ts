import { recoverMedia } from '../services/mediaRecovery';
import { tokenStore } from '../services/tokenStore';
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
  const attempt = () =>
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
      image.src = url;
    });
  let ok = false;
  try {
    ok = await attempt();
    if (
      !ok &&
      !abort.signal.aborted &&
      epoch === tokenStore.epoch() &&
      (await recoverMedia()) &&
      !abort.signal.aborted &&
      epoch === tokenStore.epoch()
    )
      ok = await attempt();
    return ok && !abort.signal.aborted && epoch === tokenStore.epoch();
  } finally {
    unsubscribe();
    signal.removeEventListener('abort', stop);
    if (!ok || abort.signal.aborted) dispose();
    else {
      signal.addEventListener('abort', dispose, { once: true });
    }
  }
}
