import './preflightB';
import fs from 'fs';
import path from 'path';
import { Client } from 'pg';
import { buildClientConfig } from '../config/dbConfig';
import { getUploadsDir } from '../config/uploads';
import { readBudget } from '../attachments/budget';
import { readDecisions, decisionsArgument } from '../attachments/decisions';
import { historicalOrigins } from './backfillAttachments';
import { loadMigrations } from '../migrator/runner';
import { runPreflight, inspectPreflight } from './preflightB';
if (require.main === module) {
  void runPreflight(async () => {
    const dir = path.resolve(__dirname, '../../migrations');
    const decisionsFile = decisionsArgument(process.argv.slice(2));
    if (!decisionsFile) {
      throw new Error('decisiones_requeridas');
    }
    const decisions = await readDecisions(decisionsFile);
    return inspectPreflight(
      new Client({
        ...buildClientConfig(),
        connectionTimeoutMillis: 2000,
        statement_timeout: 3000,
        query_timeout: 4000,
      }),
      JSON.parse(fs.readFileSync(path.join(dir, 'baseline-manifest.json'), 'utf8')),
      loadMigrations(dir),
      historicalOrigins(process.env),
      { root: getUploadsDir(), budget: readBudget(process.env), decisions },
      'posterior'
    );
  }).then(
    code => {
      process.exitCode = code;
    },
    () => {
      process.stderr.write('verificacion_incompleta\n');
      process.exitCode = 2;
    }
  );
}
