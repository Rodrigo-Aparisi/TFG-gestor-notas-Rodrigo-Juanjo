import { mediaFetch } from '../services/mediaFetch';
import { recoverMedia } from '../services/mediaRecovery';
import { isNativeApp } from '../services/nativeApp';
import { tokenStore } from '../services/tokenStore';
import { phone } from '../services/offline/phone';
import { isPhotoUrl } from './localPhoto';
import { viewableUrl } from './mediaDescriptor';
import { trackPrivateImage } from './privateMedia';
export async function loadMediaImage(
  image: HTMLImageElement,
  value: string,
  signal: AbortSignal
): Promise<boolean> {
  let url: string;
  try {
    url = viewableUrl(value);
  } catch {
    return false;
  }
  // Una foto sin subir solo está aquí: no hay nada que pedir a la red.
  const remote = !isPhotoUrl(url);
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
  const paint = (photo: Blob) => {
    if (local) URL.revokeObjectURL(local);
    local = URL.createObjectURL(photo);
    return attempt(local);
  };
  /** Del servidor. En la app un `<img>` no puede llevar la llave: se pide aparte y se pinta. */
  const ask = async () => {
    if (!isNativeApp()) return attempt(url);
    const limit = new AbortController();
    const cut = () => limit.abort();
    const timer = setTimeout(cut, 10000);
    abort.signal.addEventListener('abort', cut, { once: true });
    if (abort.signal.aborted) cut();
    try {
      const response = await mediaFetch(url, { signal: limit.signal });
      const photo = response.ok ? await response.blob() : undefined;
      return !!photo && !limit.signal.aborted && (await paint(photo));
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      abort.signal.removeEventListener('abort', cut);
    }
  };
  let ok = false;
  try {
    // Lo guardado en el teléfono, sin esperar a la red.
    const saved = phone.state().mode === 'off' ? undefined : await phone.image(url);
    if (saved && !abort.signal.aborted) ok = await paint(saved);
    if (!ok && remote) ok = await ask();
    if (
      !ok &&
      remote &&
      !abort.signal.aborted &&
      epoch === tokenStore.epoch() &&
      (await recoverMedia()) &&
      !abort.signal.aborted &&
      epoch === tokenStore.epoch()
    )
      ok = await ask();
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
