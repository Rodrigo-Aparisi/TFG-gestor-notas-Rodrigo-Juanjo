import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { AuthProvider, useAuth } from '../AuthContext';
import api from '../../services/api';
import { authService } from '../../services/auth';
import { tokenStore, isSessionClosedError } from '../../services/tokenStore';
import { closeSession } from '../../services/sessionLifecycle';
import { authEvents, SESSION_EXPIRED_EVENT } from '../../utils/authEvents';

type Transport = (config: InternalAxiosRequestConfig) => Promise<AxiosResponse>;
let transport: Transport;
vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  actual.default.defaults.adapter = (config: InternalAxiosRequestConfig) => transport(config);
  return actual;
});
let sent: InternalAxiosRequestConfig[];
const ok = (config: InternalAxiosRequestConfig, data: unknown = {}): AxiosResponse => ({
  config,
  data,
  status: 200,
  statusText: 'OK',
  headers: {},
});
const denied = (config: InternalAxiosRequestConfig) =>
  new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, null, {
    ...ok(config),
    status: 401,
    statusText: 'Unauthorized',
  });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => {
    resolve = yes;
  });
  return { promise, resolve };
}
const count = (url: string) => sent.filter(config => config.url === url).length;
function Probe() {
  const { token, isAuthenticated, loading, logout } = useAuth();
  return (
    <>
      <output data-testid="state">
        {loading ? 'loading' : isAuthenticated ? token : 'closed'}
      </output>
      <button onClick={() => void logout()}>Salir</button>
    </>
  );
}
function mount() {
  localStorage.setItem(
    'user',
    JSON.stringify({ id: 'u1', username: 'uno', email: 'uno@example.test' })
  );
  return render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );
}
beforeEach(() => {
  localStorage.clear();
  closeSession();
  sent = [];
  transport = async config => {
    sent.push(config);
    return ok(config, config.url === '/auth/refresh' ? { token: 'boot' } : {});
  };
});
afterEach(() => {
  vi.useRealTimers();
});

it('bootstrap y varios 401 comparten el mismo refresh', async () => {
  const reply = deferred<string>();
  transport = async config => {
    sent.push(config);
    if (config.url === '/auth/refresh') return ok(config, { token: await reply.promise });
    if (config.headers.Authorization !== 'Bearer boot') throw denied(config);
    return ok(config);
  };
  mount();
  const waiting = Promise.all([api.get('uno'), api.get('dos'), api.get('tres')]);
  await waitFor(() => expect(count('tres')).toBe(1));
  await act(async () => {
    reply.resolve('boot');
    await waiting;
  });
  expect(count('/auth/refresh')).toBe(1);
  expect(screen.getByTestId('state')).toHaveTextContent('boot');
});
it('el fallo de renovación rechaza todos los 401 y emite una sola expiración', async () => {
  mount();
  await screen.findByText('boot');
  const expired = vi.fn();
  authEvents.addEventListener(SESSION_EXPIRED_EVENT, expired);
  transport = async config => {
    sent.push(config);
    throw denied(config);
  };
  try {
    let results: PromiseSettledResult<AxiosResponse>[] = [];
    await act(async () => {
      results = await Promise.allSettled([api.get('uno'), api.get('dos'), api.get('tres')]);
    });
    expect(results.map(result => result.status)).toEqual(['rejected', 'rejected', 'rejected']);
    expect(expired).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('state')).toHaveTextContent('closed');
  } finally {
    authEvents.removeEventListener(SESSION_EXPIRED_EVENT, expired);
  }
});
it('cada original, incluidos los que esperan, se reintenta como máximo una vez', async () => {
  mount();
  await screen.findByText('boot');
  sent = [];
  transport = async config => {
    sent.push(config);
    if (config.url === '/auth/refresh') return ok(config, { token: 'renovado' });
    throw denied(config);
  };
  await act(async () => {
    await Promise.allSettled([api.get('uno'), api.get('dos'), api.get('tres')]);
  });
  expect(['uno', 'dos', 'tres'].map(count)).toEqual([2, 2, 2]);
  expect(count('/auth/refresh')).toBe(1);
});
it('una respuesta privada posterior al cierre termina con SessionClosedError', async () => {
  mount();
  await screen.findByText('boot');
  const reply = deferred<void>();
  transport = async config => {
    sent.push(config);
    await reply.promise;
    return ok(config, { privado: true });
  };
  const controller = new AbortController();
  const result = api.get('lento', { signal: controller.signal }).catch(error => error);
  await waitFor(() => expect(count('lento')).toBe(1));
  const request = sent.find(config => config.url === 'lento')!;
  expect(request.signal).toBe(controller.signal);
  act(() => closeSession());
  expect(request.cancelToken?.reason).toBeDefined();
  reply.resolve();
  expect(isSessionClosedError(await result)).toBe(true);
  expect(screen.getByTestId('state')).toHaveTextContent('closed');
});
it('logout envía ya y limpia la vista antes de que responda el servidor', async () => {
  vi.useFakeTimers();
  mount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  transport = async config => {
    sent.push(config);
    return new Promise<AxiosResponse>(() => {});
  };
  fireEvent.click(screen.getByText('Salir'));
  expect(count('/auth/logout')).toBe(1);
  expect(screen.getByTestId('state')).toHaveTextContent('closed');
  const config = sent.find(item => item.url === '/auth/logout')!;
  expect(config.headers.Authorization).toBe('Bearer boot');
  expect(config.headers['X-Requested-With']).toBe('XMLHttpRequest');
  expect(config.withCredentials).toBe(true);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(3000);
  });
  expect(config.signal?.aborted).toBe(true);
});
it('un login cuya época se cierra en vuelo no instala identidad ni token', async () => {
  const reply = deferred<void>();
  transport = async config => {
    sent.push(config);
    await reply.promise;
    return ok(config, { token: 'tardío', user: { id: 'u2' } });
  };
  const result = authService
    .login({ email: 'dos@example.test', password: 'Sintética123' })
    .catch(error => error);
  await waitFor(() => expect(count('/auth/login')).toBe(1));
  closeSession();
  reply.resolve();
  expect(isSessionClosedError(await result)).toBe(true);
  expect(tokenStore.get()).toBeNull();
  expect(localStorage.getItem('user')).toBeNull();
});
