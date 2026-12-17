import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { fork } from 'child_process';
import { once } from 'events';
import { createTestDb, TestDb } from '../helpers/testDb';
import { runBackfill, linkAttachment } from '../../attachments/backfill';
import { synthetic } from '../helpers/syntheticImages';
import { Decision, objectDecisionId } from '../../attachments/decisions';
let db: TestDb, root: string, user: string, note: string;
const policy = { maxBytes: 1000000000, reserveBytes: 0, backupSameDevice: false, backupDbBytes: 0 };
const clock = () => new Date(1000);
const run = () => runBackfill(db.pool, root, [], policy, clock);
beforeEach(async () => {
  db = await createTestDb();
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'b10-pg-'));
  await fs.mkdir(path.join(root, 'note-images'));
  await fs.writeFile(path.join(root, 'note-images', 'a.png'), await synthetic('png'));
  user = (
    await db.pool.query(
      "INSERT INTO users(username,email,password) VALUES('Ana','ana@example.test','hash') RETURNING id"
    )
  ).rows[0].id;
  note = (
    await db.pool.query(
      "INSERT INTO notes(user_id,title,images) VALUES($1,'sintética',ARRAY['/note-images/a.png']) RETURNING id",
      [user]
    )
  ).rows[0].id;
});
afterEach(async () => {
  await db.drop();
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(root + '.decisiones.json', { force: true });
});
it.each(['discovered', 'inspected', 'registered', 'associated', 'quarantined'])(
  'mata el programa después de %s y lo reanuda',
  async phase => {
    const args: string[] = [];
    if (phase === 'quarantined') {
      await fs.writeFile(path.join(root, 'note-images', 'a.png'), 'corrupto');
      await fs.writeFile(
        root + '.decisiones.json',
        JSON.stringify({
          version: 1,
          decisiones: [{ tipo: 'referencia', id: 'notas:' + note + ':0', accion: 'cuarentena' }],
        })
      );
      args.push('--decisiones', root + '.decisiones.json');
    }
    const child = fork(path.resolve('src/__tests__/helpers/backfillChild.ts'), args, {
      execArgv: ['-r', 'ts-node/register'],
      silent: true,
      env: {
        ...process.env,
        DB_NAME: db.name,
        UPLOADS_DIR: root,
        B10_STOP: phase,
        ATTACHMENTS_BUDGET_BYTES: '1000000000',
        ATTACHMENTS_FREE_RESERVE_BYTES: '0',
        ATTACHMENTS_BACKUP_SAME_DEVICE: 'false',
      },
    });
    child.stdout?.resume();
    child.stderr?.resume();
    const exited = once(child, 'exit');
    const timer = setTimeout(() => child.kill('SIGKILL'), 15000);
    try {
      const message = await Promise.race([
        once(child, 'message'),
        exited.then(() => {
          throw new Error('proceso_terminado');
        }),
      ]);
      expect(message[0]).toEqual({ phase });
      child.kill('SIGKILL');
      await exited;
      expect((await db.pool.query('SELECT phase FROM attachment_inventory')).rows[0].phase).toBe(
        phase
      );
      await run();
      await run();
      if (phase === 'quarantined') {
        expect(
          (await db.pool.query('SELECT reason FROM attachment_quarantine_decisions')).rows
        ).toEqual([{ reason: 'decision_operador' }]);
      }
      const a = (await db.pool.query('SELECT * FROM attachments')).rows;
      expect(a).toHaveLength(1);
      expect(a[0].canonical_ready).toBe(false);
      expect(a[0].state).toBe(phase === 'quarantined' ? 'quarantine' : 'pending');
      expect((await db.pool.query('SELECT count(*)::int n FROM note_attachments')).rows[0].n).toBe(
        phase === 'quarantined' ? 0 : 1
      );
    } finally {
      clearTimeout(timer);
      child.kill('SIGKILL');
    }
  }
);
it('dos programas serializan y cuentan el objeto una sola vez', async () => {
  await Promise.all([run(), run()]);
  expect((await db.pool.query('SELECT * FROM attachments')).rowCount).toBe(1);
  expect((await db.pool.query('SELECT bytes FROM attachment_scope_usage')).rows[0].bytes).toBe(
    (await db.pool.query('SELECT bytes FROM attachments')).rows[0].bytes
  );
});
it('deduplica referencias y conserva el orden entre objetos y notas', async () => {
  await fs.writeFile(path.join(root, 'note-images', 'b.png'), await synthetic('png'));
  await db.pool.query(
    "UPDATE notes SET images=ARRAY['/note-images/b.png','/note-images/a.png','/note-images/b.png'] WHERE id=$1",
    [note]
  );
  await db.pool.query(
    "INSERT INTO notes(user_id,title,images) VALUES($1,'otra',ARRAY['/note-images/a.png'])",
    [user]
  );
  await run();
  expect((await db.pool.query('SELECT * FROM attachments')).rowCount).toBe(2);
  expect((await db.pool.query('SELECT * FROM note_attachments')).rowCount).toBe(3);
  const rows = (
    await db.pool.query(
      'SELECT i.paths,l.position FROM note_attachments l JOIN attachments a ON a.id=l.attachment_id JOIN attachment_inventory i ON i.id=a.inventory_id WHERE note_id=$1 ORDER BY l.position',
      [note]
    )
  ).rows;
  expect(rows.map(r => r.paths[0])).toEqual(['note-images/b.png', 'note-images/a.png']);
  const a = (await db.pool.query('SELECT id FROM attachments LIMIT 1')).rows[0].id;
  const group = (
    await db.pool.query("INSERT INTO user_groups(name,owner_id) VALUES('grupo',$1) RETURNING id", [
      user,
    ])
  ).rows[0].id;
  const groupNote = (
    await db.pool.query(
      "INSERT INTO group_notes(group_id,user_id,title) VALUES($1,$2,'grupo') RETURNING id",
      [group, user]
    )
  ).rows[0].id;
  await expect(linkAttachment(db.pool, 'grupos', groupNote, a, 0)).rejects.toMatchObject({
    code: '23514',
  });
  await linkAttachment(db.pool, 'perfiles', user, a, 0);
  expect((await db.pool.query('SELECT * FROM profile_attachments')).rowCount).toBe(1);
  const groupScope = (
    await db.pool.query(
      "INSERT INTO attachment_scopes(kind,group_id) VALUES('group',$1) RETURNING id",
      [group]
    )
  ).rows[0].id;
  const groupAttachment = (
    await db.pool.query(
      "INSERT INTO attachments(scope_id,uploader_id,bytes,state,created_at,updated_at) VALUES($1,$2,123,'pending',$3,$3) RETURNING id",
      [groupScope, user, clock()]
    )
  ).rows[0].id;
  const personalBefore = (
    await db.pool.query("SELECT bytes FROM attachment_scope_usage WHERE kind='personal'")
  ).rows[0].bytes;
  await linkAttachment(db.pool, 'grupos', groupNote, groupAttachment, 0);
  expect(
    (await db.pool.query("SELECT bytes FROM attachment_scope_usage WHERE kind='group'")).rows[0]
      .bytes
  ).toBe('123');
  expect(
    (await db.pool.query("SELECT bytes FROM attachment_scope_usage WHERE kind='personal'")).rows[0]
      .bytes
  ).toBe(personalBefore);
  await expect(linkAttachment(db.pool, 'notas', note, a, 10)).rejects.toMatchObject({
    code: '23514',
  });
});
it('cruce de cuenta y asociación ajena no se autorizan', async () => {
  const other = (
    await db.pool.query(
      "INSERT INTO users(username,email,password) VALUES('Otra','otra@example.test','x') RETURNING id"
    )
  ).rows[0].id;
  await db.pool.query(
    "INSERT INTO notes(user_id,title,images) VALUES($1,'otra',ARRAY['/note-images/a.png'])",
    [other]
  );
  await run();
  expect((await db.pool.query('SELECT state FROM attachments')).rows).toEqual([
    { state: 'quarantine' },
  ]);
  expect((await db.pool.query('SELECT * FROM note_attachments')).rowCount).toBe(0);
  const scope = (
    await db.pool.query(
      "INSERT INTO attachment_scopes(kind,user_id) VALUES('personal',$1) RETURNING id",
      [user]
    )
  ).rows[0].id;
  const a = (
    await db.pool.query(
      "INSERT INTO attachments(scope_id,state,created_at,updated_at) VALUES($1,'pending',$2,$2) RETURNING id",
      [scope, clock()]
    )
  ).rows[0].id;
  const otherNote = (await db.pool.query('SELECT id FROM notes WHERE user_id=$1', [other])).rows[0]
    .id;
  await expect(linkAttachment(db.pool, 'notas', otherNote, a, 0)).rejects.toMatchObject({
    code: '23514',
  });
  await linkAttachment(db.pool, 'notas', note, a, 0);
  await expect(
    db.pool.query('UPDATE notes SET user_id=$1 WHERE id=$2', [other, note])
  ).rejects.toMatchObject({ code: '23514' });
});
it('asociar frente a borrado pendiente nunca resucita un objeto', async () => {
  await run();
  const id = (await db.pool.query('SELECT id FROM attachments')).rows[0].id;
  const other = (
    await db.pool.query("INSERT INTO notes(user_id,title) VALUES($1,'otra') RETURNING id", [user])
  ).rows[0].id;
  const c = await db.pool.connect();
  await c.query('BEGIN');
  await c.query('SELECT * FROM attachment_budget FOR UPDATE');
  await c.query("UPDATE attachments SET state='deletion_pending' WHERE id=$1", [id]);
  const pending = linkAttachment(db.pool, 'notas', other, id, 0);
  await c.query('COMMIT');
  c.release();
  await expect(pending).rejects.toMatchObject({ code: '23514' });
  expect((await db.pool.query('SELECT state FROM attachments')).rows[0].state).toBe(
    'deletion_pending'
  );
});
it('capacidad insuficiente bloquea sin filas y cuotas no multiplican papelera', async () => {
  await expect(runBackfill(db.pool, root, [], { ...policy, maxBytes: 1 }, clock)).rejects.toThrow(
    'capacidad'
  );
  expect((await db.pool.query('SELECT * FROM attachment_inventory')).rowCount).toBe(0);
  await db.pool.query('UPDATE notes SET is_deleted=true,deleted_at=$1 WHERE id=$2', [
    clock(),
    note,
  ]);
  await run();
  expect(
    Number((await db.pool.query('SELECT bytes FROM attachment_scope_usage')).rows[0].bytes)
  ).toBeGreaterThan(0);
  expect((await db.pool.query('SELECT updated_at FROM attachments')).rows[0].updated_at).toEqual(
    clock()
  );
  await db.pool.query('UPDATE attachments SET bytes=262144001');
  expect(
    Number((await db.pool.query('SELECT bytes FROM attachment_scope_usage')).rows[0].bytes)
  ).toBe(262144001);
  await db.pool.query("UPDATE attachments SET state='deletion_pending'");
  expect(
    Number((await db.pool.query('SELECT bytes FROM attachment_scope_usage')).rows[0].bytes)
  ).toBe(262144001);
});
it('archivo cambiado o desaparecido invalida asociaciones sin liberar los originales', async () => {
  await run();
  const before = (await db.pool.query('SELECT * FROM attachment_inventory')).rows;
  await fs.writeFile(path.join(root, 'note-images', 'a.png'), 'cambiado');
  await expect(run()).rejects.toThrow('inventario_cambiado');
  expect((await db.pool.query('SELECT * FROM attachment_inventory')).rows).toEqual(before);
  expect(
    (await db.pool.query('SELECT state,canonical_ready FROM attachments')).rows[0]
  ).toMatchObject({ state: 'pending', canonical_ready: false });
  expect((await db.pool.query('SELECT * FROM note_attachments')).rowCount).toBe(1);
  await fs.unlink(path.join(root, 'note-images', 'a.png'));
  await expect(run()).rejects.toThrow('inventario_cambiado');
  expect(
    Number(
      (await db.pool.query('SELECT original_bytes FROM attachment_physical_usage')).rows[0]
        .original_bytes
    )
  ).toBeGreaterThan(0);
});
it('un cambio de identidad física falla antes de modificar ninguna fila', async () => {
  await run();
  const before = (await db.pool.query('SELECT * FROM attachment_inventory ORDER BY id')).rows;
  const alternate = path.join(root, 'alternate');
  await fs.mkdir(alternate);
  await fs.mkdir(path.join(alternate, 'note-images'));
  await fs.copyFile(
    path.join(root, 'note-images', 'a.png'),
    path.join(alternate, 'note-images', 'a.png')
  );
  await expect(runBackfill(db.pool, alternate, [], policy, clock)).rejects.toThrow(
    'inventario_cambiado'
  );
  expect((await db.pool.query('SELECT * FROM attachment_inventory ORDER BY id')).rows).toEqual(
    before
  );
  expect((await db.pool.query('SELECT state FROM attachments')).rows).toEqual([
    { state: 'pending' },
  ]);
});
it('omite borrado pendiente con razón contada y no atasca la siguiente ejecución', async () => {
  await fs.writeFile(path.join(root, 'note-images', 'a.png'), 'corrupto');
  await run();
  await db.pool.query("UPDATE attachments SET state='deletion_pending'");
  expect(await run()).toMatchObject({ omitidos_borrado_en_curso: 1 });
  expect(await run()).toMatchObject({ omitidos_borrado_en_curso: 1 });
  expect((await db.pool.query('SELECT skip_reason FROM attachment_inventory')).rows).toEqual([
    { skip_reason: 'borrado_en_curso' },
  ]);
  expect((await db.pool.query('SELECT state FROM attachments')).rows).toEqual([
    { state: 'deletion_pending' },
  ]);
});
it.each(['referencia', 'objeto'] as const)(
  'aplica cuarentena explícita por %s una sola vez',
  async tipo => {
    await fs.writeFile(path.join(root, 'note-images', 'a.png'), 'corrupto');
    await run();
    const row = (await db.pool.query('SELECT * FROM attachment_inventory')).rows[0];
    const id =
      tipo === 'referencia'
        ? 'notas:' + note + ':0'
        : objectDecisionId({
            physicalId: row.physical_id,
            paths: row.paths,
            bytes: Number(row.bytes),
            fingerprint: row.fingerprint,
            category: row.category,
          });
    const decisions: Decision[] = [{ tipo, id, accion: 'cuarentena' }];
    const result = await runBackfill(db.pool, root, [], policy, clock, async () => {}, decisions);
    expect(result.transiciones_decision_operador).toBe(1);
    expect((await db.pool.query('SELECT reason FROM attachment_inventory')).rows).toEqual([
      { reason: 'decision_operador' },
    ]);
    expect((await db.pool.query('SELECT state,canonical_ready FROM attachments')).rows).toEqual([
      { state: 'quarantine', canonical_ready: false },
    ]);
    expect(
      (await db.pool.query('SELECT applied_at FROM attachment_quarantine_decisions')).rows
    ).toEqual([{ applied_at: clock() }]);
    expect((await run()).transiciones_decision_operador).toBe(0);
    expect((await db.pool.query('SELECT * FROM attachment_quarantine_decisions')).rowCount).toBe(1);
    expect((await db.pool.query('SELECT * FROM note_attachments')).rowCount).toBe(0);
  }
);
it('una referencia decidida no aprueba las otras del mismo objeto', async () => {
  const second = (
    await db.pool.query(
      "INSERT INTO notes(user_id,title,images) VALUES($1,'otra',ARRAY['/note-images/a.png']) RETURNING id",
      [user]
    )
  ).rows[0].id;
  const first: Decision = { tipo: 'referencia', id: 'notas:' + note + ':0', accion: 'cuarentena' };
  await runBackfill(db.pool, root, [], policy, clock, async () => {}, [first]);
  expect((await db.pool.query('SELECT reason FROM attachment_inventory')).rows).toEqual([
    { reason: 'decision_parcial' },
  ]);
  expect((await db.pool.query('SELECT * FROM note_attachments')).rowCount).toBe(0);
  const result = await runBackfill(db.pool, root, [], policy, clock, async () => {}, [
    { tipo: 'referencia', id: 'notas:' + second + ':0', accion: 'cuarentena' },
  ]);
  expect(result.transiciones_decision_operador).toBe(1);
  expect((await db.pool.query('SELECT reason FROM attachment_inventory')).rows).toEqual([
    { reason: 'decision_operador' },
  ]);
  expect((await db.pool.query('SELECT * FROM attachment_quarantine_decisions')).rowCount).toBe(2);
});
