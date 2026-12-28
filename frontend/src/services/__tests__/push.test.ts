import type { PushAccount } from '../../types';
import { pushApi } from '../api';
import { appShell } from '../offline/appShell';
import { pushMark } from '../offline/pushMark';
import { deviceName, push } from '../push';
import { fakeCaches } from './fakeCaches';

vi.mock('../api', () => ({
  pushApi: { get: vi.fn(), add: vi.fn(), remove: vi.fn(), configure: vi.fn(), test: vi.fn() },
}));
vi.mock('../offline/appShell', () => ({ appShell: { ready: vi.fn(), remove: vi.fn() } }));
const api = vi.mocked(pushApi);

const KEY = 'AQID'; // 1, 2, 3
const settings = {
  reminders: true,
  digest: true,
  sharedNew: true,
  sharedChanged: false,
  tasks: true,
  showTitle: true,
};
const device = (id: string) => ({
  id,
  name: 'Android, Chrome',
  kind: 'phone',
  current: false,
  createdAt: '2026-12-24T09:00:00.000Z',
  lastUsedAt: '2026-12-24T09:00:00.000Z',
});
const account = (...ids: string[]) =>
  ({ publicKey: KEY, settings, devices: ids.map(device) }) as unknown as PushAccount;

/** La suscripción que guarda el navegador, hecha con una llave. */
const subscription = (...key: number[]) => ({
  options: { applicationServerKey: new Uint8Array(key).buffer },
  unsubscribe: vi.fn(async () => {
    kept = null;
    return true;
  }),
  toJSON: () => ({ endpoint: 'https://push.test/1', keys: { p256dh: 'p', auth: 'a' } }),
});
let kept: ReturnType<typeof subscription> | null;
let shown: { close: () => void }[];
const pushManager = {
  getSubscription: async () => kept,
  subscribe: vi.fn(),
};
const permission = (value: NotificationPermission, asked = value) =>
  vi.stubGlobal('Notification', {
    permission: value,
    requestPermission: async () => {
      permission(asked);
      return asked;
    },
  });

beforeEach(async () => {
  kept = null;
  shown = [];
  localStorage.clear();
  vi.stubGlobal('caches', fakeCaches());
  vi.stubGlobal('PushManager', class {});
  const registration = { pushManager, getNotifications: async () => shown };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => registration },
  });
  vi.mocked(appShell.ready).mockResolvedValue(registration as never);
  pushManager.subscribe.mockImplementation(async () => (kept = subscription(1, 2, 3)));
  api.add.mockResolvedValue({ deviceId: 'd1', ...account('d1') });
  permission('granted');
  await push.logout();
});
afterEach(() => {
  Reflect.deleteProperty(navigator, 'serviceWorker');
  vi.unstubAllGlobals();
});

it('sin llave en el servidor la función no existe, y con ella empieza apagada', async () => {
  api.get.mockResolvedValue({ publicKey: null, settings: null, devices: [] });
  await push.activate('ana');
  expect(push.state().status).toBe('unavailable');

  api.get.mockResolvedValue(account());
  await push.activate('ana');
  expect(push.state()).toMatchObject({ status: 'off', device: null });
  expect(api.add).not.toHaveBeenCalled();
});

it('al activarlos da de alta este navegador y avisa a las listas', async () => {
  permission('default', 'granted');
  api.get.mockResolvedValue(account());
  await push.activate('ana');
  const reload = vi.fn();
  const stop = push.onReminders(reload);

  expect(await push.enable()).toBe('on');
  stop();
  expect(api.add).toHaveBeenCalledWith(
    expect.objectContaining({ endpoint: 'https://push.test/1', p256dh: 'p', auth: 'a' })
  );
  expect(push.state()).toMatchObject({ status: 'on', device: 'd1' });
  expect(pushMark.get()).toEqual({ user: 'ana', device: 'd1' });
  expect(reload).toHaveBeenCalledTimes(1);
});

it('si el sistema los niega, lo dice y no da de alta nada', async () => {
  permission('default', 'denied');
  api.get.mockResolvedValue(account());
  await push.activate('ana');

  expect(await push.enable()).toBe('blocked');
  expect(push.state().status).toBe('blocked');
  expect(api.add).not.toHaveBeenCalled();
});

it('al volver confirma este aparato y rehace una suscripción de otra llave', async () => {
  pushMark.set({ user: 'ana', device: 'd1' });
  const old = (kept = subscription(9, 9, 9));
  api.get.mockResolvedValue(account('d1'));

  await push.activate('ana');
  expect(old.unsubscribe).toHaveBeenCalled();
  expect(api.add).toHaveBeenCalledTimes(1);
  expect(push.state().status).toBe('on');

  await push.activate('ana');
  expect(pushManager.subscribe).toHaveBeenCalledTimes(1);
});

it('quitado desde otro aparato no se vuelve a dar de alta solo', async () => {
  pushMark.set({ user: 'ana', device: 'd1' });
  const mine = (kept = subscription(1, 2, 3));
  api.get.mockResolvedValue(account('d2'));

  await push.activate('ana');
  expect(api.add).not.toHaveBeenCalled();
  expect(mine.unsubscribe).toHaveBeenCalled();
  expect(pushMark.get()).toBeNull();
  expect(push.state().status).toBe('off');
});

it('si la sesión terminó sola, al volver a entrar se registra otra vez', async () => {
  pushMark.set({ user: 'ana', device: 'd1' });
  const mine = (kept = subscription(1, 2, 3));
  await push.logout(true);
  expect(mine.unsubscribe).not.toHaveBeenCalled();

  api.get.mockResolvedValue(account());
  await push.activate('ana');
  expect(api.add).toHaveBeenCalledTimes(1);
  expect(pushMark.get()).toEqual({ user: 'ana', device: 'd1' });
});

it('al cerrar sesión, o al entrar otra persona, aquí no queda nada de la anterior', async () => {
  const close = vi.fn();
  shown = [{ close }];
  pushMark.set({ user: 'ana', device: 'd1' });
  let mine = (kept = subscription(1, 2, 3));
  await (await caches.open('olympus-actions')).put('/actions/7', Response.json({}));
  await push.logout();
  expect(mine.unsubscribe).toHaveBeenCalled();
  expect(close).toHaveBeenCalled();
  expect(await (await caches.open('olympus-actions')).keys()).toEqual([]);

  pushMark.set({ user: 'ana', device: 'd1' });
  mine = kept = subscription(1, 2, 3);
  api.get.mockResolvedValue(account());
  await push.activate('luis');
  expect(mine.unsubscribe).toHaveBeenCalled();
  expect(api.add).not.toHaveBeenCalled();
  expect(push.state().status).toBe('off');
});

it('sin permiso quita el aparato, para que el correo cubra lo suyo', async () => {
  permission('default');
  pushMark.set({ user: 'ana', device: 'd1' });
  api.get.mockResolvedValue(account('d1', 'd2'));

  await push.activate('ana');
  expect(api.remove).toHaveBeenCalledWith('d1');
  expect(push.state().account?.devices.map(({ id }) => id)).toEqual(['d2']);
  expect(pushMark.get()).toBeNull();
});

it('una respuesta que llega tras cerrar sesión no cuenta', async () => {
  let answer!: (value: PushAccount) => void;
  api.get.mockReturnValue(new Promise(resolve => (answer = resolve)));
  const activating = push.activate('ana');
  await push.logout();
  answer(account('d1'));
  await activating;
  expect(push.state()).toEqual({ status: 'unknown', account: null, device: null });
});

it('un ajuste se ve enseguida y vuelve atrás si falla', async () => {
  api.get.mockResolvedValue(account('d1'));
  await push.activate('ana');
  api.configure.mockRejectedValue(new Error('No'));

  const saving = push.configure({ digest: false });
  expect(push.state().account?.settings?.digest).toBe(false);
  await expect(saving).rejects.toThrow('No');
  expect(push.state().account?.settings).toEqual(settings);
});

it('pone un nombre reconocible a cada aparato', () => {
  const android =
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36';
  const mac =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';
  expect(deviceName(android, 5)).toBe('Android, Chrome');
  expect(deviceName(mac, 0)).toBe('Mac, Safari');
  expect(deviceName(mac, 5)).toBe('iPad, Safari');
  expect(deviceName('Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Edg/140.0', 0)).toBe(
    'Windows, Edge'
  );
});

it('sin respuesta del servidor, hay dónde avisar si este aparato lo tenía activado', async () => {
  api.get.mockRejectedValue(new Error('sin red'));
  await push.activate('ana');
  expect(push.hasDevices()).toBe(false);
  pushMark.set({ user: 'ana', device: 'd1' });
  expect(push.hasDevices()).toBe(true);
  pushMark.set({ user: 'luis', device: 'd1' });
  expect(push.hasDevices()).toBe(false);
});
