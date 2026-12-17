import fs from 'fs/promises';
import { createHash } from 'crypto';
import { storageFixture, storageEnv } from '../helpers/storageFixture';
import { synthetic } from '../helpers/syntheticImages';
import { convertHistorical } from '../../attachments/canonicalBackfill';
import { registryMetrics } from '../../attachments/metrics';
let f: Awaited<ReturnType<typeof storageFixture>>;
beforeEach(async () => {
  f = await storageFixture();
});
afterEach(async () => {
  await f.close();
});
async function historical() {
  const b = await synthetic('jpeg');
  await fs.mkdir(f.root + '/note-images');
  await fs.writeFile(f.root + '/note-images/synthetic.jpg', b);
  const inv = (
    await f.db.pool.query(
      `INSERT INTO attachment_inventory(physical_id,paths,bytes,fingerprint,category,phase,updated_at)
 VALUES('synthetic:1',ARRAY['note-images/synthetic.jpg'],$1,$2,'regular','associated',$3) RETURNING id`,
      [b.length, createHash('sha256').update(b).digest('hex'), f.now()]
    )
  ).rows[0].id;
  const a = (
    await f.db.pool.query(
      `INSERT INTO attachments(inventory_id,scope_id,uploader_id,bytes,state,created_at,updated_at)
 VALUES($1,$2,$3,$4,'pending',$5,$5) RETURNING *`,
      [inv, f.personal, f.ids.Owner, b.length, f.now()]
    )
  ).rows[0];
  await f.db.pool.query('INSERT INTO note_attachments VALUES($1,$2,1)', [f.note, a.id]);
  return { a, b };
}
it('convierte, activa y conserva original e inventario físico', async () => {
  const { a, b } = await historical();
  await convertHistorical(f.repo, f.root, async () => {}, storageEnv);
  const row = (await f.db.pool.query('SELECT * FROM attachments WHERE id=$1', [a.id])).rows[0];
  expect(row.state).toBe('active');
  expect(row.canonical_ready).toBe(true);
  expect(await fs.readFile(f.root + '/note-images/synthetic.jpg')).toEqual(b);
  expect(
    (await f.db.pool.query('SELECT original_bytes FROM attachment_storage_usage')).rows[0]
      .original_bytes
  ).toBe(String(b.length));
});
it('repetir conversión no cambia clave ni duplica reservas', async () => {
  const { a } = await historical();
  await convertHistorical(f.repo, f.root, async () => {}, storageEnv);
  await convertHistorical(f.repo, f.root, async () => {}, storageEnv);
  expect(
    (await f.db.pool.query('SELECT object_key FROM attachments WHERE id=$1', [a.id])).rows[0]
      .object_key
  ).toBe(a.object_key);
  expect(
    (
      await f.db.pool.query(
        'SELECT count(*) n FROM attachment_reservations WHERE attachment_id=$1',
        [a.id]
      )
    ).rows[0].n
  ).toBe('1');
});
it('original cambiado bloquea sin publicarlo ni borrarlo', async () => {
  const { a } = await historical();
  await fs.writeFile(f.root + '/note-images/synthetic.jpg', await synthetic('png'));
  await expect(convertHistorical(f.repo, f.root, async () => {}, storageEnv)).rejects.toThrow(
    'historico_cambiado'
  );
  expect(
    (await f.db.pool.query('SELECT canonical_ready FROM attachments WHERE id=$1', [a.id])).rows[0]
      .canonical_ready
  ).toBe(false);
});
it('la conversión histórica no borra cuentas por encima de cuota', async () => {
  const { a } = await historical();
  await f.db.pool.query(
    `INSERT INTO attachments(scope_id,bytes,state,created_at,updated_at) VALUES($1,262144000,'quarantine',$2,$2)`,
    [f.personal, f.now()]
  );
  await convertHistorical(f.repo, f.root, async () => {}, storageEnv);
  expect(
    (await f.db.pool.query('SELECT state FROM attachments WHERE id=$1', [a.id])).rows[0].state
  ).toBe('active');
  await expect(f.repo.reserve(f.ids.Owner, { kind: 'personal' })).rejects.toMatchObject({
    code: 'ATTACHMENT_QUOTA',
  });
});
it('métricas consultan reservas y trabajos reales', async () => {
  await f.repo.reserve(f.ids.Owner, f.personalTarget);
  const c = await f.db.pool.connect();
  try {
    const m = await registryMetrics(c, f.root, new Set(), () => {}, f.now());
    expect(m.adjuntos_reservas_vigentes).toBe(1);
    expect(m.adjuntos_trabajos_pendientes).toBe(0);
  } finally {
    c.release();
  }
});
it('deadline interrumpe lecturas y hashes aun con muchos activos', async () => {
  for (let i = 0; i < 130; i++) {
    await f.object(f.personal);
  }
  let ticks = 0;
  const guard = () => {
    if (++ticks > 20) {
      throw new Error('limite');
    }
  };
  const c = await f.db.pool.connect();
  try {
    await expect(registryMetrics(c, f.root, new Set(), guard)).rejects.toThrow('limite');
    expect(ticks).toBeLessThan(30);
  } finally {
    c.release();
  }
});
