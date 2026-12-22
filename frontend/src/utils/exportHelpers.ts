import toast from 'react-hot-toast';
import { confirmDialog } from './confirmDialog';
import { buildPrintDocument, PrintOptions, waitForImage } from './printDocument';
import { authEvents, PRIVATE_SESSION_CLOSED_EVENT } from './authEvents';
import { tokenStore } from '../services/tokenStore';
let current: AbortController | undefined;
export function cancelPrint(): void {
  current?.abort();
}
authEvents.addEventListener(PRIVATE_SESSION_CLOSED_EVENT, cancelPrint);
export async function exportAsPDF(
  title: string,
  content: string,
  options: PrintOptions = {}
): Promise<void> {
  cancelPrint();
  const abort = new AbortController();
  current = abort;
  const epoch = tokenStore.epoch();
  const source = window.location.href;
  const frame = document.createElement('iframe');
  frame.id = 'pdf-print-frame';
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
  frame.setAttribute('title', 'Documento para imprimir');
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:1px';
  document.body.appendChild(frame);
  const remove = () => {
    frame.contentDocument?.querySelectorAll('img').forEach(image => image.removeAttribute('src'));
    frame.remove();
  };
  abort.signal.addEventListener('abort', remove, { once: true });
  try {
    const doc = frame.contentDocument;
    if (!doc) throw new Error('Documento no disponible');
    const { images, rejected } = buildPrintDocument(doc, title, content, options);
    const loaded = await Promise.all(
      images.map(({ image, url }) => waitForImage(image, url, abort.signal))
    );
    if (abort.signal.aborted || tokenStore.epoch() !== epoch || window.location.href !== source)
      return;
    if (
      (rejected || loaded.some(value => !value)) &&
      !(await confirmDialog({
        title: 'Imprimir nota',
        message: 'No se pudieron cargar todas las imágenes. ¿Imprimir sin ellas?',
        confirmText: 'Imprimir sin imágenes',
      }))
    )
      return;
    if (abort.signal.aborted || tokenStore.epoch() !== epoch || window.location.href !== source)
      return;
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
  } catch {
    if (!abort.signal.aborted) toast.error('No se pudo preparar la impresión');
  } finally {
    abort.abort();
    if (current === abort) current = undefined;
    frame.remove();
  }
}
