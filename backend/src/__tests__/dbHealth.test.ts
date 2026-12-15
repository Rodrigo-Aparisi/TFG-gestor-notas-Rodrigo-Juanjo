import {
  DatabaseUnavailableError,
  HealthClient,
  checkDatabase,
  classifyDbFailure,
  closeWithin,
  waitForDatabase,
} from '../utils/dbHealth';

type Answer = 'answers' | 'stalls' | Error;
interface FakeClient extends HealthClient {
  query: jest.Mock;
  release: jest.Mock;
}

/** Pool simulado: cada `connect` da un cliente nuevo que responde, se cuelga o falla según `answers`. */
function fakePool(...answers: Answer[]) {
  const clients: FakeClient[] = [];
  const connect = jest.fn(async () => {
    const answer = answers[Math.min(clients.length, answers.length - 1)];
    const client: FakeClient = {
      query: jest.fn(() =>
        answer === 'answers'
          ? Promise.resolve({ rows: [{ '?column?': 1 }] })
          : answer === 'stalls'
            ? new Promise<never>(() => undefined)
            : Promise.reject(answer)
      ),
      release: jest.fn(),
    };
    clients.push(client);
    return client;
  });
  return { connect, clients };
}

describe('classifyDbFailure', () => {
  it.each([
    [
      'ETIMEDOUT',
      Object.assign(new Error('connect timed out at db.internal'), { code: 'ETIMEDOUT' }),
      'timeout',
    ],
    ['pg timeout', new Error('timeout expired'), 'timeout'],
    ['pg-pool timeout', new Error('timeout exceeded when trying to connect'), 'timeout'],
    [
      'ECONNREFUSED',
      Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' }),
      'connection_refused',
    ],
    [
      'SQLSTATE 28000',
      Object.assign(new Error('authorization failed'), { code: '28000' }),
      'authentication',
    ],
    [
      'SQLSTATE 28P01',
      Object.assign(new Error('password authentication failed for user "app"'), { code: '28P01' }),
      'authentication',
    ],
    ['non-exact timeout message', new Error('timeout expired for app at db.internal'), 'other'],
    ['message without code', new Error('connect ECONNREFUSED 127.0.0.1:5432'), 'other'],
    ['unknown value', null, 'other'],
  ])('classifies %s without exposing the message', (_label, error, reason) => {
    expect(classifyDbFailure(error)).toBe(reason);
  });
});

describe('checkDatabase (K-21)', () => {
  it('is true when SELECT 1 answers, and gives the connection back to the pool', async () => {
    const pool = fakePool('answers');
    await expect(checkDatabase(pool, 100)).resolves.toBe(true);
    expect(pool.clients[0].query).toHaveBeenCalledWith('SELECT 1');
    expect(pool.clients[0].release).toHaveBeenCalledWith();
  });

  it('is false and gives the reason when the query fails, and discards the connection', async () => {
    const pool = fakePool(Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }));
    const onError = jest.fn();
    await expect(checkDatabase(pool, 100, onError)).resolves.toBe(false);
    expect(onError).toHaveBeenCalledWith('other');
    expect(pool.clients[0].release).toHaveBeenCalledWith(true);
  });

  it('is false when no connection can be made', async () => {
    const onError = jest.fn();
    const pool = {
      connect: jest
        .fn()
        .mockRejectedValue(
          Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' })
        ),
    };
    await expect(checkDatabase(pool, 100, onError)).resolves.toBe(false);
    expect(onError).toHaveBeenCalledWith('connection_refused');
  });

  it('a connection that stalls: false in time, and the connection is discarded, not kept checked out', async () => {
    const pool = fakePool('stalls');
    const onError = jest.fn();
    await expect(checkDatabase(pool, 50, onError)).resolves.toBe(false);
    expect(onError).toHaveBeenCalledWith('timeout');
    expect(pool.clients[0].release).toHaveBeenCalledWith(true);
  });

  it('a connection that arrives after the time limit is discarded as soon as it arrives', async () => {
    let arrive: (client: FakeClient) => void = () => undefined;
    const late: FakeClient = { query: jest.fn(), release: jest.fn() };
    const pool = { connect: jest.fn(() => new Promise<FakeClient>(resolve => (arrive = resolve))) };
    await expect(checkDatabase(pool, 20)).resolves.toBe(false);
    arrive(late);
    await new Promise(resolve => setImmediate(resolve));
    expect(late.release).toHaveBeenCalledWith(true);
    expect(late.query).not.toHaveBeenCalled();
  });
});

describe('waitForDatabase', () => {
  it('retries until the database answers', async () => {
    const pool = fakePool(
      new Error('the database system is starting up'),
      new Error('the database system is starting up'),
      'answers'
    );
    const onRetry = jest.fn();
    await waitForDatabase(pool, { attempts: 5, delayMs: 1, timeoutMs: 100, onRetry });
    expect(pool.connect).toHaveBeenCalledTimes(3);
    expect(onRetry).toHaveBeenCalledTimes(2);
    expect(onRetry.mock.calls).toEqual([
      [1, 'other'],
      [2, 'other'],
    ]);
  });

  it('gives up after the last attempt with the last reason', async () => {
    const pool = fakePool(Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }));
    await expect(
      waitForDatabase(pool, { attempts: 3, delayMs: 1, timeoutMs: 100 })
    ).rejects.toThrow('La base de datos no responde tras 3 intentos: other');
    expect(pool.connect).toHaveBeenCalledTimes(3);
  });

  it('with a stalled database, gives up and leaves no connection checked out', async () => {
    const pool = fakePool('stalls');
    await expect(waitForDatabase(pool, { attempts: 3, delayMs: 1, timeoutMs: 30 })).rejects.toThrow(
      'La base de datos no responde tras 3 intentos: timeout'
    );
    expect(pool.clients).toHaveLength(3);
    for (const client of pool.clients) {
      expect(client.release).toHaveBeenCalledWith(true);
    }
  });

  it('only exposes the authentication category to callbacks and the final error', async () => {
    const error = Object.assign(new Error('password authentication failed for user "app"'), {
      code: '28P01',
    });
    const pool = { connect: jest.fn().mockRejectedValue(error) };
    const onError = jest.fn();
    await expect(checkDatabase(pool, 100, onError)).resolves.toBe(false);
    expect(onError.mock.calls).toEqual([['authentication']]);

    const onRetry = jest.fn();
    const failure = await waitForDatabase(pool, {
      attempts: 3,
      delayMs: 1,
      timeoutMs: 100,
      onRetry,
    }).catch(err => err);
    expect(onRetry.mock.calls).toEqual([
      [1, 'authentication'],
      [2, 'authentication'],
    ]);
    expect(failure).toBeInstanceOf(DatabaseUnavailableError);
    expect(failure.message).toBe('La base de datos no responde tras 3 intentos: authentication');
    expect(failure.reason).toBe('authentication');
    expect(failure.cause).toBeUndefined();
    expect(failure.stack).not.toContain(error.message);
    expect(failure.stack).not.toContain('"app"');
  });
});

describe('closeWithin', () => {
  it('is true when the close ends in time', async () => {
    await expect(closeWithin(() => Promise.resolve(), 100)).resolves.toBe(true);
  });

  it('does not wait for a close that never ends', async () => {
    const start = Date.now();
    await expect(closeWithin(() => new Promise<void>(() => undefined), 50)).resolves.toBe(false);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('is false when the close fails', async () => {
    await expect(closeWithin(() => Promise.reject(new Error('x')), 100)).resolves.toBe(false);
  });
});
