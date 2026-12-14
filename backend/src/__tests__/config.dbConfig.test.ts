import fs from 'fs';
import os from 'os';
import path from 'path';
import { buildPoolConfig } from '../config/dbConfig';

const base = { DB_HOST: 'db', DB_USER: 'u', DB_PASSWORD: 'p', DB_NAME: 'n' };

describe('buildPoolConfig (K-11, K-88)', () => {
  it('connects without TLS by default and takes the pool values', () => {
    expect(
      buildPoolConfig({
        ...base,
        DB_PORT: '6543',
        PG_POOL_MAX: '4',
        PG_IDLE_TIMEOUT: '1000',
        PG_CONN_TIMEOUT: '500',
      })
    ).toEqual({
      host: 'db',
      port: 6543,
      user: 'u',
      password: 'p',
      database: 'n',
      ssl: false,
      max: 4,
      idleTimeoutMillis: 1000,
      connectionTimeoutMillis: 500,
    });
  });

  it('NODE_ENV=production alone does not turn TLS on', () => {
    expect(buildPoolConfig({ ...base, NODE_ENV: 'production' }).ssl).toBe(false);
  });

  it('DB_SSL=true verifies the server certificate', () => {
    expect(buildPoolConfig({ ...base, DB_SSL: 'true' }).ssl).toEqual({ rejectUnauthorized: true });
  });

  it('DB_SSL_CA adds the CA from that file', () => {
    const ca = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ca-')), 'ca.crt');
    fs.writeFileSync(ca, '-----BEGIN CERTIFICATE-----\nprueba\n');
    expect(buildPoolConfig({ ...base, DB_SSL: 'true', DB_SSL_CA: ca }).ssl).toEqual({
      rejectUnauthorized: true,
      ca: '-----BEGIN CERTIFICATE-----\nprueba\n',
    });
  });

  it('fails with the variable and its range, not with NaN', () => {
    expect(() => buildPoolConfig({ ...base, PG_POOL_MAX: '' })).toThrow(
      'PG_POOL_MAX must be an integer between 1 and 100'
    );
  });
});
