// backend/src/__tests__/config.logger.test.ts
describe('logger redactSensitive format', () => {
  it('redacts password fields in log metadata', () => {
    jest.resetModules();
    const { logger } = jest.requireActual('../config/logger');

    const spy = jest.spyOn(logger.transports[0], 'write').mockImplementation(() => true);

    logger.info('test message', { password: 'secret123', username: 'alice' });

    expect(spy).toHaveBeenCalled();
    const loggedChunk = spy.mock.calls[0][0];
    const loggedStr = typeof loggedChunk === 'string' ? loggedChunk : JSON.stringify(loggedChunk);
    expect(loggedStr).not.toContain('secret123');
    expect(loggedStr).toContain('[REDACTED]');

    spy.mockRestore();
  });

  it('does not redact non-sensitive fields', () => {
    jest.resetModules();
    const { logger } = jest.requireActual('../config/logger');

    const spy = jest.spyOn(logger.transports[0], 'write').mockImplementation(() => true);

    logger.info('test message', { username: 'alice', action: 'login' });

    expect(spy).toHaveBeenCalled();
    const loggedChunk = spy.mock.calls[0][0];
    const loggedStr = typeof loggedChunk === 'string' ? loggedChunk : JSON.stringify(loggedChunk);
    expect(loggedStr).toContain('alice');

    spy.mockRestore();
  });

  it('redacts token fields (case-insensitive)', () => {
    jest.resetModules();
    const { logger } = jest.requireActual('../config/logger');

    const spy = jest.spyOn(logger.transports[0], 'write').mockImplementation(() => true);

    logger.warn('security event', { accessToken: 'eyJhbGc...', userId: '123' });

    expect(spy).toHaveBeenCalled();
    const loggedChunk = spy.mock.calls[0][0];
    const loggedStr = typeof loggedChunk === 'string' ? loggedChunk : JSON.stringify(loggedChunk);
    expect(loggedStr).not.toContain('eyJhbGc');

    spy.mockRestore();
  });

  it('redacts the app session key (refresh)', () => {
    jest.resetModules();
    const { logger } = jest.requireActual('../config/logger');

    const spy = jest.spyOn(logger.transports[0], 'write').mockImplementation(() => true);

    logger.error('request failed', { body: { refresh: 'llave-de-la-app' } });

    expect(spy).toHaveBeenCalled();
    expect(JSON.stringify(spy.mock.calls[0][0])).not.toContain('llave-de-la-app');

    spy.mockRestore();
  });

  it('redacts sensitive fields in nested objects', () => {
    jest.resetModules();
    const { logger } = jest.requireActual('../config/logger');

    const spy = jest.spyOn(logger.transports[0], 'write').mockImplementation(() => true);

    logger.info('nested test', { user: { password: 'nested-secret', id: '42' } });

    expect(spy).toHaveBeenCalled();
    const loggedChunk = spy.mock.calls[0][0];
    const loggedStr = typeof loggedChunk === 'string' ? loggedChunk : JSON.stringify(loggedChunk);
    expect(loggedStr).not.toContain('nested-secret');

    spy.mockRestore();
  });
  it('conserva categoría, evento e id operativo en el helper de autenticación', () => {
    jest.resetModules();
    const { logger, log } = jest.requireActual('../config/logger');
    const spy = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    try {
      log.auth('Login exitoso', 'usuario-id');
      expect(spy).toHaveBeenCalledWith('Auth: Login exitoso', {
        userId: 'usuario-id',
        type: 'auth',
      });
    } finally {
      spy.mockRestore();
    }
  });
});

describe('logger en producción', () => {
  const previo = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = previo;
    jest.resetModules();
  });

  it('registra solo por stdout: ningún transporte de fichero (K-89)', () => {
    process.env.NODE_ENV = 'production';
    jest.resetModules();
    const winston = jest.requireActual('winston');
    const { logger } = jest.requireActual('../config/logger');

    expect(logger.transports.length).toBeGreaterThan(0);
    for (const t of logger.transports) {
      expect(t).not.toBeInstanceOf(winston.transports.File);
      expect(t).toBeInstanceOf(winston.transports.Console);
    }
  });
});
