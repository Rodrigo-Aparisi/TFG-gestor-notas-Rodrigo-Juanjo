import { expect, it, vi } from 'vitest';
import { createSessionBridge, ChannelPort } from '../sessionBridge';
import { abortable, createSessionCoordinator } from '../sessionCoordinator';

function jwt(payload: unknown): string {
  const encoded = btoa(JSON.stringify(payload))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `eyJhbGciOiJIUzI1NiJ9.${encoded}.firma`;
}

function channels() {
  const peers: Array<EventTarget> = [];
  return (): ChannelPort => {
    const target = new EventTarget();
    peers.push(target);
    return {
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      postMessage: (data: unknown) => {
        peers
          .filter(peer => peer !== target)
          .forEach(peer => {
            queueMicrotask(() => peer.dispatchEvent(new MessageEvent('message', { data })));
          });
      },
      close: () => {
        peers.splice(peers.indexOf(target), 1);
      },
    };
  };
}
function pair(locks: boolean, broadcast: boolean) {
  const channel = channels();
  let tail = Promise.resolve();
  const lock = (signal: AbortSignal, work: () => Promise<string>) => {
    const pending = tail.then(() => {
      if (signal.aborted) throw signal.reason;
      return work();
    });
    tail = pending.then(
      () => undefined,
      () => undefined
    );
    return abortable(pending, signal);
  };
  const request = vi.fn<(signal: AbortSignal) => Promise<string>>();
  const shared = jwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
  request.mockResolvedValue(shared);
  const tabs = [0, 1].map(() => {
    let token: string | null = null;
    const store = {
      get: () => token,
      set: (value: string | null) => {
        token = value;
      },
      epoch: () => 0,
      subscribeClose: () => () => {},
    };
    const port = broadcast ? channel() : undefined;
    const bridge = createSessionBridge({
      getToken: store.get,
      version: () => 'v1',
      localVersion: () => 'v1',
      channel: port,
      lock: locks ? lock : undefined,
    });
    return {
      store,
      bridge,
      channel: port,
      coordinator: createSessionCoordinator({ ...bridge, store, request }),
    };
  });
  return { tabs, request, shared, channel };
}
it('dos pestañas con ambas capacidades hacen un POST y comparten el resultado', async () => {
  const { tabs, request, shared } = pair(true, true);
  try {
    expect(await Promise.all(tabs.map(tab => tab.coordinator.refresh()))).toEqual([shared, shared]);
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    tabs.forEach(tab => tab.bridge.dispose());
  }
});
it.each([-1, 30, 60])(
  'la renovación descarta el token antiguo del par con exp a %s segundos',
  async seconds => {
    const { tabs, request, shared } = pair(true, true);
    const now = Math.floor(Date.now() / 1000);
    const rejected = jwt({ sub: 'T1', exp: now - 1 });
    const stale = jwt({ sub: 'T0', exp: now + seconds });
    tabs[0].store.set(rejected);
    tabs[1].store.set(stale);
    const answer = vi.spyOn(tabs[1].channel!, 'postMessage');
    try {
      await expect(tabs[0].coordinator.refresh(rejected)).resolves.toBe(shared);
      expect(tabs[0].store.get()).toBe(shared);
      expect(request).toHaveBeenCalledTimes(1);
      expect(answer).not.toHaveBeenCalled();
    } finally {
      tabs.forEach(tab => tab.bridge.dispose());
    }
  }
);
it('la renovación acepta el token fresco del par sin POST', async () => {
  const { tabs, request } = pair(true, true);
  const fresh = jwt({ sub: 'par', exp: Math.floor(Date.now() / 1000) + 3600 });
  tabs[0].store.set('rechazado');
  tabs[1].store.set(fresh);
  try {
    await expect(tabs[0].coordinator.refresh('rechazado')).resolves.toBe(fresh);
    expect(tabs[0].store.get()).toBe(fresh);
    expect(request).not.toHaveBeenCalled();
  } finally {
    tabs.forEach(tab => tab.bridge.dispose());
  }
});
it.each([
  ['caducado', (): string => jwt({ exp: Math.floor(Date.now() / 1000) - 1 })],
  ['dentro del margen', (): string => jwt({ exp: Math.floor(Date.now() / 1000) + 30 })],
  ['sin payload', (): string => 'ilegible'],
  ['base64 inválido', (): string => 'e30.%.firma'],
  ['JSON inválido', (): string => `e30.${btoa('no es JSON')}.firma`],
  ['payload nulo', (): string => jwt(null)],
  ['sin exp', (): string => jwt({ sub: 'par' })],
  ['exp no numérico', (): string => jwt({ exp: String(Math.floor(Date.now() / 1000) + 3600) })],
  ['exp no finito', (): string => `e30.${btoa('{"exp":1e400}')}.firma`],
] as const)(
  'ignora una respuesta de un par con token %s y renueva en el servidor',
  async (_label, token) => {
    const { tabs, request, shared, channel } = pair(true, true);
    const peer = channel();
    peer.addEventListener('message', event => {
      const data = (event as MessageEvent).data;
      if (data.type === 'query') {
        peer.postMessage({ type: 'answer', id: data.id, version: data.version, token: token() });
      }
    });
    try {
      await expect(tabs[0].coordinator.refresh('rechazado')).resolves.toBe(shared);
      expect(tabs[0].store.get()).toBe(shared);
      expect(request).toHaveBeenCalledTimes(1);
    } finally {
      tabs.forEach(tab => tab.bridge.dispose());
      peer.close();
    }
  }
);
it.each([
  [false, false],
  [true, false],
  [false, true],
])('sin capacidades completas (%s, %s) todas las promesas terminan', async (locks, broadcast) => {
  const { tabs, request } = pair(locks, broadcast);
  try {
    const results = await Promise.allSettled(tabs.map(tab => tab.coordinator.refresh()));
    expect(results.every(result => result.status === 'fulfilled')).toBe(true);
    expect(request.mock.calls.length).toBeLessThanOrEqual(2);
    tabs.forEach(tab => tab.store.set(null));
    request.mockRejectedValue(new Error('red'));
    const failed = await Promise.allSettled(tabs.map(tab => tab.coordinator.refresh()));
    expect(failed.every(result => result.status === 'rejected')).toBe(true);
  } finally {
    tabs.forEach(tab => tab.bridge.dispose());
  }
});
it('ignora mensajes malformados, sin correlación y de otra versión', async () => {
  const channel = channels();
  const a = channel();
  const b = channel();
  const bridge = createSessionBridge({
    getToken: () => null,
    version: () => 'v2',
    localVersion: () => 'v2',
    channel: a,
  });
  try {
    const result = bridge.peer(null, new AbortController().signal);
    const token = jwt({ exp: Math.floor(Date.now() / 1000) + 3600 });
    b.postMessage({ type: 'answer', version: 'v1', id: 'ajeno', token });
    b.postMessage({ type: 'answer', version: 'v2', id: 'ajeno', token });
    b.postMessage(null);
    await expect(result).resolves.toBeNull();
  } finally {
    bridge.dispose();
    b.close();
  }
});
it('un par cuya versión local ya no es vigente no ofrece su token antiguo', async () => {
  const channel = channels();
  const a = createSessionBridge({
    getToken: () => jwt({ exp: Math.floor(Date.now() / 1000) + 3600 }),
    version: () => 'v2',
    localVersion: () => 'v1',
    channel: channel(),
  });
  const b = createSessionBridge({
    getToken: () => null,
    version: () => 'v2',
    localVersion: () => 'v2',
    channel: channel(),
  });
  try {
    await expect(b.peer(null, new AbortController().signal)).resolves.toBeNull();
  } finally {
    a.dispose();
    b.dispose();
  }
});
