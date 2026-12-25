import { AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { startAuthentication, WebAuthnAbortService } from '@simplewebauthn/browser';
import type { Mock } from 'vitest';
import { authService } from '../auth';
import { closeSession } from '../sessionLifecycle';
import { tokenStore, trackLogout } from '../tokenStore';

let transport: (config: InternalAxiosRequestConfig) => Promise<AxiosResponse>;
vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  actual.default.defaults.adapter = (config: InternalAxiosRequestConfig) => transport(config);
  return actual;
});
vi.mock('@simplewebauthn/browser', () => ({
  startAuthentication: vi.fn(),
  WebAuthnAbortService: { cancelCeremony: vi.fn() },
}));

const ask = startAuthentication as Mock;
const stop = WebAuthnAbortService.cancelCeremony as Mock;
const signed = { id: 'c1', type: 'public-key' };
const reply = (config: InternalAxiosRequestConfig, data: unknown): AxiosResponse => ({
  data,
  status: 200,
  statusText: 'OK',
  headers: {},
  config,
});
const session = { token: 't', user: { id: 'u', username: 'Ana' } };
let urls: (string | undefined)[];

beforeEach(() => {
  localStorage.clear();
  closeSession();
  urls = [];
  ask.mockReset().mockResolvedValue(signed);
  stop.mockReset();
  transport = async config => {
    urls.push(config.url);
    return reply(config, config.url === '/auth/passkey/options' ? { challenge: 'reto' } : session);
  };
});

it('firma el reto del servidor y deja la misma sesión que la contraseña', async () => {
  await expect(authService.enterWithPasskey()).resolves.toEqual(session);
  expect(ask).toHaveBeenCalledWith({ optionsJSON: { challenge: 'reto' } });
  expect(urls).toEqual(['/auth/passkey/options', '/auth/passkey']);
  expect(tokenStore.get()).toBe('t');
  expect(JSON.parse(localStorage.getItem('user')!)).toEqual(session.user);
});

it('espera a que termine un cierre de sesión en curso', async () => {
  let closed!: () => void;
  trackLogout(new Promise<void>(yes => (closed = yes)));
  const entered = authService.enterWithPasskey();
  await vi.waitFor(() => expect(ask).toHaveBeenCalled());
  await new Promise(done => setTimeout(done));
  expect(urls).not.toContain('/auth/passkey');
  closed();
  await entered;
  expect(urls).toContain('/auth/passkey');
});

it('cancelar en el dispositivo no es un error ni envía nada', async () => {
  ask.mockRejectedValue(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
  await expect(authService.enterWithPasskey()).resolves.toBeNull();
  expect(urls).toEqual(['/auth/passkey/options']);
});

it('un fallo del navegador no enseña su texto interno', async () => {
  ask.mockRejectedValue(Object.assign(new Error('rpId raro'), { name: 'SecurityError' }));
  await expect(authService.enterWithPasskey()).rejects.toThrow(
    'No se ha podido usar la passkey en este navegador.'
  );
});

it('irse de la pantalla cierra la ventana de la passkey y no entra', async () => {
  let answer!: (value: unknown) => void;
  ask.mockReturnValue(new Promise(yes => (answer = yes)));
  const leave = new AbortController();
  const failed = expect(authService.enterWithPasskey(leave.signal)).rejects.toThrow();
  await vi.waitFor(() => expect(ask).toHaveBeenCalled());
  leave.abort();
  expect(stop).toHaveBeenCalledOnce();
  answer(signed);
  await failed;
  expect(urls).toEqual(['/auth/passkey/options']);
});

it('si el servidor la aceptó cuando ya se había ido, cierra esa sesión', async () => {
  let accept: (() => void) | undefined;
  transport = config => {
    urls.push(config.url);
    if (config.url !== '/auth/passkey') return Promise.resolve(reply(config, {}));
    return new Promise(yes => (accept = () => yes(reply(config, session))));
  };
  const leave = new AbortController();
  const failed = expect(authService.enterWithPasskey(leave.signal)).rejects.toThrow();
  await vi.waitFor(() => expect(accept).toBeDefined());
  leave.abort();
  accept!();
  await failed;
  await vi.waitFor(() => expect(urls).toContain('/auth/logout'));
  expect(tokenStore.get()).toBeNull();
});
