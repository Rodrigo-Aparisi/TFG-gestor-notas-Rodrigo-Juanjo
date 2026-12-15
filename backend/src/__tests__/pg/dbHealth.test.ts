/**
 * Base colgada de verdad (spec A 3.1, K-21): un Pool de pg contra el Postgres de los tests a
 * través de un proxy TCP que, a mitad, deja de pasar datos sin cerrar nada. La comprobación
 * acaba a tiempo, su conexión no queda sacada del pool y el pool se puede cerrar.
 */
import net from 'net';
import { Pool } from 'pg';
import { buildClientConfig } from '../../config/dbConfig';
import { checkDatabase, closeWithin } from '../../utils/dbHealth';

let frozen = false;
let proxy: net.Server;
const sockets = new Set<net.Socket>();

beforeAll(async () => {
  const target = buildClientConfig();
  proxy = net.createServer(client => {
    const upstream = net.connect(target.port ?? 5432, target.host ?? 'localhost');
    const pipe = (from: net.Socket, to: net.Socket) => {
      sockets.add(from);
      from.on('data', data => {
        if (!frozen) {
          to.write(data);
        }
      });
      from.on('error', () => undefined);
      from.on('close', () => to.destroy());
    };
    pipe(client, upstream);
    pipe(upstream, client);
  });
  await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve));
});

afterAll(async () => {
  for (const socket of sockets) {
    socket.destroy();
  }
  await new Promise(resolve => proxy.close(resolve));
});

it('a connection that stops answering is discarded, and the pool still ends', async () => {
  const { port } = proxy.address() as net.AddressInfo;
  const pool = new Pool({ ...buildClientConfig(), host: '127.0.0.1', port, max: 2 });
  expect(await checkDatabase(pool, 2000)).toBe(true);
  expect(pool.idleCount).toBe(1);

  frozen = true;
  const reasons: string[] = [];
  expect(await checkDatabase(pool, 300, reason => reasons.push(reason))).toBe(false);
  expect(reasons).toEqual(['timeout']);
  expect(pool.totalCount).toBe(0);
  await expect(closeWithin(() => pool.end(), 2000)).resolves.toBe(true);
});
