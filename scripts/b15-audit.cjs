'use strict';
const fs = require('node:fs/promises'),
  { pool } = require('./dist/database');
(async () => {
  try {
    if (process.env.DB_NAME !== 'olympus_e2e') throw Error('destino_no_sintetico');
    const row = (
      await pool.query(`SELECT
 (SELECT count(*) FROM users WHERE username LIKE 'e2e_%')::int cuentas,
 (SELECT count(*) FROM attachment_reservations WHERE state IN ('held','reclaiming'))::int reservas,
 (SELECT count(*) FROM file_deletion_jobs WHERE state<>'done')::int trabajos,
 (SELECT count(*) FROM attachments a JOIN attachment_scopes s ON s.id=a.scope_id WHERE s.user_id IS NULL AND s.group_id IS NULL AND a.state<>'deleted')::int adjuntos`)
    ).rows[0];
    let bytes = 0;
    const rows = (await pool.query("SELECT object_key FROM attachments WHERE state='deleted'"))
      .rows;
    for (const a of rows)
      for (const p of [
        'objects/' + a.object_key,
        'tmp/' + a.object_key + '.input',
        'tmp/' + a.object_key + '.output',
      ]) {
        try {
          const s = await fs.stat(process.env.UPLOADS_DIR + '/' + p);
          bytes += s.size;
        } catch (e) {
          if (e.code !== 'ENOENT') throw e;
        }
      }
    process.stdout.write(JSON.stringify({ ...row, bytes }) + '\n');
    if (Object.values(row).some(n => n !== 0) || bytes !== 0) process.exitCode = 1;
  } catch {
    process.stderr.write('limpieza_incompleta\n');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
