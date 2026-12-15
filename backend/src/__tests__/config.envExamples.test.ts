/**
 * Los ficheros de ejemplo tienen todas las variables que se usan y ninguna más (K-52, K-88).
 */
import fs from 'fs';
import path from 'path';
import { ENV_KEYS } from '../config/env';

const ROOT = path.join(__dirname, '..', '..', '..');
const SRC = path.join(__dirname, '..');

/** Claves de un fichero de ejemplo: las líneas `CLAVE=valor`, en orden alfabético. */
function exampleKeys(file: string): string[] {
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .map(line => /^([A-Z][A-Z0-9_]*)=/.exec(line)?.[1])
    .filter((key): key is string => key !== undefined)
    .sort();
}

/** Ficheros .ts del código del backend, sin los tests. */
function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' ? [] : sourceFiles(full);
    }
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

const sortedUnique = (keys: string[]) => [...new Set(keys)].sort();

describe('env examples', () => {
  it('backend/.env.example lists exactly the variables the backend reads', () => {
    const read = sourceFiles(SRC).flatMap(file =>
      [...fs.readFileSync(file, 'utf8').matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)].map(m => m[1])
    );
    expect(exampleKeys(path.join(ROOT, 'backend', '.env.example'))).toEqual(
      sortedUnique([...ENV_KEYS, ...read])
    );
  });

  it('.env.docker.example lists exactly the variables docker-compose.yml takes', () => {
    const compose = fs.readFileSync(path.join(ROOT, 'docker-compose.yml'), 'utf8');
    const used = [...compose.matchAll(/\$\{([A-Z][A-Z0-9_]*)/g)].map(m => m[1]);
    expect(exampleKeys(path.join(ROOT, '.env.docker.example'))).toEqual(sortedUnique(used));
  });
});
