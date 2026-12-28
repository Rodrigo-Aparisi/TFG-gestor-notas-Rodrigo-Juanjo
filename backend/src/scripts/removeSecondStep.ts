import { Pool } from 'pg';
import { buildClientConfig } from '../config/dbConfig';
import { removeSecondStep } from '../secondStep/service';

// Uso, en el servidor: node dist/scripts/removeSecondStep.js correo@de.la.cuenta
if (require.main === module) {
  void (async () => {
    let db: Pool | undefined;
    try {
      const email = process.argv[2];
      if (!email) {
        throw new Error('falta_correo');
      }
      db = new Pool(buildClientConfig());
      const removed = await removeSecondStep(db, email);
      process.stdout.write(removed ? 'segundo_paso_quitado\n' : 'no_lo_tenia_encendido\n');
      process.exitCode = removed ? 0 : 1;
    } catch {
      process.stderr.write('no_se_ha_podido_quitar\n');
      process.exitCode = 2;
    } finally {
      await db?.end();
    }
    // El servicio importado abre su propia conexión a la base: sin esto el proceso no termina.
    process.exit();
  })();
}
