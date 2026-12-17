import { Pool } from 'pg';
import { buildClientConfig } from '../../config/dbConfig';
import { runBackfill } from '../../attachments/backfill';
import { readBudget } from '../../attachments/budget';
import { decisionsArgument, readDecisions } from '../../attachments/decisions';
const pool = new Pool(buildClientConfig());
void (async () =>
  runBackfill(
    pool,
    process.env.UPLOADS_DIR!,
    [],
    readBudget(process.env),
    () => new Date(1000),
    async phase => {
      if (phase === process.env.B10_STOP) {
        process.send?.({ phase });
        process.kill(process.pid, 'SIGSTOP');
      }
    },
    await readDecisions(decisionsArgument(process.argv.slice(2)))
  ))()
  .then(() => pool.end())
  .catch(async () => {
    await pool.end();
    process.exitCode = 2;
  });
