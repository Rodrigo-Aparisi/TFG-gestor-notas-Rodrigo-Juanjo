import { expect, it, vi } from 'vitest';
import { createSessionBridge, ChannelPort } from '../sessionBridge';
import { abortable, createSessionCoordinator } from '../sessionCoordinator';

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
  request.mockResolvedValue('compartido');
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
    const bridge = createSessionBridge({
      getToken: store.get,
      version: () => 'v1',
      localVersion: () => 'v1',
      channel: broadcast ? channel() : undefined,
      lock: locks ? lock : undefined,
    });
    return { store, bridge, coordinator: createSessionCoordinator({ ...bridge, store, request }) };
  });
  return { tabs, request };
}
it('dos pestañas con ambas capacidades hacen un POST y comparten el resultado', async () => {
  const { tabs, request } = pair(true, true);
  try {
    expect(await Promise.all(tabs.map(tab => tab.coordinator.refresh()))).toEqual([
      'compartido',
      'compartido',
    ]);
    expect(request).toHaveBeenCalledTimes(1);
  } finally {
    tabs.forEach(tab => tab.bridge.dispose());
  }
});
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
    b.postMessage({ type: 'answer', version: 'v1', id: 'ajeno', token: 'antiguo' });
    b.postMessage({ type: 'answer', version: 'v2', id: 'ajeno', token: 'antiguo' });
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
    getToken: () => 'antiguo',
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
