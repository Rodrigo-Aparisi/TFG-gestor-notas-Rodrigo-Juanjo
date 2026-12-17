const media = (n: string) =>
  '/api/media/notes/11111111-1111-4111-8111-111111111111/attachments/' +
  n.padStart(8, '0') +
  '-1111-4111-8111-111111111111';
import { tokenStore } from '../../services/tokenStore';
import { expect, it, vi } from 'vitest';
import { exportAsPDF, cancelPrint } from '../exportHelpers';
it('no imprime antes de cargar y cancela sin anunciar éxito', async () => {
  const promise = exportAsPDF('Título', 'Texto', { images: [media('1')] });
  const frame = document.querySelector('iframe')!;
  expect(frame.getAttribute('sandbox')).toBe('allow-same-origin allow-modals');
  const print = vi.spyOn(frame.contentWindow!, 'print').mockImplementation(() => {});
  expect(print).not.toHaveBeenCalled();
  cancelPrint();
  await promise;
  expect(print).not.toHaveBeenCalled();
  expect(document.querySelector('iframe')).toBeNull();
});
it('una imagen denegada exige confirmación antes de imprimir', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  try {
    await exportAsPDF('Título', 'Texto', { images: ['https://otro.test/a.png'] });
    expect(confirm).toHaveBeenCalledWith(
      'No se pudieron cargar todas las imágenes. ¿Imprimir sin ellas?'
    );
    expect(document.querySelector('iframe')).toBeNull();
  } finally {
    confirm.mockRestore();
  }
});
it('el cierre de sesión retira el src y el iframe pendiente sin imprimir', async () => {
  const pending = exportAsPDF('Privado', 'Texto', {
    images: [media('1'), media('2')],
  });
  const frame = document.querySelector('iframe')!;
  const image = frame.contentDocument!.querySelector('img')!;
  const print = vi.spyOn(frame.contentWindow!, 'print').mockImplementation(() => {});
  image.dispatchEvent(new Event('load'));
  tokenStore.clear();
  await pending;
  expect(image.getAttribute('src')).toBeNull();
  expect(frame.isConnected).toBe(false);
  expect(print).not.toHaveBeenCalled();
});
it('una exportación nueva cancela completamente la anterior', async () => {
  const first = exportAsPDF('Primera', 'Texto', {
    images: [media('1'), media('2')],
  });
  const old = document.querySelector('iframe')!;
  const image = old.contentDocument!.querySelector('img')!;
  image.dispatchEvent(new Event('load'));
  const second = exportAsPDF('Segunda', 'Texto', { images: [media('3')] });
  cancelPrint();
  await Promise.all([first, second]);
  expect(image.getAttribute('src')).toBeNull();
  expect(document.querySelector('iframe')).toBeNull();
});
