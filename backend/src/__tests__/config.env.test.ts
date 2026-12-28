import fs from 'fs';
import os from 'os';
import path from 'path';
import { startupWarnings, validateEnv } from '../config/env';

describe('validateEnv', () => {
  const original = { ...process.env };

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...original };
  });

  afterEach(() => {
    // Restore by mutation instead of reference replacement
    Object.keys(process.env).forEach(key => {
      if (!(key in original)) {
        delete process.env[key];
      }
    });
    Object.assign(process.env, original);
  });

  it('throws when JWT_SECRET is missing', () => {
    delete process.env.JWT_SECRET;
    process.env.DB_HOST = 'localhost';
    process.env.DB_USER = 'u';
    process.env.DB_PASSWORD = 'p';
    process.env.DB_NAME = 'db';

    const { validateEnv } = jest.requireActual('../config/env');
    expect(() => validateEnv()).toThrow('JWT_SECRET');
  });

  it('throws when JWT_SECRET is shorter than 32 chars', () => {
    process.env.JWT_SECRET = 'tooshort';
    process.env.DB_HOST = 'localhost';
    process.env.DB_USER = 'u';
    process.env.DB_PASSWORD = 'p';
    process.env.DB_NAME = 'db';

    const { validateEnv } = jest.requireActual('../config/env');
    expect(() => validateEnv()).toThrow('32');
  });

  it('returns parsed config when all required vars are present', () => {
    process.env.JWT_SECRET = 'a'.repeat(32);
    process.env.DB_HOST = 'localhost';
    process.env.DB_USER = 'user';
    process.env.DB_PASSWORD = 'pass';
    process.env.DB_NAME = 'mydb';
    process.env.DB_PORT = '5432';
    process.env.NODE_ENV = 'test';

    const { validateEnv } = jest.requireActual('../config/env');
    const result = validateEnv();

    expect(result.JWT_SECRET).toHaveLength(32);
    expect(result.DB_PORT).toBe(5432);
    expect(result.NODE_ENV).toBe('test');
    expect(result.PORT).toBe(3001);
  });

  it('throws with readable message listing all missing vars', () => {
    delete process.env.JWT_SECRET;
    delete process.env.DB_HOST;
    delete process.env.DB_USER;
    delete process.env.DB_PASSWORD;
    delete process.env.DB_NAME;

    const { validateEnv } = jest.requireActual('../config/env');
    expect(() => validateEnv()).toThrow('Invalid environment variables');
  });

  it('lleva los nombres de las que fallan, sin repetir y sin sus valores', () => {
    let names: string[] = [];
    try {
      validateEnv({ DB_USER: 'u', DB_PASSWORD: 'p', DB_NAME: 'n', JWT_SECRET: 'corto-secreto' });
    } catch (e) {
      names = (e as { names: string[] }).names;
    }
    expect(names.sort()).toEqual(['DB_HOST', 'JWT_SECRET']);
  });
});

describe('validateEnv: variables del arranque (K-11, K-20, K-88)', () => {
  const base = {
    NODE_ENV: 'development',
    DB_HOST: 'db',
    DB_USER: 'u',
    DB_PASSWORD: 'p',
    DB_NAME: 'n',
    JWT_SECRET: 'a'.repeat(32),
  };

  it('applies the defaults of the port, the pool and DB_SSL', () => {
    expect(validateEnv(base)).toMatchObject({
      PORT: 3001,
      DB_PORT: 5432,
      DB_SSL: false,
      PG_POOL_MAX: 10,
      PG_IDLE_TIMEOUT: 30000,
      PG_CONN_TIMEOUT: 2000,
    });
  });

  it.each([
    ['DB_PORT', '0'],
    ['DB_PORT', '70000'],
    ['PG_POOL_MAX', ''],
    ['PG_POOL_MAX', 'abc'],
    ['PG_POOL_MAX', '0'],
    ['PG_IDLE_TIMEOUT', '-1'],
    ['PG_CONN_TIMEOUT', '1.5'],
    ['PORT', '80a'],
  ])('rejects %s=%p', (name, value) => {
    expect(() => validateEnv({ ...base, [name]: value })).toThrow(
      `${name} must be an integer between`
    );
  });

  it.each(['DB_HOST', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'])('rejects an empty %s', name => {
    expect(() => validateEnv({ ...base, [name]: '' })).toThrow(`${name} is required`);
  });

  it('reads DB_SSL as a boolean and rejects other values', () => {
    expect(validateEnv({ ...base, DB_SSL: 'true' }).DB_SSL).toBe(true);
    expect(() => validateEnv({ ...base, DB_SSL: 'yes' })).toThrow('DB_SSL must be true or false');
  });

  it('accepts DB_SSL_CA only with DB_SSL=true and an existing file', () => {
    const ca = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ca-')), 'ca.crt');
    fs.writeFileSync(ca, 'CA');
    expect(() => validateEnv({ ...base, DB_SSL_CA: ca })).toThrow('DB_SSL_CA requires DB_SSL=true');
    expect(() => validateEnv({ ...base, DB_SSL: 'true', DB_SSL_CA: `${ca}.missing` })).toThrow(
      'DB_SSL_CA file not found'
    );
    expect(validateEnv({ ...base, DB_SSL: 'true', DB_SSL_CA: ca }).DB_SSL_CA).toBe(ca);
  });

  it('takes an empty optional value as absent', () => {
    const env = validateEnv({ ...base, DB_SSL_CA: '', UPLOADS_DIR: '', API_URL: '' });
    expect(env.DB_SSL_CA).toBeUndefined();
    expect(env.UPLOADS_DIR).toBeUndefined();
    expect(env.API_URL).toBeUndefined();
  });

  it('PASSKEY_RP_ID es un dominio del que cuelgan todos los orígenes', () => {
    const env = (id: string, origins: string) =>
      validateEnv({ ...base, PASSKEY_RP_ID: id, ALLOWED_ORIGINS: origins });
    expect(env('', 'https://a.test').PASSKEY_RP_ID).toBeUndefined();
    expect(env('a.test', 'https://a.test,https://notas.a.test').PASSKEY_RP_ID).toBe('a.test');
    expect(env('localhost', 'https://localhost:18443').PASSKEY_RP_ID).toBe('localhost');
    expect(() => env('https://a.test', 'https://a.test')).toThrow(/PASSKEY_RP_ID/);
    expect(() => env('a.test', 'https://a.test,https://b.test')).toThrow(/PASSKEY_RP_ID/);
    expect(() => env('a.test', 'https://nota.test')).toThrow(/PASSKEY_RP_ID/);
  });

  it('SECOND_STEP_KEY son 64 cifras hexadecimales o nada', () => {
    const key = (value: string) => validateEnv({ ...base, SECOND_STEP_KEY: value }).SECOND_STEP_KEY;
    expect(key('')).toBeUndefined();
    expect(key('0f'.repeat(32))).toBe('0f'.repeat(32));
    for (const bad of ['0f'.repeat(31), '0F'.repeat(32), 'contraseña']) {
      expect(() => key(bad)).toThrow(/SECOND_STEP_KEY/);
    }
  });

  it('requires API_URL to be an absolute http(s) URL', () => {
    expect(() => validateEnv({ ...base, API_URL: '/api' })).toThrow(
      'API_URL must be an absolute http(s) URL'
    );
    expect(() => validateEnv({ ...base, API_URL: 'ftp://notas.example.test' })).toThrow(
      'API_URL must be an absolute http(s) URL'
    );
    expect(validateEnv({ ...base, API_URL: 'https://notas.example.test/api' }).API_URL).toBe(
      'https://notas.example.test/api'
    );
  });

  it('refuses to start in production without API_URL, also when it is empty', () => {
    const production = {
      ...base,
      NODE_ENV: 'production',
      ALLOWED_ORIGINS: 'https://notas.example.test',
    };
    expect(() => validateEnv(production)).toThrow('API_URL is required in production');
    expect(() => validateEnv({ ...production, API_URL: '' })).toThrow(
      'API_URL is required in production'
    );
    expect(validateEnv({ ...production, API_URL: 'https://notas.example.test/api' }).NODE_ENV).toBe(
      'production'
    );
  });

  describe.each(['ALLOWED_ORIGINS', 'FRONTEND_URL', 'APP_URL'])('%s', name => {
    it('accepts http(s) origins, trimming entries and ignoring empty entries', () => {
      const value = ' , https://notas.example.test, , http://localhost:3000, ';
      expect(validateEnv({ ...base, [name]: value })).toHaveProperty(name, value);
    });

    it('takes an empty value as absent outside production', () => {
      expect(validateEnv({ ...base, [name]: '' })).toHaveProperty(name, undefined);
    });

    it.each([
      'https://private.example.test/',
      'https://private.example.test/path',
      'ftp://private.example.test',
      'invalid-origin',
      'https://notas.example.test, https://private.example.test/path',
    ])('rejects %p with the key and format, without echoing the value', value => {
      const parse = () =>
        validateEnv({ ...base, ALLOWED_ORIGINS: 'https://notas.example.test', [name]: value });
      expect(parse).toThrow(
        `${name} must be a list of http(s) origins such as https://example.com without a path or trailing slash`
      );
      expect(parse).not.toThrow(value);
    });
  });

  describe('the origin of the iPhone app', () => {
    const value = 'https://notas.example.test, capacitor://localhost';

    it('is accepted in ALLOWED_ORIGINS', () => {
      expect(validateEnv({ ...base, ALLOWED_ORIGINS: value }).ALLOWED_ORIGINS).toBe(value);
    });

    // De estas dos salen los enlaces de los correos y de los avisos: tienen que abrirse en un navegador.
    it.each(['FRONTEND_URL', 'APP_URL'])('is rejected in %s', name => {
      expect(() => validateEnv({ ...base, [name]: value })).toThrow(`${name} must be a list`);
    });

    it.each(['capacitor://localhost/', 'capacitor://otra.example.test', 'ionic://localhost'])(
      'does not open the door to %p',
      other => {
        expect(() => validateEnv({ ...base, ALLOWED_ORIGINS: other })).toThrow(
          'ALLOWED_ORIGINS must be a list'
        );
      }
    );
  });

  it.each([undefined, ''])('refuses to start in production with ALLOWED_ORIGINS=%p', value => {
    expect(() =>
      validateEnv({
        ...base,
        NODE_ENV: 'production',
        API_URL: 'https://notas.example.test/api',
        ALLOWED_ORIGINS: value,
      })
    ).toThrow('ALLOWED_ORIGINS is required in production');
  });

  it('accepts the local https origin used by compose in production', () => {
    expect(
      validateEnv({
        ...base,
        NODE_ENV: 'production',
        API_URL: 'https://localhost:18443',
        ALLOWED_ORIGINS: 'https://localhost:18443',
      }).ALLOWED_ORIGINS
    ).toBe('https://localhost:18443');
  });
});

describe('startupWarnings (K-50)', () => {
  it('warns when the backend runs in development', () => {
    const warnings = startupWarnings({ NODE_ENV: 'development' });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('NODE_ENV=development');
  });

  it('says nothing in production or in the tests', () => {
    expect(startupWarnings({ NODE_ENV: 'production' })).toEqual([]);
    expect(startupWarnings({ NODE_ENV: 'test' })).toEqual([]);
  });
});
