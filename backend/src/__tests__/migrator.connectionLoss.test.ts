import path from 'path';
import { buildBaselineManifest } from '../migrator/baselineManifest';
import { describeMigrationFailure } from '../migrator/runner';

// Un cliente de pg sin red, con el contrato de pg 8 ante un corte: llega por el bucle de eventos,
// falla la consulta en curso, deja el cliente sin servicio y se emite como evento `error`.
jest.mock('pg', () => {
  const { EventEmitter } = jest.requireActual<typeof import('events')>('events');
  class MockClient extends EventEmitter {
    static instances: MockClient[] = [];
    static onQuery: (client: MockClient, sql: string) => Promise<void> = async () => undefined;
    queryable = true;
    constructor(readonly config: { database?: string }) {
      super();
      MockClient.instances.push(this);
    }
    async connect() {}
    async end() {}
    async query(sql: string) {
      if (!this.queryable) {
        throw new Error('Client has encountered a connection error and is not queryable');
      }
      await MockClient.onQuery(this, sql);
      return { rows: [] };
    }
    lose(error: Error) {
      this.queryable = false;
      this.emit('error', error);
    }
  }
  return { Client: MockClient };
});

interface FakeClient {
  config: { database?: string };
  lose(error: Error): void;
}
const pgMock = jest.requireMock('pg') as {
  Client: {
    instances: FakeClient[];
    onQuery: (client: FakeClient, sql: string) => Promise<void>;
  };
};

const MIGRATIONS_DIR = path.join(__dirname, '..', '..', 'migrations');
const nextTurn = () => new Promise(resolve => setImmediate(resolve));
const rawError = (message: string, code: string) =>
  Object.assign(new Error(message), { code, detail: 'Key (email)=(secreto@ejemplo.test)' });
const isTemporary = (client: FakeClient) =>
  client.config.database?.startsWith('olympus_manifest_') ?? false;

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('buildBaselineManifest terminó sin error');
}

describe('connection lost while the baseline manifest is built', () => {
  beforeEach(() => {
    pgMock.Client.instances = [];
  });

  it.each([
    {
      label: 'the admin connection, idle while the temporary database is built',
      error: rawError('terminating connection due to administrator command, secreto', '57P01'),
      lost: (clients: FakeClient[]) => clients.find(c => !isTemporary(c))!,
      inFlight: false,
      lines: ['Conexión perdida: Error (other, código 57P01)'],
      reported: 'Error (other)',
    },
    {
      label: 'the temporary database, during a query',
      error: rawError('read ECONNRESET secreto', 'ECONNRESET'),
      lost: (clients: FakeClient[]) => clients.find(isTemporary)!,
      inFlight: true,
      lines: ['Conexión perdida: Error (other, código ECONNRESET)'],
      reported: 'Error (other, código ECONNRESET)',
    },
  ])(
    '$label: only the category and code come out',
    async ({ error, lost, inFlight, lines, reported }) => {
      let fired = false;
      pgMock.Client.onQuery = async client => {
        if (fired || !isTemporary(client)) {
          return;
        }
        fired = true;
        setImmediate(() => lost(pgMock.Client.instances).lose(error));
        await nextTurn();
        if (inFlight) {
          throw error;
        }
      };
      const logged: string[] = [];

      const failure = await rejection(
        buildBaselineManifest({ database: 'olympus' }, MIGRATIONS_DIR, line => logged.push(line))
      );

      expect(fired).toBe(true);
      expect(logged).toEqual(lines);
      expect(describeMigrationFailure(failure)).toBe(reported);
      expect(JSON.stringify([logged, describeMigrationFailure(failure)])).not.toMatch(/secreto/);
    }
  );
});
