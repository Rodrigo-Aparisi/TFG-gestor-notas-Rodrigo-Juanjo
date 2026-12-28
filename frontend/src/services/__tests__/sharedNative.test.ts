import toast from 'react-hot-toast';
import type { Note } from '../../types';
import * as capture from '../capture';
import { shared, type Shared } from '../shared';

const receive = vi.spyOn(capture, 'receive');

/** Lo que la extensión de Compartir ha dejado en el iPhone, visto por el puente de Capacitor. */
function iphone(records: (Partial<Shared> & { id: string })[]) {
  const box = new Map(
    records.map(record => [
      record.id,
      { at: 1, title: '', text: '', url: '', photos: 0, accepted: true, ...record } as Shared,
    ])
  );
  const calls: Record<string, (options: { id: string; record: string }) => unknown> = {
    list: () => ({
      items: [...box.values()].map(record => ({
        record: JSON.stringify(record),
        photos: Array.from({ length: record.photos }, (_, n) => `file:///caja/${record.id}/${n}`),
      })),
    }),
    write: ({ id, record }) => void box.set(id, JSON.parse(record)),
    drop: ({ id }) => void box.delete(id),
    clear: () => box.clear(),
    owner: () => undefined,
  };
  const nativePromise = vi.fn(async (_plugin: string, method: string, options: never) =>
    calls[method](options)
  );
  vi.stubGlobal('Capacitor', {
    isNativePlatform: () => true,
    convertFileSrc: (path: string) => path.replace('file://', 'capacitor://localhost/_file_'),
    nativePromise,
  });
  return { box, nativePromise };
}

beforeEach(() => {
  receive.mockReset().mockImplementation(async ({ id }) => [{ id } as Note]);
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('lo compartido en el iPhone', () => {
  it('va a la bandeja con sus fotos y solo entonces se borra del teléfono', async () => {
    const { box } = iphone([{ id: 'a', title: 'Pan', photos: 2, account: 'ana' }]);
    const fetched = vi.fn(async (url: string) => new Response(url));
    vi.stubGlobal('fetch', fetched);
    receive.mockImplementation(async ({ id }) => {
      expect(box.has('a')).toBe(true);
      return [{ id } as Note];
    });
    expect(await shared.drain('ana')).toBe(1);
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([
      'capacitor://localhost/_file_/caja/a/0',
      'capacitor://localhost/_file_/caja/a/1',
    ]);
    expect(receive.mock.calls[0][0]).toMatchObject({ id: 'a', title: 'Pan' });
    expect(receive.mock.calls[0][0].files).toHaveLength(2);
    expect(box.size).toBe(0);
  });

  it('si una foto no se deja leer, no se guarda a medias ni se borra', async () => {
    const { box } = iphone([{ id: 'a', title: 'Pan', photos: 1 }]);
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    expect(await shared.drain('ana')).toBe(0);
    expect(receive).not.toHaveBeenCalled();
    expect(box.has('a')).toBe(true);
  });

  it('si una foto no se puede preparar, no se borra ninguna: se dice una vez y se reintenta', async () => {
    const told = vi.spyOn(toast, 'error').mockReturnValue('');
    const { box } = iphone([{ id: 'grande', title: 'Pan', photos: 2 }]);
    vi.stubGlobal('fetch', async (url: string) => new Response(url));
    receive.mockImplementation(async ({ id, files }) => {
      if (files) throw new capture.PhotoError('No se pudo preparar la foto');
      return [{ id } as Note];
    });
    expect(await shared.drain('ana')).toBe(0);
    expect(await shared.drain('ana')).toBe(0);
    expect(box.has('grande')).toBe(true);
    expect(told.mock.calls).toEqual([[expect.stringMatching(/Sigue en este iPhone/)]]);
    receive.mockImplementation(async ({ id }) => [{ id } as Note]);
    expect(await shared.drain('ana')).toBe(1);
    expect(receive.mock.lastCall?.[0].files).toHaveLength(2);
    expect(box.size).toBe(0);
  });

  it('lo de una cuenta no entra en la bandeja de otra', async () => {
    const { box } = iphone([{ id: 'a', text: 'pan', account: 'ana' }]);
    expect(await shared.drain('luis')).toBe(0);
    expect(await shared.waiting('ana')).toHaveLength(1);
    expect(box.has('a')).toBe(true);
  });

  it('si se cierra a medio borrar, no vuelve: la próxima vez se acaba de borrar', async () => {
    const { box, nativePromise } = iphone([{ id: 'a', text: 'pan', photos: 1 }]);
    const works = nativePromise.getMockImplementation()!;
    nativePromise.mockImplementation(async (plugin, method, options) => {
      if (method === 'drop') throw new Error('la app se ha cerrado');
      return works(plugin, method, options);
    });
    await expect(shared.drop('a')).rejects.toThrow();
    expect(box.get('a')).toMatchObject({ dropped: true, text: '' });
    expect(await shared.list()).toEqual([]);

    nativePromise.mockImplementation(works);
    expect(await shared.drain('ana')).toBe(0);
    expect(receive).not.toHaveBeenCalled();
    expect(box.size).toBe(0);
  });

  it('la extensión sabe de quién es el teléfono, y al cerrar sesión no queda nada', async () => {
    const { box, nativePromise } = iphone([{ id: 'a', text: 'pan' }]);
    expect(shared.available()).toBe(true);
    shared.activate('ana');
    expect(nativePromise).toHaveBeenCalledWith('SharedInbox', 'owner', { account: 'ana' });
    await shared.clear();
    expect(box.size).toBe(0);
  });
});
