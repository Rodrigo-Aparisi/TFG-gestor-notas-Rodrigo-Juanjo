import fs from 'fs';
import { convertHistorical } from '../attachments/canonicalBackfill';
import { AttachmentRepository } from '../attachments/repository';
import { Pool } from 'pg';
import { buildClientConfig } from '../config/dbConfig';
import { getUploadsDir } from '../config/uploads';
import { readBudget } from '../attachments/budget';
import { runBackfill } from '../attachments/backfill';
import { decisionsArgument, readDecisions } from '../attachments/decisions';
export function historicalOrigins(env: NodeJS.ProcessEnv): string[] {
  return [
    ...new Set(
      [env.API_URL, env.APP_URL, env.APP_URL_2]
        .filter((v): v is string => Boolean(v))
        .map(v => {
          const u = new URL(v);
          if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) {
            throw new Error('configuracion');
          }
          return u.origin;
        })
    ),
  ];
}
if (require.main === module) {
  void (async () => {
    let pool: Pool | undefined;
    let failed = false;
    try {
      pool = new Pool(buildClientConfig());
      pool.on('error', () => {
        failed = true;
      });
      if (process.env.B_ATTACHMENTS_CUTOVER !== 'writes-stopped') {
        throw new Error('corte_no_confirmado');
      }
      const decisions = await readDecisions(decisionsArgument(process.argv.slice(2)));
      await runBackfill(
        pool,
        getUploadsDir(),
        historicalOrigins(process.env),
        readBudget(process.env),
        () => new Date(),
        async () => {},
        decisions
      );
      await convertHistorical(
        new AttachmentRepository(
          pool,
          process.env,
          () => new Date(),
          async () => {
            const s = await fs.promises.statfs(getUploadsDir(), { bigint: true });
            return s.bavail * s.bsize;
          }
        ),
        getUploadsDir()
      );

      if (failed) {
        throw new Error('base_no_disponible');
      }
      console.info('relleno_completado');
    } catch {
      console.error('relleno_bloqueado');
      process.exitCode = 2;
    } finally {
      await pool?.end();
    }
  })();
}
