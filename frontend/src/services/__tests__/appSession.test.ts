import { AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { authService } from '../auth';
import { EntryError } from '../entryError';
import { endsSession, leavesUnconfirmed, phoneSession } from '../offline/phoneSession';
import { closeSession } from '../sessionLifecycle';
import { isSessionClosedError, tokenStore } from '../tokenStore';

const web = vi.fn(
  async (config: InternalAxiosRequestConfig): Promise<AxiosResponse> => ({
    data: { token: 'web', user: { id: 'u', username: 'Ana' } },
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  })
);
vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  actual.default.defaults.adapter = (config: InternalAxiosRequestConfig) => web(config);
  return actual;
});

type Answer = { status: number; data: unknown };
const native = vi.fn<(method: string, options?: unknown) => Promise<Answer>>();
const entered = (token: string, id = 'u'): Answer => ({
  status: 200,
  data: { token, user: { id, username: 'Ana' } },
});
const refused = (status: number, code: string, more = {}): Answer => ({
  status,
  data: { error: { code, message: 'No' }, ...more },
});
const answers = (byMethod: Record<string, () => Answer | Promise<Answer>>) =>
  native.mockImplementation(async method => byMethod[method]?.() ?? { status: 200, data: {} });
const methods = () => native.mock.calls.map(([method]) => method);
const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => undefined,
    (error: unknown) => error
  );

const credentials = { email: 'ana@example.test', password: 'Clave1234' };

beforeEach(() => {
  localStorage.clear();
  closeSession();
  native.mockReset();
  web.mockClear();
  answers({});
  vi.stubGlobal('Capacitor', {
    isNativePlatform: () => true,
    nativePromise: (plugin: string, method: string, options?: unknown) =>
      plugin === 'AppSession' ? native(method, options) : Promise.reject(new Error(plugin)),
  });
});
afterEach(() => {
  phoneSession.active = false;
  vi.unstubAllGlobals();
});

it('la app entra, renueva y sale por la parte nativa, nunca por la web', async () => {
  answers({
    login: () => entered('uno'),
    refresh: () => ({ status: 200, data: { token: 'dos' } }),
  });
  await authService.login(credentials);
  expect(tokenStore.get()).toBe('uno');
  expect(JSON.parse(localStorage.getItem('user')!).id).toBe('u');
  expect(await authService.refreshAccessToken('uno')).toBe('dos');
  await authService.revokeSession('dos');
  expect(native.mock.calls).toEqual([
    ['login', credentials],
    ['refresh', {}],
    ['logout', {}],
  ]);
  expect(web).not.toHaveBeenCalled();
});

it('el segundo paso recibe el ticket y termina la entrada por la parte nativa', async () => {
  answers({
    login: () => refused(403, 'SECOND_STEP_REQUIRED', { ticket: 'tique' }),
    secondStep: () => entered('dentro'),
  });
  const error = (await failure(authService.login(credentials))) as EntryError;
  expect(error).toBeInstanceOf(EntryError);
  expect(error).toMatchObject({ code: 'SECOND_STEP_REQUIRED', ticket: 'tique' });
  await authService.finishSecondStep('tique', '123456');
  expect(native).toHaveBeenLastCalledWith('secondStep', { ticket: 'tique', code: '123456' });
  expect(tokenStore.get()).toBe('dentro');
});

it('si el iPhone no deja guardar la sesión al entrar, lo dice sin hablar de una sesión guardada', async () => {
  answers({ login: () => Promise.reject(Object.assign(new Error('x'), { code: 'KEYCHAIN' })) });
  const error = (await failure(authService.login(credentials))) as EntryError;
  expect(error).toBeInstanceOf(EntryError);
  expect(error.message).toBe(
    'Este iPhone no deja guardar ahora tu sesión. Cierra la app, vuelve a abrirla y prueba otra vez.'
  );
  expect(tokenStore.get()).toBeNull();
});

it('una contraseña equivocada se dice con palabras de persona, no con «credenciales»', async () => {
  answers({ login: () => refused(401, 'INVALID_CREDENTIALS') });
  const error = (await failure(authService.login(credentials))) as EntryError;
  expect(error).toMatchObject({
    code: 'INVALID_CREDENTIALS',
    message: 'El correo o la contraseña no coinciden.',
  });
});

it.each([
  ['un 403', () => refused(403, 'ORIGIN_DENIED')],
  ['un 503', () => refused(503, 'UNAVAILABLE')],
  ['no tener red', () => Promise.reject(Object.assign(new Error('x'), { code: 'OFFLINE' }))],
  ['el llavero ocupado', () => Promise.reject(Object.assign(new Error('x'), { code: 'KEYCHAIN' }))],
])('%s no termina la sesión de la app, haya copia o no', async (_, refresh) => {
  answers({ refresh });
  const error = await failure(authService.refreshAccessToken());
  for (const active of [false, true]) {
    phoneSession.active = active;
    expect(endsSession(error)).toBe(false);
  }
  expect(leavesUnconfirmed(error)).toBe(false);
  expect(isSessionClosedError(error)).toBe(false);
});

it('un 401 sí la termina, haya copia o no', async () => {
  answers({ refresh: () => refused(401, 'INVALID_REFRESH_TOKEN') });
  const error = await failure(authService.refreshAccessToken());
  for (const active of [false, true]) {
    phoneSession.active = active;
    expect(endsSession(error)).toBe(true);
  }
});

it('una renovación que la parte nativa descarta no cierra ni avisa: la sesión ya es otra', async () => {
  answers({
    refresh: () => Promise.reject(Object.assign(new Error('x'), { code: 'SESSION_CHANGED' })),
  });
  expect(isSessionClosedError(await failure(authService.refreshAccessToken()))).toBe(true);
});

it.each([
  ['un éxito', () => ({ status: 200, data: { token: 'de-A' } })],
  ['un 401', () => refused(401, 'INVALID_REFRESH_TOKEN')],
])('%s tardío de A no toca la sesión de B', async (_, late) => {
  let answer!: (value: Answer) => void;
  answers({ refresh: () => new Promise(yes => (answer = yes)), login: () => entered('B', 'b') });
  const renewal = failure(authService.refreshAccessToken());
  await vi.waitFor(() => expect(methods()).toContain('refresh'));
  closeSession();
  await authService.login(credentials);
  answer(late());
  expect(isSessionClosedError(await renewal)).toBe(true);
  expect(tokenStore.get()).toBe('B');
  expect(JSON.parse(localStorage.getItem('user')!).id).toBe('b');
});

it('cerrar en el teléfono también tira la llave guardada', async () => {
  answers({ login: () => entered('uno') });
  await authService.login(credentials);
  expect(methods()).toEqual(['login']);
  closeSession();
  expect(methods()).toEqual(['login', 'close']);
});

it('una entrada cancelada que no responde se descarta también en la parte nativa', async () => {
  answers({ login: () => new Promise(() => undefined) });
  const leave = new AbortController();
  const entry = failure(authService.login(credentials, leave.signal));
  await vi.waitFor(() => expect(methods()).toEqual(['login']));
  vi.useFakeTimers();
  try {
    leave.abort();
    await vi.advanceTimersByTimeAsync(3000);
  } finally {
    vi.useRealTimers();
  }
  expect(isSessionClosedError(await entry)).toBe(true);
  expect(methods()).toEqual(['login', 'close']);
});

it('en el navegador nada de esto cambia', async () => {
  vi.unstubAllGlobals();
  await authService.login(credentials);
  closeSession();
  expect(web.mock.calls.map(([config]) => config.url)).toEqual(['/auth/login']);
  expect(native).not.toHaveBeenCalled();
});
