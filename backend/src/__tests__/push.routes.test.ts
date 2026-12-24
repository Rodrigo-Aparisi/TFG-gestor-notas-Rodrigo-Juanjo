/**
 * Router real de /api/push con la sesión y los servicios simulados: el contrato que usan la web y el
 * service worker. Lo que hacen los servicios está en pg/pushDevices y pg/reminderSnooze.
 */
import express from 'express';
import request from 'supertest';
import { errorHandler } from '../middleware/errorHandler';
import { pushDevices } from '../push/devices';
import { reminderService } from '../reminders/service';
import pushRoutes from '../routes/pushRoutes';
import { digest } from '../services/sessionCredentials';

jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!req.headers.authorization) {
      return void res.status(401).json({});
    }
    req.user = { id: 'u-1', email: 'u@test.com', sessionId: 's-1' };
    next();
  },
}));
jest.mock('../reminders/service', () => ({ reminderService: { actOnDelivery: jest.fn() } }));
jest.mock('../push/devices', () => ({
  pushDevices: {
    state: jest.fn(),
    register: jest.fn(),
    remove: jest.fn(),
    configure: jest.fn(),
    test: jest.fn(),
  },
}));

const devices = pushDevices as jest.Mocked<typeof pushDevices>;
const act = reminderService.actOnDelivery as jest.Mock;
const id = '550e8400-e29b-41d4-a716-446655440000';
const token = 'A'.repeat(43);
const state = { publicKey: 'k', settings: null, devices: [] };
const app = express();
app.use(express.json());
app.use('/api/push', pushRoutes);
app.use(errorHandler);
const call = (method: 'get' | 'post' | 'put' | 'delete', path: string, body?: object) =>
  request(app)[method](`/api/push${path}`).set('Authorization', 'x').send(body);
const device = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/a',
  p256dh: Buffer.alloc(65, 4).toString('base64url'),
  auth: Buffer.alloc(16, 1).toString('base64url'),
  name: 'Android',
};

beforeEach(() => {
  jest.resetAllMocks();
  devices.state.mockResolvedValue(state);
});

it('activar guarda el aparato con su sesión y devuelve el estado', async () => {
  devices.register.mockResolvedValue(id);
  const response = await call('post', '/devices', device);
  expect(response.body).toEqual({ deviceId: id, ...state });
  expect(devices.register).toHaveBeenCalledWith('u-1', 's-1', device);
});

it.each([
  ['una dirección que no es de un servicio de avisos', { endpoint: 'https://127.0.0.1/a' }],
  ['una llave de otra medida', { p256dh: 'AAAA' }],
  ['un secreto de otra medida', { auth: 'AAAA' }],
  ['un aparato sin nombre', { name: ' ' }],
  ['un campo de más', { kind: 'apple' }],
])('rechaza %s', async (_what, wrong) => {
  expect((await call('post', '/devices', { ...device, ...wrong })).status).toBe(400);
  expect(devices.register).not.toHaveBeenCalled();
});

it('ajustes, quitar y probar llegan a su servicio', async () => {
  expect((await call('put', '/settings', { digest: false })).body).toEqual(state);
  expect(devices.configure).toHaveBeenCalledWith('u-1', { digest: false });
  expect((await call('put', '/settings', {})).status).toBe(400);
  expect((await call('delete', `/devices/${id}`)).status).toBe(200);
  expect(devices.remove).toHaveBeenCalledWith('u-1', id);
  expect((await call('post', '/test', { deviceId: id })).status).toBe(200);
  expect(devices.test).toHaveBeenCalledWith('u-1', id);
});

it('los botones del aviso funcionan sin sesión, con la huella de su llave', async () => {
  act.mockResolvedValue({ reminderId: id, statusId: 2, snoozedUntil: null });
  const press = (body: object) => request(app).post('/api/push/act').send(body);
  expect((await press({ token, action: 'done' })).body).toMatchObject({ statusId: 2 });
  expect(act).toHaveBeenLastCalledWith(digest(token), {});
  await press({ token, action: 'snooze', until: '2030-01-01T10:00:00.000Z' });
  expect(act).toHaveBeenLastCalledWith(digest(token), {
    until: new Date('2030-01-01T10:00:00.000Z'),
  });
  act.mockClear();
  for (const wrong of [
    { token: 'corta', action: 'done' },
    { token, action: 'snooze' },
    { token, action: 'borrar' },
  ]) {
    expect((await press(wrong)).status).toBe(400);
  }
  expect(act).not.toHaveBeenCalled();
});

it('todo lo demás pide sesión', async () => {
  for (const [method, path] of [
    ['get', '/'],
    ['post', '/devices'],
    ['put', '/settings'],
    ['post', '/test'],
  ] as const) {
    expect((await request(app)[method](`/api/push${path}`).send({})).status).toBe(401);
  }
});
