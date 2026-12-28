import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { authService } from '../auth';
import { closeSession } from '../sessionLifecycle';
import { tokenStore } from '../tokenStore';

// auth.ts crea su propia instancia de axios: se responde a mano desde el adaptador.
let transport: (config: InternalAxiosRequestConfig) => Promise<AxiosResponse>;
vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  actual.default.defaults.adapter = (config: InternalAxiosRequestConfig) => transport(config);
  return actual;
});

const credentials = { email: 'ana@example.test', password: 'Clave1234' };
const accepted = (config: InternalAxiosRequestConfig): AxiosResponse => ({
  data: { token: 't', user: { id: 'u', username: 'Ana' } },
  status: 200,
  statusText: 'OK',
  headers: {},
  config,
});

beforeEach(() => {
  localStorage.clear();
  closeSession();
});

it('una entrada cancelada no deja sesión aunque el servidor responda que sí', async () => {
  let answer: (() => void) | undefined;
  transport = config =>
    config.url === '/auth/logout'
      ? Promise.resolve(accepted(config))
      : new Promise(yes => (answer = () => yes(accepted(config))));
  const leave = new AbortController();
  const failed = expect(authService.login(credentials, leave.signal)).rejects.toThrow();
  await vi.waitFor(() => expect(answer).toBeDefined());
  leave.abort();
  answer!();
  await failed;
  expect(tokenStore.get()).toBeNull();
  expect(localStorage.getItem('user')).toBeNull();
});

it('una entrada cancelada antes de empezar no llega a enviarse', async () => {
  const send = vi.fn(async (config: InternalAxiosRequestConfig) => accepted(config));
  transport = send;
  await expect(authService.login(credentials, AbortSignal.abort())).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});

it('si el servidor la aceptó igual, cierra esa sesión antes de la siguiente entrada', async () => {
  const sent: InternalAxiosRequestConfig[] = [];
  const answers: (() => void)[] = [];
  transport = config =>
    new Promise(yes => {
      sent.push(config);
      answers.push(() => yes(accepted(config)));
    });
  const urls = () => sent.map(config => config.url);
  const leave = new AbortController();
  const failed = expect(authService.login(credentials, leave.signal)).rejects.toThrow();
  await vi.waitFor(() => expect(urls()).toEqual(['/auth/login']));
  leave.abort();
  const next = authService.login(credentials);
  answers[0]();
  await failed;

  await vi.waitFor(() => expect(urls()).toEqual(['/auth/login', '/auth/logout']));
  expect(sent[1].headers.Authorization).toBe('Bearer t');
  answers[1]();
  await vi.waitFor(() => expect(urls()).toHaveLength(3));
  answers[2]();
  await next;
  expect(tokenStore.get()).toBe('t');
});

it('irse de la pantalla después de entrar no cierra la sesión', async () => {
  const urls: (string | undefined)[] = [];
  transport = async config => {
    urls.push(config.url);
    return accepted(config);
  };
  const leave = new AbortController();
  await authService.login(credentials, leave.signal);
  leave.abort();
  await new Promise(done => setTimeout(done));
  expect(urls).toEqual(['/auth/login']);
  expect(tokenStore.get()).toBe('t');
});

it('una entrada cancelada que no responde no bloquea la siguiente', async () => {
  vi.useFakeTimers();
  try {
    let calls = 0;
    transport = config =>
      ++calls > 1
        ? Promise.resolve(accepted(config))
        : new Promise((_, no) =>
            config.signal?.addEventListener?.('abort', () => no(new Error('cancelada')))
          );
    const leave = new AbortController();
    const failed = expect(authService.login(credentials, leave.signal)).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(0);
    leave.abort();
    const next = authService.login(credentials);
    await vi.advanceTimersByTimeAsync(3000);
    await failed;
    await next;
    expect(calls).toBe(2);
  } finally {
    vi.useRealTimers();
  }
});

it('con el segundo paso, la contraseña deja un vale y no una sesión; el código la abre', async () => {
  transport = async config => {
    if (config.url === '/auth/second-step') {
      expect(JSON.parse(config.data)).toEqual({ ticket: 'vale', code: '123456' });
      return accepted(config);
    }
    throw new AxiosError('403', undefined, config, undefined, {
      ...accepted(config),
      status: 403,
      data: {
        success: false,
        error: { code: 'SECOND_STEP_REQUIRED', message: 'Hace falta el código' },
        ticket: 'vale',
      },
    });
  };
  await expect(authService.login(credentials)).rejects.toMatchObject({
    code: 'SECOND_STEP_REQUIRED',
    ticket: 'vale',
  });
  expect(tokenStore.get()).toBeNull();
  await authService.finishSecondStep('vale', '123456', new AbortController().signal);
  expect(tokenStore.get()).toBe('t');
});
