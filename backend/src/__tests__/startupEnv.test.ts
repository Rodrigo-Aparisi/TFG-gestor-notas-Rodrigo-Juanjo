import { spawnSync } from 'child_process';
import path from 'path';

// Arranca index.ts de verdad: si algo que se importa arriba carga la base, su error sale entero por
// stderr, con el valor de la variable, antes de que main() pueda quedarse solo con el nombre.
it('un entorno malo se cuenta con los nombres de las variables, nunca con sus valores', () => {
  const run = spawnSync(
    process.execPath,
    ['-r', 'ts-node/register/transpile-only', path.join(__dirname, '../index.ts')],
    {
      cwd: path.join(__dirname, '../..'),
      encoding: 'utf8',
      timeout: 50_000,
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'production',
        JWT_SECRET: 'x'.repeat(32),
        DB_HOST: 'localhost',
        DB_USER: 'u',
        DB_PASSWORD: 'p',
        DB_NAME: 'n',
        DB_SSL: 'true',
        DB_SSL_CA: 'valor-secreto-mal-puesto',
      },
    }
  );
  const output = run.stdout + run.stderr;
  expect(run.status).toBe(1);
  expect(output).toMatch(/Configuración de entorno inválida: .*DB_SSL_CA/);
  expect(output).not.toContain('valor-secreto-mal-puesto');
}, 60_000);
