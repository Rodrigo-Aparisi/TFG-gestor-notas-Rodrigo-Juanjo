import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isRefreshConflict, waitRefreshConflict } from '../refreshConflict';
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});
it('solo acepta el conflicto cerrado de renovación', () => {
  expect(
    isRefreshConflict({
      isAxiosError: true,
      response: { status: 409, data: { error: { code: 'REFRESH_CONFLICT' } } },
    })
  ).toBe(true);
  expect(
    isRefreshConflict({
      isAxiosError: true,
      response: { status: 409, data: { error: { code: 'USER_EXISTS' } } },
    })
  ).toBe(false);
  expect(isRefreshConflict({ isAxiosError: true, response: { status: 503, data: {} } })).toBe(
    false
  );
});
it('espera un segundo antes de permitir otro intento', async () => {
  const done = vi.fn();
  const c = new AbortController();
  const p = waitRefreshConflict(c.signal).then(done);
  await vi.advanceTimersByTimeAsync(999);
  expect(done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await p;
  expect(done).toHaveBeenCalledTimes(1);
});
it('el cierre cancela el plazo y retira el timer', async () => {
  const c = new AbortController();
  const error = new Error('cerrada');
  const p = waitRefreshConflict(c.signal).catch(e => e);
  c.abort(error);
  expect(await p).toBe(error);
  expect(vi.getTimerCount()).toBe(0);
});
