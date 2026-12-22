import { AxiosResponse, InternalAxiosRequestConfig } from 'axios';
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
  transport = config => new Promise(yes => (answer = () => yes(accepted(config))));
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
