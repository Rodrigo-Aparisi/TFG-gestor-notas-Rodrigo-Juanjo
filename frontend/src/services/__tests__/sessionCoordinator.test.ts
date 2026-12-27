import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSessionCoordinator, RefreshPorts } from '../sessionCoordinator';
import { isSessionClosedError } from '../tokenStore';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function fixture() {
  let epoch = 0;
  let token: string | null = null;
  const listeners = new Set<() => void>();
  const store = {
    get: () => token,
    set: (value: string | null) => {
      token = value;
    },
    epoch: () => epoch,
    subscribeClose: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear: () => {
      epoch += 1;
      token = null;
      listeners.forEach(fn => fn());
    },
  };
  const request = vi.fn<RefreshPorts['request']>();
  request.mockResolvedValue('nuevo');
  return { store, request };
}
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
});

it('bootstrap y tres consumidores comparten exactamente la promesa', async () => {
  const f = fixture();
  const reply = deferred<string>();
  f.request.mockReturnValue(reply.promise);
  const c = createSessionCoordinator(f);
  const a = c.refresh();
  expect(c.refresh()).toBe(a);
  expect(c.refresh()).toBe(a);
  await vi.advanceTimersByTimeAsync(0);
  expect(f.request).toHaveBeenCalledTimes(1);
  reply.resolve('nuevo');
  await expect(a).resolves.toBe('nuevo');
  expect(f.store.get()).toBe('nuevo');
});
it('rechaza todos los pendientes cuando falla la red', async () => {
  const f = fixture();
  f.request.mockRejectedValue(new Error('red'));
  const c = createSessionCoordinator(f);
  const results = await Promise.allSettled([c.refresh(), c.refresh(), c.refresh()]);
  expect(results.map(r => r.status)).toEqual(['rejected', 'rejected', 'rejected']);
  expect(f.request).toHaveBeenCalledTimes(1);
});
// Revisión de Codex (P13): si el servidor tarda en guardar la primera renovación, la segunda recarga
// espera detrás. Cortarla a los 5 s, el margen del servidor, perdía la llave que iba a entregar.
it('una renovación que tarda más que el margen del servidor se acepta', async () => {
  const f = fixture();
  const reply = deferred<string>();
  f.request.mockReturnValue(reply.promise);
  const result = createSessionCoordinator(f)
    .refresh()
    .catch(error => error);
  await vi.advanceTimersByTimeAsync(10000);
  reply.resolve('lento');
  await vi.advanceTimersByTimeAsync(0);
  expect(await result).toBe('lento');
  expect(f.store.get()).toBe('lento');
  expect(f.request.mock.calls[0][0].aborted).toBe(false);
});
it('el plazo incluye la espera del lock y no deja pendientes', async () => {
  const f = fixture();
  const exclusive = vi.fn<NonNullable<RefreshPorts['exclusive']>>();
  exclusive.mockReturnValue(new Promise<string>(() => {}));
  const c = createSessionCoordinator({ ...f, exclusive });
  const result = c.refresh().catch(error => error);
  await vi.advanceTimersByTimeAsync(15000);
  expect((await result).name).toBe('RefreshTimeoutError');
  expect(f.request).not.toHaveBeenCalled();
});
it('logout rechaza ya y un transporte tardío no escribe token', async () => {
  const f = fixture();
  const reply = deferred<string>();
  f.request.mockReturnValue(reply.promise);
  const result = createSessionCoordinator(f)
    .refresh()
    .catch(error => error);
  await vi.advanceTimersByTimeAsync(0);
  f.store.clear();
  expect(isSessionClosedError(await result)).toBe(true);
  reply.resolve('tardío');
  await vi.advanceTimersByTimeAsync(0);
  expect(f.store.get()).toBeNull();
  expect(f.request.mock.calls[0][0].aborted).toBe(true);
});
it('el fallo antiguo no modifica el token de un login posterior', async () => {
  const f = fixture();
  const reply = deferred<string>();
  f.request.mockReturnValue(reply.promise);
  const result = createSessionCoordinator(f)
    .refresh()
    .catch(error => error);
  await vi.advanceTimersByTimeAsync(0);
  f.store.clear();
  f.store.set('login-nuevo');
  reply.reject(new Error('red'));
  expect(isSessionClosedError(await result)).toBe(true);
  expect(f.store.get()).toBe('login-nuevo');
});
it('un conflicto permite solo un intento adicional con la cookie actual', async () => {
  const f = fixture();
  f.request.mockRejectedValueOnce(409).mockResolvedValue('sucesor');
  const c = createSessionCoordinator({ ...f, conflict: error => error === 409 });
  await expect(c.refresh()).resolves.toBe('sucesor');
  expect(f.request).toHaveBeenCalledTimes(2);
});
it('dos conflictos terminan sin recursión', async () => {
  const f = fixture();
  f.request.mockRejectedValue(409);
  const c = createSessionCoordinator({ ...f, conflict: error => error === 409 });
  await expect(c.refresh()).rejects.toBe(409);
  expect(f.request).toHaveBeenCalledTimes(2);
});
it('no persiste credenciales y rechaza una versión cambiada sin evento', async () => {
  const f = fixture();
  let version = 'a';
  const reply = deferred<string>();
  f.request.mockReturnValue(reply.promise);
  const result = createSessionCoordinator({ ...f, version: () => version })
    .refresh()
    .catch(error => error);
  await vi.advanceTimersByTimeAsync(0);
  version = 'b';
  reply.resolve('secreto-sintético');
  expect(isSessionClosedError(await result)).toBe(true);
  expect(f.store.get()).toBeNull();
  expect(localStorage.length + sessionStorage.length).toBe(0);
});

it('tras conflicto espera al par y no envía un segundo POST si recibió su token', async () => {
  const f = fixture(),
    waiting = deferred<void>();
  const peer = vi.fn<NonNullable<RefreshPorts['peer']>>();
  peer.mockResolvedValue(null);
  const wait = vi.fn<NonNullable<RefreshPorts['conflictWait']>>();
  wait.mockReturnValue(waiting.promise);
  f.request.mockRejectedValueOnce(409);
  const p = createSessionCoordinator({
    ...f,
    peer,
    conflict: e => e === 409,
    conflictWait: wait,
  }).refresh();
  await vi.advanceTimersByTimeAsync(0);
  expect(wait).toHaveBeenCalledTimes(1);
  peer.mockResolvedValue('ganador');
  waiting.resolve();
  await expect(p).resolves.toBe('ganador');
  expect(f.request).toHaveBeenCalledTimes(1);
});
it('logout durante la espera de conflicto rechaza todo sin reintentar', async () => {
  const f = fixture(),
    waiting = deferred<void>();
  f.request.mockRejectedValueOnce(409);
  const wait = vi.fn<NonNullable<RefreshPorts['conflictWait']>>();
  wait.mockReturnValue(waiting.promise);
  const c = createSessionCoordinator({ ...f, conflict: e => e === 409, conflictWait: wait });
  const a = c.refresh().catch(e => e),
    b = c.refresh().catch(e => e);
  await vi.advanceTimersByTimeAsync(0);
  f.store.clear();
  expect(isSessionClosedError(await a)).toBe(true);
  expect(isSessionClosedError(await b)).toBe(true);
  waiting.resolve();
  await vi.advanceTimersByTimeAsync(0);
  expect(f.request).toHaveBeenCalledTimes(1);
  expect(f.store.get()).toBeNull();
});
it('la espera de conflicto consume el mismo presupuesto', async () => {
  const f = fixture();
  f.request.mockRejectedValueOnce(409);
  const wait = vi.fn<NonNullable<RefreshPorts['conflictWait']>>();
  wait.mockReturnValue(new Promise(() => {}));
  const p = createSessionCoordinator({ ...f, conflict: e => e === 409, conflictWait: wait })
    .refresh()
    .catch(e => e);
  await vi.advanceTimersByTimeAsync(15000);
  expect((await p).name).toBe('RefreshTimeoutError');
  expect(f.request).toHaveBeenCalledTimes(1);
});

it('medios no acepta un vuelo ordinario terminado solo con token peer', async () => {
  const f = fixture();
  let revision = 'one';
  const peer = vi.fn<NonNullable<RefreshPorts['peer']>>();
  peer.mockResolvedValue('peer-access');
  f.request.mockImplementation(async () => {
    revision = 'two';
    return 'fresh-access';
  });
  const c = createSessionCoordinator({ ...f, peer, cookieVersion: () => revision });
  const ordinary = c.refresh(),
    media = c.refresh(null, 'one');
  await expect(ordinary).resolves.toBe('peer-access');
  await expect(media).resolves.toBe('fresh-access');
  expect(f.request).toHaveBeenCalledTimes(1);
});
it('medios bajo el lock aprovecha cookies renovadas por la otra pestaña', async () => {
  const f = fixture();
  let revision = 'one';
  const peer = vi.fn<NonNullable<RefreshPorts['peer']>>();
  peer.mockResolvedValue('fresh-peer');
  const c = createSessionCoordinator({
    ...f,
    peer,
    cookieVersion: () => revision,
    exclusive: async (_signal, work) => {
      revision = 'two';
      return work();
    },
  });
  await expect(c.refresh(null, 'one')).resolves.toBe('fresh-peer');
  expect(f.request).not.toHaveBeenCalled();
});
