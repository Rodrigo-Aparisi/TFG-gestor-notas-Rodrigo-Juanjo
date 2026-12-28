import { loadMediaImage } from '../../utils/loadMediaImage';
import { authService } from '../auth';
import { mediaFetch } from '../mediaFetch';
import { recoverMedia } from '../mediaRecovery';
import { download } from '../offline/images';
import { closeSession } from '../sessionLifecycle';
import { tokenStore } from '../tokenStore';

const ID = '11111111-1111-4111-8111-111111111111';
const path = `/api/media/notes/${ID}/attachments/${ID}`;
const SERVER = 'http://localhost:3001';
const photo = () => new Response('x', { headers: { 'Content-Type': 'image/png' } });
const denied = (code: string) =>
  new Response(JSON.stringify({ error: { code, message: 'No' } }), { status: 401 });

const server = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const bearer = (call = 0) => new Headers(server.mock.calls[call][1]?.headers).get('Authorization');
let urls: Set<string>;

/** jsdom no carga imágenes: se da por cargada la que tenga una dirección que existe. */
const image = () => {
  const img = document.createElement('img');
  const seen: string[] = [];
  Object.defineProperty(img, 'src', {
    set(value: string) {
      seen.push(value);
      queueMicrotask(() => (urls.has(value) ? img.onload : img.onerror)?.call(img, new Event('x')));
    },
  });
  return { img, seen };
};

beforeEach(() => {
  localStorage.clear();
  closeSession();
  tokenStore.set('llave');
  urls = new Set();
  server.mockReset();
  vi.stubEnv('VITE_API_URL', `${SERVER}/api`);
  vi.stubGlobal('fetch', server);
  vi.stubGlobal('Capacitor', {
    isNativePlatform: () => true,
    nativePromise: async () => ({ status: 200, data: { token: 'nueva' } }),
  });
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
    const url = `blob:${urls.size}`;
    urls.add(url);
    return url;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(url => void urls.delete(url));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('en la app la imagen se pide con la llave y se pinta desde la memoria', async () => {
  server.mockResolvedValue(photo());
  const leave = new AbortController();
  const { img, seen } = image();
  expect(await loadMediaImage(img, path, leave.signal)).toBe(true);
  expect(server.mock.calls[0][0]).toBe(SERVER + path);
  expect(bearer()).toBe('Bearer llave');
  expect(seen).toEqual(['blob:0']);
  expect(urls.size).toBe(1);
  leave.abort();
  expect(urls.size).toBe(0);
});

it('con la llave caducada renueva una vez y la vuelve a pedir', async () => {
  server
    .mockResolvedValueOnce(denied('MEDIA_RENEW'))
    .mockResolvedValueOnce(denied('MEDIA_RENEW'))
    .mockResolvedValueOnce(photo());
  const { img } = image();
  expect(await loadMediaImage(img, path, new AbortController().signal)).toBe(true);
  expect(server.mock.calls.map(([url]) => url)).toEqual([
    SERVER + path,
    `${SERVER}/api/media/session`,
    SERVER + path,
  ]);
  expect(bearer(1)).toBe('Bearer llave');
  expect(bearer(2)).toBe('Bearer nueva');
});

it('si otra imagen ya ha renovado la llave, repite con la nueva sin preguntar más', async () => {
  server.mockImplementationOnce(async () => {
    tokenStore.set('nueva');
    return denied('MEDIA_RENEW');
  });
  server.mockResolvedValueOnce(photo());
  expect(await download(path)).toHaveProperty('type', 'image/png');
  expect(server).toHaveBeenCalledTimes(2);
  expect(bearer(1)).toBe('Bearer nueva');
});

it('si la sesión se cierra mientras llega, no se pinta ni queda en memoria', async () => {
  let arrive!: (value: Response) => void;
  server.mockReturnValue(new Promise(yes => (arrive = yes)));
  const { img, seen } = image();
  const loading = loadMediaImage(img, path, new AbortController().signal);
  await vi.waitFor(() => expect(server).toHaveBeenCalled());
  closeSession();
  arrive(photo());
  expect(await loading).toBe(false);
  expect(server.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(seen).toEqual([]);
  expect(urls.size).toBe(0);
});

it('las imágenes que se guardan en el teléfono se piden igual', async () => {
  server.mockResolvedValue(photo());
  expect(await download(path)).toHaveProperty('type', 'image/png');
  expect(server.mock.calls[0][0]).toBe(SERVER + path);
  expect(bearer()).toBe('Bearer llave');
});

it('una sesión cerrada por el servidor no se renueva', async () => {
  const renew = vi.spyOn(authService, 'refreshMediaCookies');
  server.mockResolvedValue(denied('MEDIA_CLOSED'));
  expect(await recoverMedia()).toBe(false);
  expect(renew).not.toHaveBeenCalled();
});

it.each(['https://otro.test/api/media/x', '//otro.test/api/media/x', '/api/media/../users/me'])(
  'la llave no sale hacia %s',
  async url => {
    await expect(mediaFetch(url)).rejects.toThrow();
    expect(server).not.toHaveBeenCalled();
  }
);

it('en el navegador se sigue pidiendo con la cookie y sin llave', async () => {
  vi.stubGlobal('Capacitor', undefined);
  server.mockResolvedValue(photo());
  await download(path);
  expect(server.mock.calls[0][0]).toBe(path);
  expect(server.mock.calls[0][1]?.credentials).toBe('same-origin');
  expect(bearer()).toBeNull();
  urls.add(path);
  const { img, seen } = image();
  expect(await loadMediaImage(img, path, new AbortController().signal)).toBe(true);
  expect(seen).toEqual([path]);
  expect(server).toHaveBeenCalledTimes(1);
});
