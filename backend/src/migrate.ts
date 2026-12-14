// Ejecutor de migraciones (spec A 3.1). En el contenedor, `node dist/migrate.js` (servicio
// migrate de compose); en desarrollo, `npm run migrate`. Con `manifest --write` o
// `manifest --check` genera o comprueba backend/migrations/baseline-manifest.json.
import './config/loadEnv';
import fs from 'fs';
import path from 'path';
import { buildClientConfig } from './config/dbConfig';
import { describeMigrationFailure, runMigrations } from './migrator/runner';
import { buildBaselineManifest } from './migrator/baselineManifest';
import { SchemaManifest, diffManifests, serializeManifest } from './migrator/manifest';

export const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');
export const MANIFEST_PATH = path.join(MIGRATIONS_DIR, 'baseline-manifest.json');

// Las líneas llegan de aquí y del ejecutor: nombres de fichero, versiones, objetos del esquema y
// categorías de error (describeMigrationFailure), nunca el mensaje de un error de pg.
const log = (line: string) => console.log(`[migrate] ${line}`);

async function main(args: string[]): Promise<number> {
  const connection = buildClientConfig();

  if (args[0] === 'manifest') {
    const manifest = await buildBaselineManifest(connection, MIGRATIONS_DIR, log);
    if (args[1] === '--write') {
      fs.writeFileSync(MANIFEST_PATH, serializeManifest(manifest));
      log(`Escrito ${path.relative(process.cwd(), MANIFEST_PATH)}`);
      return 0;
    }
    if (args[1] === '--check') {
      const saved: SchemaManifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
      const differences = diffManifests(manifest, saved);
      if (differences.length > 0) {
        log(`baseline-manifest.json no coincide con 000 a 003:\n  ${differences.join('\n  ')}`);
        return 1;
      }
      log('baseline-manifest.json coincide con 000 a 003 aplicadas en limpio');
      return 0;
    }
    log('Uso: migrate manifest --write | --check');
    return 2;
  }

  const result = await runMigrations({
    connection,
    migrationsDir: MIGRATIONS_DIR,
    manifestPath: MANIFEST_PATH,
    log,
  });
  log(`Listo (${result.mode}); nuevas: ${result.applied.join(', ') || 'ninguna'}`);
  return 0;
}

main(process.argv.slice(2))
  .then(code => process.exit(code))
  .catch(error => {
    console.error(`[migrate] ${describeMigrationFailure(error)}`);
    process.exit(1);
  });
