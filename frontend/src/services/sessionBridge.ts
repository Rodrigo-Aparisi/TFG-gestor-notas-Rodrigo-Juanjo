export interface ChannelPort {
  postMessage(data: unknown): void;
  addEventListener(type: string, listener: EventListener): void;
  removeEventListener(type: string, listener: EventListener): void;
  close(): void;
}
interface BridgePorts {
  getToken(): string | null;
  version(): string;
  localVersion(): string;
  channel?: ChannelPort;
  lock?: (signal: AbortSignal, work: () => Promise<string>) => Promise<string>;
}
export function createSessionBridge(ports: BridgePorts) {
  const pending = new Map<string, { version: string; finish: (token: string | null) => void }>();
  const send = (data: unknown): boolean => {
    try {
      ports.channel?.postMessage(data);
      return Boolean(ports.channel);
    } catch {
      return false;
    }
  };
  const receive: EventListener = event => {
    const value: unknown = (event as MessageEvent<unknown>).data;
    if (!value || typeof value !== 'object') return;
    const data = value as Record<string, unknown>;
    if (typeof data.id !== 'string' || typeof data.version !== 'string') return;
    if (data.version !== ports.version() || data.version !== ports.localVersion()) return;
    if (data.type === 'query' && (data.excluded === null || typeof data.excluded === 'string')) {
      const token = ports.getToken();
      if (token && token !== data.excluded)
        send({ type: 'answer', id: data.id, version: data.version, token });
    }
    if (data.type === 'answer' && typeof data.token === 'string' && data.token) {
      const waiting = pending.get(data.id);
      if (waiting?.version === data.version) waiting.finish(data.token);
    }
  };
  ports.channel?.addEventListener('message', receive);
  return {
    exclusive: (signal: AbortSignal, work: () => Promise<string>): Promise<string> =>
      ports.lock ? ports.lock(signal, work) : work(),
    peer: (excluded: string | null, signal: AbortSignal): Promise<string | null> => {
      if (!ports.channel || signal.aborted) return Promise.resolve(null);
      const id = crypto.randomUUID();
      const version = ports.version();
      return new Promise(resolve => {
        const finish = (token: string | null) => {
          clearTimeout(timer);
          pending.delete(id);
          signal.removeEventListener('abort', abort);
          resolve(token === excluded ? null : token);
        };
        const abort = () => finish(null);
        const timer = setTimeout(() => finish(null), 100);
        pending.set(id, { version, finish });
        signal.addEventListener('abort', abort, { once: true });
        if (!send({ type: 'query', id, version, excluded })) finish(null);
      });
    },
    dispose: () => {
      pending.forEach(waiting => waiting.finish(null));
      ports.channel?.removeEventListener('message', receive);
      ports.channel?.close();
    },
  };
}
