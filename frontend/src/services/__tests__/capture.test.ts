import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachments } from '../attachments';
import { noteService } from '../api';
import { compose, fitPhoto, readClipboard, receive } from '../capture';
import { phone } from '../offline/phone';
import { tokenStore } from '../tokenStore';

const NOW = new Date(2026, 11, 24, 12);
const ID = '11111111-1111-4111-8111-1111111111ff';
const png = () => new Blob(['x'], { type: 'image/png' });
const ready = (value: unknown) =>
  vi.spyOn(phone, 'ready').mockResolvedValue(value as Awaited<ReturnType<typeof phone.ready>>);

beforeEach(() => {
  ready({});
  vi.spyOn(noteService, 'createNote').mockImplementation(
    async note => ({ note: { ...note } }) as never
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('qué nota sale de lo recibido', () => {
  it.each([
    [{ text: 'https://www.a.es/x' }, 'a.es', 'https://www.a.es/x'],
    [{ title: 'Receta', text: 'https://a.es/x' }, 'Receta', 'https://a.es/x'],
    [{ text: 'mira', url: 'https://a.es/x' }, '', 'mira\nhttps://a.es/x'],
    [{ text: 'mira https://a.es/x', url: 'https://a.es/x' }, '', 'mira https://a.es/x'],
    [{ title: 'Hola', text: 'Hola' }, '', 'Hola'],
    [{ files: [png()] }, 'Foto del 24 de diciembre', ''],
    [{ files: [png(), png()] }, 'Fotos del 24 de diciembre', ''],
    [{ title: 't'.repeat(201), text: 'x' }, '', `${'t'.repeat(201)}\nx`],
  ])('%#', (captured, title, content) => {
    expect(compose(captured, NOW)).toEqual({ title, content });
  });
});

describe('guardar en la bandeja', () => {
  it('con copia en el teléfono se guarda aquí y se pide subirla', async () => {
    const store = { capture: vi.fn(), note: vi.fn(() => ({ id: ID })) };
    const sync = { request: vi.fn() };
    ready({ store, sync });
    const photo = png();
    await receive({ id: ID, text: 'Hola', files: [photo] }, NOW);
    expect(store.capture).toHaveBeenCalledWith(ID, { title: '', content: 'Hola' }, [
      { id: expect.any(String), blob: photo },
    ]);
    expect(sync.request).toHaveBeenCalled();
    expect(noteService.createNote).not.toHaveBeenCalled();
  });

  it('sin copia sube antes las fotos y la nota nace con ellas', async () => {
    vi.spyOn(attachments, 'upload').mockResolvedValue({ id: 'a1' } as never);
    await receive({ id: ID, files: [png()] }, NOW);
    expect(noteService.createNote).toHaveBeenCalledWith({
      id: ID,
      title: 'Foto del 24 de diciembre',
      content: '',
      inbox: true,
      attachmentIds: ['a1'],
    });
  });

  it('lo que no cabe sigue en otra nota, con los mismos ids si se repite', async () => {
    const text = 'a'.repeat(50_001);
    await receive({ id: ID, text }, NOW);
    await receive({ id: ID, text }, NOW);
    const calls = vi.mocked(noteService.createNote).mock.calls.map(([note]) => note);
    expect(calls.map(note => note.content.length)).toEqual([50_000, 1, 50_000, 1]);
    expect((calls[1] as { id?: string }).id).toBe('11111111-1111-4111-8111-111111111200');
    expect((calls[3] as { id?: string }).id).toBe((calls[1] as { id?: string }).id);
  });

  it('si la sesión cambia mientras se prepara, no se guarda en la otra cuenta', async () => {
    const store = { capture: vi.fn(), note: vi.fn() };
    let open = (_: unknown) => undefined as void;
    vi.spyOn(phone, 'ready').mockReturnValue(new Promise(done => (open = done as never)));
    const saving = receive({ id: ID, text: 'Hola' }, NOW);
    await Promise.resolve();
    tokenStore.clear();
    open({ store });
    await expect(saving).rejects.toThrow();
    expect(store.capture).not.toHaveBeenCalled();
  });

  it('si cambia mientras suben las fotos, la nota no nace en la otra cuenta', async () => {
    vi.spyOn(attachments, 'upload').mockImplementation(async () => {
      tokenStore.clear();
      return { id: 'a1' } as never;
    });
    await expect(receive({ id: ID, files: [png()] }, NOW)).rejects.toThrow();
    expect(noteService.createNote).not.toHaveBeenCalled();
  });

  it('si no hay nada, no crea nada', async () => {
    expect(await receive({ text: '  ' }, NOW)).toEqual([]);
    expect(noteService.createNote).not.toHaveBeenCalled();
  });
});

describe('las fotos', () => {
  const bitmap = (width: number, height: number) =>
    vi.stubGlobal('createImageBitmap', async () => ({ width, height, close: () => undefined }));

  it('si ya valen no se tocan', async () => {
    bitmap(4000, 3000);
    const photo = png();
    expect(await fitPhoto(photo)).toBe(photo);
  });

  it('si son demasiado grandes se reducen', async () => {
    bitmap(9000, 4500);
    const small = new Blob(['s'], { type: 'image/jpeg' });
    const size: number[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillRect: vi.fn(),
      drawImage: vi.fn(),
    } as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      this: HTMLCanvasElement,
      done
    ) {
      size.push(this.width, this.height);
      done(small);
    });
    expect(await fitPhoto(png())).toBe(small);
    expect(size).toEqual([4000, 2000]);
  });

  it('si no se pueden abrir y no son de un tipo admitido, lo dice', async () => {
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error()));
    await expect(fitPhoto(new Blob(['x'], { type: 'image/heic' }))).rejects.toThrow('abrir');
  });
});

describe('pegar', () => {
  const clipboard = (value: unknown) =>
    vi.stubGlobal('navigator', { ...navigator, clipboard: value });
  const item = (parts: Record<string, Blob>) => ({
    types: Object.keys(parts),
    getType: async (type: string) => parts[type],
  });

  it('de una foto copiada coge la foto', async () => {
    const photo = png();
    clipboard({
      read: async () => [item({ 'text/html': new Blob(['<img>']), 'image/png': photo })],
    });
    expect(await readClipboard()).toEqual({ text: '', files: [photo] });
  });

  it('vacío o sin permiso no es nada', async () => {
    clipboard({ read: async () => [] });
    expect(await readClipboard()).toBeUndefined();
    clipboard({ read: () => Promise.reject(new DOMException('no', 'NotAllowedError')) });
    expect(await readClipboard()).toBeUndefined();
    clipboard({ readText: async () => 'hola' });
    expect(await readClipboard()).toEqual({ text: 'hola' });
  });
});
