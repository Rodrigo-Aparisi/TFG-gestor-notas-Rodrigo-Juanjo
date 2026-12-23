import { recoverMedia } from '../../services/mediaRecovery';
vi.mock('../../services/mediaRecovery', () => ({ recoverMedia: vi.fn() }));
const media = (n: string) =>
  '/api/media/notes/11111111-1111-4111-8111-111111111111/attachments/' +
  n.padStart(8, '0') +
  '-1111-4111-8111-111111111111';
import { expect, it, vi } from 'vitest';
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
it('imprime títulos, listas y casillas como se ven, línea a línea', () => {
  const doc = document.implementation.createHTMLDocument('');
  buildPrintDocument(doc, 'Viaje', '## Maleta\n- [x] *Ropa*\n\n- Libro\n2. Agua\n__igual__', {});
  expect(doc.querySelector('h3')?.textContent).toBe('Maleta');
  expect(doc.querySelector('em')?.textContent).toBe('Ropa');
  expect(doc.body.textContent).toMatch(/☑\uFE0E? ?Ropa.*• Libro2\. Agua__igual__/s);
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
  expect(localImagePath(media('1'))).toBe(media('1'));
});
it('espera load, error o plazo, y permite cancelar', async () => {
  vi.mocked(recoverMedia).mockResolvedValue(false);
  vi.useFakeTimers();
  try {
    const image = document.createElement('img');
    const abort = new AbortController();
    const loaded = waitForImage(image, media('1'), abort.signal);
    image.dispatchEvent(new Event('load'));
    await expect(loaded).resolves.toBe(true);
    const failed = waitForImage(document.createElement('img'), media('2'), abort.signal);
    vi.advanceTimersByTime(10000);
    await vi.runAllTimersAsync();
    await expect(failed).resolves.toBe(false);
    const cancelled = waitForImage(document.createElement('img'), media('3'), abort.signal);
    abort.abort();
    await expect(cancelled).resolves.toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
it('imprime cada imagen en su sitio del texto y al final las que no lo tienen', () => {
  const doc = document.implementation.createHTMLDocument('');
  const mark = (n: string) => `![[img:${media(n).split('/').pop()}]]`;
  const content = `Antes ${mark('2')} después\n${mark('9')}\n${mark('2')}`;
  const { images } = buildPrintDocument(doc, 'Plano', content, {
    images: [media('1'), media('2')],
  });
  expect(images.map(({ url }) => url)).toEqual([media('2'), media('2'), media('1')]);
  const shown = [...doc.querySelectorAll('img')];
  expect(shown).toEqual(images.map(({ image }) => image));
  expect(shown[0]!.previousSibling?.textContent).toBe('Antes ');
  expect(shown[0]!.nextSibling?.textContent).toBe(' después');
  expect(doc.body.lastElementChild).toBe(shown[2]);
  expect(doc.body.textContent).not.toContain('img:');
});
