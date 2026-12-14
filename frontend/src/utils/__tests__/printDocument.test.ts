import { expect, it, jest } from '@jest/globals';
import { buildPrintDocument, localImagePath, waitForImage } from '../printDocument';
it('título, autor y contenido hostiles son texto; solo genera formato cerrado', () => {
  const doc = document.implementation.createHTMLDocument('');
  const hostile = '<img src=x onerror=alert(1)><script>parent.pwned=1</script>';
  buildPrintDocument(doc, hostile, '**negrita**\n' + hostile, { author: hostile });
  expect(doc.title).toBe(hostile);
  expect(doc.querySelectorAll('script,img,iframe,form,a')).toHaveLength(0);
  expect(doc.querySelector('strong')?.textContent).toBe('negrita');
  expect(doc.body.textContent).toContain(hostile);
  expect(
    doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content')
  ).toContain("script-src 'none'");
});
it.each([
  'https://otro.test/a.png',
  'javascript:alert(1)',
  '//otro.test/a',
  '/uploads/note-images/../a',
  '/uploads/note-images/%2e%2e/a',
  '/uploads/note-images/a" onerror="x',
])('rechaza fuente %s', value => {
  expect(() => localImagePath(value)).toThrow('Imagen no permitida');
});
it('admite únicamente rutas locales cerradas', () => {
  expect(localImagePath('/uploads/note-images/a.png')).toBe('/uploads/note-images/a.png');
});
it('espera load, error o plazo, y permite cancelar', async () => {
  jest.useFakeTimers();
  try {
    const image = document.createElement('img');
    const abort = new AbortController();
    const loaded = waitForImage(image, '/note-images/a.png', abort.signal);
    image.dispatchEvent(new Event('load'));
    await expect(loaded).resolves.toBe(true);
    const failed = waitForImage(document.createElement('img'), '/note-images/b.png', abort.signal);
    jest.advanceTimersByTime(10000);
    await expect(failed).resolves.toBe(false);
    const cancelled = waitForImage(
      document.createElement('img'),
      '/note-images/c.png',
      abort.signal
    );
    abort.abort();
    await expect(cancelled).resolves.toBe(false);
    expect(jest.getTimerCount()).toBe(0);
  } finally {
    jest.useRealTimers();
  }
});
