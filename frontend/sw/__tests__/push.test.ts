import { readFileSync } from 'node:fs';
import { fakeCaches } from '../../src/services/__tests__/fakeCaches';

type Shown = {
  title: string;
  options: Record<string, unknown> & { tag?: string; data?: Record<string, unknown> };
  close: () => void;
};
type Handler = (event: Record<string, unknown>) => void;

const source = readFileSync('sw/push.js', 'utf8');
const reminder = {
  kind: 'reminder',
  tag: 'recordatorio-7',
  title: 'Recoger el turrón',
  body: '12:00 · Casa',
  url: '/reminder/7',
  reminderId: '7',
  token: 'llave',
};

/** El programa en un navegador de mentira. Cada aviso nuevo sustituye al de su misma etiqueta. */
function start({ windows = [] as { focus: () => void; postMessage: () => void }[] } = {}) {
  const handlers = new Map<string, Handler>();
  let shown: Shown[] = [];
  const registration = {
    showNotification: async (title: string, options: Shown['options']) => {
      shown = shown.filter(({ options: { tag } }) => !tag || tag !== options.tag);
      const item: Shown = {
        title,
        options,
        close: () => (shown = shown.filter(other => other !== item)),
      };
      shown.push(item);
    },
    getNotifications: async ({ tag }: { tag: string }) =>
      shown
        .filter(({ options }) => options.tag === tag)
        .map(({ options, close }) => ({ ...options, close })),
    sync: { register: vi.fn(async () => undefined) },
  };
  const clients = { matchAll: async () => windows, openWindow: vi.fn() };
  const fetch = vi.fn();
  new Function('self', 'caches', 'fetch', source)(
    {
      registration,
      clients,
      addEventListener: (type: string, handler: Handler) => handlers.set(type, handler),
    },
    fakeCaches(),
    fetch
  );
  const fire = async (type: string, event: Record<string, unknown> = {}) => {
    let work: Promise<unknown> | undefined;
    handlers.get(type)!({ ...event, waitUntil: (job: Promise<unknown>) => (work = job) });
    await work;
  };
  return {
    fetch,
    registration,
    clients,
    shown: () => shown,
    push: (message: unknown) => fire('push', { data: { json: () => message } }),
    garbage: () => fire('push', { data: null }),
    click: (action = '') => {
      const { options, close } = shown.at(-1)!;
      return fire('notificationclick', { action, notification: { data: options.data, close } });
    },
    sync: () => fire('sync', { tag: 'olympus-actions' }),
    upload: async () => {
      const postMessage = vi.fn();
      await fire('message', { data: 'subir-acciones', ports: [{ postMessage }] });
      return postMessage.mock.calls[0][0];
    },
  };
}
const reply = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status });
const sent = (fetch: ReturnType<typeof vi.fn>) =>
  fetch.mock.calls.map(([, init]) => JSON.parse(init.body));

beforeEach(() => vi.useFakeTimers({ now: new Date('2026-12-24T11:00:00Z'), toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

describe('enseñar', () => {
  it('un recordatorio lleva sus dos botones; lo demás, ninguno', async () => {
    const app = start();
    await app.push(reminder);
    expect(app.shown()).toMatchObject([
      {
        title: 'Recoger el turrón',
        options: {
          body: '12:00 · Casa',
          tag: 'recordatorio-7',
          actions: [{ title: 'Hecho' }, { title: 'En 1 hora' }],
        },
      },
    ]);
    await app.push({ kind: 'digest', tag: 'resumen', title: 'Hoy', body: 'x', url: '/reminders' });
    expect(app.shown()[1].options.actions).toBeUndefined();
  });

  it('una nota que se repite lleva "Empezar", que la abre sin preguntar nada al servidor', async () => {
    const app = start();
    await app.push({
      kind: 'template',
      tag: 'plantilla-t1',
      title: 'Compra',
      body: 'Tócalo y se abre ya empezada.',
      url: '/notes?template=t1',
    });
    expect(app.shown()[0].options.actions).toEqual([{ action: 'start', title: 'Empezar' }]);
    await app.click('start');
    expect(app.clients.openWindow).toHaveBeenCalledWith('/notes?template=t1');
    expect(app.fetch).not.toHaveBeenCalled();
  });

  it('una propuesta lleva "Verla", que abre la página donde se decide', async () => {
    const app = start();
    await app.push({
      kind: 'proposal',
      tag: 'propuesta-p1',
      title: 'Claude propone una nota',
      body: 'Receta de lentejas',
      url: '/proposals',
    });
    expect(app.shown()[0].options.actions).toEqual([{ action: 'see', title: 'Verla' }]);
    await app.click('see');
    expect(app.clients.openWindow).toHaveBeenCalledWith('/proposals');
    expect(app.fetch).not.toHaveBeenCalled();
  });

  it('uno que no se entiende también se enseña: el sistema lo exige', async () => {
    const app = start();
    await app.garbage();
    expect(app.shown()[0].title).toBe('Olympus Scribe');
  });
});

describe('tocar', () => {
  it('abre su pantalla, o cambia de pantalla en la ventana que ya está abierta', async () => {
    const closed = start();
    await closed.push(reminder);
    await closed.click();
    expect(closed.clients.openWindow).toHaveBeenCalledWith('/reminder/7');
    expect(closed.shown()).toEqual([]);

    const window = { focus: vi.fn(), postMessage: vi.fn() };
    const opened = start({ windows: [window] });
    await opened.push(reminder);
    await opened.click();
    expect(window.focus).toHaveBeenCalled();
    expect(window.postMessage).toHaveBeenCalledWith({ type: 'open', url: '/reminder/7' });
    expect(opened.clients.openWindow).not.toHaveBeenCalled();
  });
});

describe('los botones', () => {
  it('con conexión se aplican, quitan el aviso y avisan a la ventana abierta', async () => {
    const window = { focus: vi.fn(), postMessage: vi.fn() };
    const app = start({ windows: [window] });
    app.fetch.mockResolvedValue(reply(200));
    await app.push(reminder);
    await app.click('done');
    expect(sent(app.fetch)).toEqual([{ token: 'llave', action: 'done' }]);
    // Sin esta cabecera el servidor rechaza cualquier cambio (`requireXRequestedWith`).
    expect(app.fetch.mock.calls[0][1].headers).toMatchObject({
      'X-Requested-With': 'XMLHttpRequest',
    });
    expect(app.shown()).toEqual([]);
    expect(window.postMessage).toHaveBeenCalledWith({ type: 'reminders-changed' });
    expect(await app.upload()).toEqual({ sent: 0, waiting: 0 });
  });

  it('sin conexión lo dice y lo sube después, con la hora de cuando se pulsó', async () => {
    const app = start();
    app.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
    await app.push(reminder);
    await app.click('snooze');
    expect(app.shown()[0]).toMatchObject({
      title: 'Recoger el turrón',
      options: { body: 'Para las 13:00. Se aplica al volver la conexión', silent: true },
    });
    expect(app.registration.sync.register).toHaveBeenCalled();
    await expect(app.sync()).rejects.toThrow('Sigue sin conexión');

    vi.setSystemTime(new Date('2026-12-24T11:40:00Z'));
    app.fetch.mockResolvedValue(reply(200));
    expect(await app.upload()).toEqual({ sent: 1, waiting: 0 });
    expect(sent(app.fetch).at(-1)).toEqual({
      token: 'llave',
      action: 'snooze',
      until: '2026-12-24T12:00:00.000Z',
    });
    expect(app.shown()).toEqual([]);
    expect(await app.upload()).toEqual({ sent: 0, waiting: 0 });
  });

  it('el servidor caído es estar sin conexión', async () => {
    const app = start();
    app.fetch.mockResolvedValue(reply(503));
    await app.push(reminder);
    await app.click('done');
    expect(app.shown()[0].options.body).toBe('Hecho. Se aplica al volver la conexión');
    expect(await app.upload()).toEqual({ sent: 0, waiting: 1 });
  });

  it('si ya no sirve lo dice y no insiste; si ya estaba resuelto, calla', async () => {
    const app = start();
    app.fetch.mockImplementation(async () => reply(409, { error: { code: 'REMINDER_CHANGED' } }));
    await app.push(reminder);
    await app.click('done');
    expect(app.shown()[0].options.body).toMatch(/ya no sirve/);
    expect(app.shown()[0].options.actions).toBeUndefined();
    expect(await app.upload()).toEqual({ sent: 0, waiting: 0 });

    app.fetch.mockImplementation(async () => reply(409, { error: { code: 'REMINDER_RESOLVED' } }));
    await app.push(reminder);
    await app.click('done');
    expect(app.shown()).toEqual([]);
  });

  it('subir no cierra un aviso nuevo del mismo recordatorio', async () => {
    const app = start();
    app.fetch.mockRejectedValue(new TypeError('Failed to fetch'));
    await app.push(reminder);
    await app.click('snooze');
    await app.push({ ...reminder, token: 'otra' });
    app.fetch.mockResolvedValue(reply(200));
    await app.sync();
    expect(app.shown()).toHaveLength(1);
  });
});
