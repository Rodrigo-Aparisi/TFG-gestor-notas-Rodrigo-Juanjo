import { expect, it, jest } from '@jest/globals';
import { exportAsPDF, cancelPrint } from '../exportHelpers';
it('no imprime antes de cargar y cancela sin anunciar éxito', async () => {
  const promise = exportAsPDF('Título', 'Texto', { images: ['/note-images/a.png'] });
  const frame = document.querySelector('iframe')!;
  expect(frame.getAttribute('sandbox')).toBe('allow-same-origin allow-modals');
  const print = jest.spyOn(frame.contentWindow!, 'print').mockImplementation(() => {});
  expect(print).not.toHaveBeenCalled();
  cancelPrint();
  await promise;
  expect(print).not.toHaveBeenCalled();
  expect(document.querySelector('iframe')).toBeNull();
});
it('una imagen denegada exige confirmación antes de imprimir', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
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
