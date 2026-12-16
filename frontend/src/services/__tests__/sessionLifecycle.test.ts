import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  beginLogout,
  beginSession,
  sessionVersion,
  synchronizeSession,
  waitForSessionLogouts,
} from '../sessionLifecycle';
import { tokenStore, trackLogout } from '../tokenStore';
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  tokenStore.clear();
});
afterEach(() => {
  vi.useRealTimers();
});
it('beginLogout cierra ya y el plazo remoto no excede tres segundos', async () => {
  tokenStore.set('viejo');
  localStorage.setItem('user', '{}');
  localStorage.setItem('olympus.session.logout.corrupt', String(Date.now() + 10000));
  const finish = beginLogout();
  expect(tokenStore.get()).toBeNull();
  expect(localStorage.getItem('user')).toBeNull();
  let ready = false;
  const waiting = waitForSessionLogouts().then(() => {
    ready = true;
  });
  await vi.advanceTimersByTimeAsync(2999);
  expect(ready).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await waiting;
  expect(ready).toBe(true);
  finish();
});
it('login espera también un segundo logout registrado durante su espera', async () => {
  let endA!: () => void;
  let endB!: () => void;
  trackLogout(
    new Promise<void>(resolve => {
      endA = resolve;
    })
  );
  let ready = false;
  const waiting = waitForSessionLogouts().then(() => {
    ready = true;
  });
  trackLogout(
    new Promise<void>(resolve => {
      endB = resolve;
    })
  );
  endA();
  await vi.advanceTimersByTimeAsync(0);
  expect(ready).toBe(false);
  endB();
  await waiting;
  expect(ready).toBe(true);
});
it('una versión remota borra la memoria sin borrar el usuario de la nueva cuenta', () => {
  beginSession();
  tokenStore.set('viejo');
  localStorage.setItem('user', '{"id":"otra"}');
  localStorage.setItem('olympus.session.version', 'otra-version');
  window.dispatchEvent(new StorageEvent('storage', { key: 'olympus.session.version' }));
  expect(tokenStore.get()).toBeNull();
  expect(localStorage.getItem('user')).toBe('{"id":"otra"}');
  expect(synchronizeSession()).toBe(false);
});
it('cambiar de cuenta cambia versión y época antes de instalar credenciales', () => {
  const epoch = tokenStore.epoch();
  const version = sessionVersion();
  tokenStore.set('viejo');
  beginSession();
  expect(tokenStore.epoch()).toBeGreaterThan(epoch);
  expect(sessionVersion()).not.toBe(version);
  expect(tokenStore.get()).toBeNull();
  expect(Object.values(localStorage).some(value => value === 'viejo')).toBe(false);
});
