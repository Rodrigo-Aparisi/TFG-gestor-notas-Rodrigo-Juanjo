import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { shared } from '../../../services/shared';
import { SharedNotices } from '../SharedNotices';

vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'ana' }, loading: false }),
}));

const drain = vi.spyOn(shared, 'drain');
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  drain.mockReset().mockResolvedValue(0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it.each([
  ['en el iPhone vuelve a mirar cuando ya se recupera lo que quedó a medias', true, 2],
  ['en la web no hace falta', false, 1],
])('%s', async (_name, native, times) => {
  vi.stubGlobal('Capacitor', { isNativePlatform: () => native });
  const { unmount } = render(
    <MemoryRouter>
      <SharedNotices />
    </MemoryRouter>
  );
  await pass(59_000);
  expect(drain).toHaveBeenCalledTimes(1);
  await pass(10_000);
  expect(drain).toHaveBeenCalledTimes(times);
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  unmount();
  await pass(120_000);
  expect(drain).toHaveBeenCalledTimes(times + 1);
});
