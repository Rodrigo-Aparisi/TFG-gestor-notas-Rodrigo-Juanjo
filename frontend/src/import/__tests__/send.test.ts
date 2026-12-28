import type { AxiosAdapter, InternalAxiosRequestConfig } from 'axios';
import { AxiosError } from 'axios';
import api from '../../services/api';
import { closeSession } from '../../services/sessionLifecycle';
import { Progress, sendNotes } from '../send';
import { EntryError, NotePart, ReadyNote, SourceImage } from '../types';
import { PNG } from './zips';

type Answer =
  | { status: number; code?: string; headers?: Record<string, string> }
  | 'sin red'
  | 'sin llavero';

/** Un servidor de mentira que guarda lo que le llega y falla cuando se le dice. */
const server = {
  batches: [] as string[][],
  images: [] as { url: string; type: unknown; body: Uint8Array }[],
  saved: new Set<string>(),
  answers: [] as { url: RegExp; answer: Answer }[],
};

const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
  const url = config.url ?? '';
  const planned = server.answers.findIndex(({ url: at }) => at.test(url));
  if (planned >= 0) {
    const [{ answer }] = server.answers.splice(planned, 1);
    if (answer === 'sin red') throw new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
    if (answer === 'sin llavero') throw new AxiosError('No', 'KEYCHAIN', config);
    const { status, code, headers = {} } = answer;
    const response = { status, data: { error: { code } }, statusText: '', headers, config };
    throw new AxiosError('fallo', AxiosError.ERR_BAD_RESPONSE, config, null, response);
  }
  let data: unknown = {};
  if (url === '/imports') data = { import: { id: 'imp', folderId: 7 } };
  else if (config.data instanceof Blob) {
    server.images.push({
      url,
      type: config.headers['Content-Type'],
      body: new Uint8Array(await config.data.arrayBuffer()),
    });
    data = { state: 'attached' };
  } else {
    const { notes } = JSON.parse(config.data as string) as { notes: { key: string }[] };
    server.batches.push(notes.map(({ key }) => key));
    data = {
      notes: notes.map(({ key }) => {
        const state = key.startsWith('vieja') ? 'exists' : server.saved.has(key) ? 'mine' : 'new';
        server.saved.add(key);
        return { key, id: `id-${key}`, state };
      }),
    };
  }
  return { data, status: 200, statusText: 'OK', headers: {}, config };
};

const picture = (name: string, bytes: Uint8Array | Error = PNG): SourceImage => ({
  name,
  identity: async () => name,
  read: async () => {
    if (bytes instanceof Error) throw bytes;
    return bytes;
  },
});
const part = (key: string, images: SourceImage[] = [], content = 'texto'): NotePart => ({
  key,
  title: key,
  content,
  pinned: false,
  created: '2020-01-01T00:00:00.000Z',
  updated: '2020-01-01T00:00:00.000Z',
  images,
});
const ready = (...parts: NotePart[]): ReadyNote[] =>
  parts.map(one => ({
    name: one.title,
    trashed: false,
    labels: [],
    parts: [one],
    leftOut: [],
  }));
const send = (
  notes: ReadyNote[],
  signal = new AbortController().signal,
  onProgress: (progress: Progress) => void = vi.fn()
) =>
  sendNotes(
    { source: 'keep', folder: 'Google Keep, 25 dic', fingerprint: 'f', notes },
    {
      signal,
      onProgress,
    }
  );

let waits: number[] = [];
beforeEach(() => {
  Object.assign(server, { batches: [], images: [], saved: new Set(), answers: [] });
  api.defaults.adapter = adapter;
  // Las esperas entre intentos, sin esperar.
  waits = [];
  const real = globalThis.setTimeout;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms = 0) => {
    if (ms >= 1000) waits.push(ms / 1000);
    return real(run, 0);
  }) as typeof setTimeout);
});
afterEach(() => vi.restoreAllMocks());

it('envía las notas de 50 en 50, y menos si pesan mucho', async () => {
  const many = ready(...Array.from({ length: 51 }, (_, i) => part(`n${i}`)));
  const heavy = ready(...['a', 'b', 'c'].map(key => part(key, [], 'ñ'.repeat(50_000 * 2.4))));
  const progress = vi.fn();
  const sent = await send([...many, ...heavy], undefined, progress);
  expect(server.batches.map(keys => keys.length)).toEqual([50, 3, 1]);
  expect(sent).toMatchObject({ folderId: 7, notes: 54, fresh: 54, already: 0, images: 0 });
  expect(progress).toHaveBeenLastCalledWith({ notes: 54, fresh: 54, images: 0 });
});

it('pone cada imagen en su nota, tal cual, y no toca las notas que ya estaban', async () => {
  const sent = await send(
    ready(part('a', [picture('1.png'), picture('2.png')]), part('vieja', [picture('3.png')]))
  );
  expect(server.images.map(({ url, type }) => [url, type])).toEqual([
    ['/imports/imp/notes/id-a/images/0', 'image/png'],
    ['/imports/imp/notes/id-a/images/1', 'image/png'],
  ]);
  expect(server.images[0].body).toEqual(PNG);
  expect(sent).toMatchObject({ notes: 1, already: 1, images: 2, leftOut: [] });
});

it('si se va la conexión o el servidor pide esperar, sigue solo', async () => {
  server.answers = [
    { url: /notes$/, answer: 'sin red' },
    { url: /notes$/, answer: { status: 429, headers: { 'retry-after': '3' } } },
    { url: /images/, answer: { status: 503, code: 'ATTACHMENT_TEMPORARY' } },
  ];
  const sent = await send(ready(part('a', [picture('1.png')])));
  expect(sent).toMatchObject({ notes: 1, images: 1 });
  expect(server.batches).toEqual([['a']]);
  expect(waits).toEqual([1, 3, 1]);
});

it('si el iPhone no deja usar la sesión un momento, también sigue solo', async () => {
  server.answers = [{ url: /notes$/, answer: 'sin llavero' }];
  expect(await send(ready(part('a')))).toMatchObject({ notes: 1 });
  expect(waits).toEqual([1]);
});

it('si no vuelve, se para con el fallo; al repetir termina sin duplicar', async () => {
  const notes = ready(...Array.from({ length: 60 }, (_, i) => part(`n${i}`)));
  const lost = { url: /notes$/, answer: 'sin red' as const };
  const first = send(notes, undefined, () => {
    if (server.batches.length === 1) server.answers = Array.from({ length: 9 }, () => lost);
  });
  await expect(first).rejects.toMatchObject({ code: 'ERR_NETWORK' });
  server.answers = [];
  expect(await send(notes)).toMatchObject({ notes: 60, fresh: 10 });
  expect(server.saved.size).toBe(60);
});

it('una imagen que no se puede guardar no para lo demás y sale con su nombre', async () => {
  server.answers = [
    { url: /images\/2/, answer: { status: 400, code: 'ATTACHMENT_FORMAT' } },
    ...Array.from({ length: 9 }, () => ({
      url: /images\/3/,
      answer: { status: 503, code: 'ATTACHMENT_TEMPORARY' },
    })),
  ];
  const sent = await send(
    ready(
      part('a', [
        picture('falsa.png', new TextEncoder().encode('<script>')),
        picture('rota.png', new EntryError('está dañado')),
        picture('rara.png'),
        picture('atascada.png'),
        picture('buena.png'),
      ])
    )
  );
  expect(sent.images).toBe(1);
  expect(sent.leftOut).toEqual([
    { note: 'a', name: 'falsa.png', reason: 'no es una imagen que se pueda leer' },
    { note: 'a', name: 'rota.png', reason: 'está dañado' },
    { note: 'a', name: 'rara.png', reason: 'no es una imagen que se pueda leer' },
    {
      note: 'a',
      name: 'atascada.png',
      reason: 'no se ha podido guardar; trae el mismo archivo más tarde para ponerla',
    },
  ]);
});

it('sin sitio para imágenes, siguen entrando las notas y no se prueba con las demás', async () => {
  server.answers = [{ url: /images/, answer: { status: 409, code: 'ATTACHMENT_QUOTA' } }];
  const sent = await send(
    ready(part('a', [picture('1.png'), picture('2.png')]), part('b', [picture('3.png')]))
  );
  expect(sent.notes).toBe(2);
  expect(server.images).toEqual([]);
  expect(sent.leftOut.map(({ name }) => name)).toEqual(['1.png', '2.png', '3.png']);
});

it.each([
  ['se para', (stop: AbortController) => stop.abort()],
  ['se cierra la sesión', () => closeSession()],
])('no envía nada más si %s', async (_name, interrupt) => {
  const stop = new AbortController();
  const notes = ready(...Array.from({ length: 60 }, (_, i) => part(`n${i}`)));
  await expect(send(notes, stop.signal, () => interrupt(stop))).rejects.toThrow();
  expect(server.batches).toHaveLength(1);
});
