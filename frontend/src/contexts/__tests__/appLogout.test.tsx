import { act, render, screen } from '@testing-library/react';
import toast from 'react-hot-toast';
import { AuthProvider, useAuth } from '../AuthContext';
import { tokenStore } from '../../services/tokenStore';

/** Salir en la app de iPhone cuando el llavero no deja borrar la llave: hay que decirlo. */
const native = vi.fn();
let logout: () => Promise<boolean>;
const Probe = () => {
  ({ logout } = useAuth());
  return <span>dentro</span>;
};

beforeEach(() => {
  vi.stubGlobal('Capacitor', { isNativePlatform: () => true, nativePromise: native });
  native.mockReset();
  vi.spyOn(toast, 'error').mockReturnValue('');
  localStorage.clear();
  tokenStore.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ['KEYCHAIN', 1],
  ['OFFLINE', 0],
])('al salir con %s avisa %i veces', async (code, times) => {
  native.mockImplementation((_plugin: string, method: string) =>
    method === 'logout'
      ? Promise.reject(Object.assign(new Error('x'), { code }))
      : Promise.resolve({ status: 200, data: {} })
  );
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );
  await screen.findByText('dentro');
  await act(async () => {
    expect(await logout()).toBe(true);
  });
  expect(native.mock.calls.map(call => call[1])).toContain('logout');
  expect(toast.error).toHaveBeenCalledTimes(times);
});
