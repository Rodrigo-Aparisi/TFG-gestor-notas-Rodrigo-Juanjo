import { fork } from 'child_process';
import path from 'path';
import fs from 'fs/promises';
import { storageFixture, storageEnv } from '../helpers/storageFixture';
import { runDeletionBatch } from '../../attachments/worker';
let f: Awaited<ReturnType<typeof storageFixture>>;
beforeEach(async () => {
  f = await storageFixture();
});
afterEach(async () => {
  await f.close();
});
async function killAt(
  mode: 'upload' | 'delete',
  stage: string,
  a: { id: string; object_key: string }
) {
  const child = fork(path.join(__dirname, '../helpers/storageCrashChild.ts'), [], {
    execArgv: ['-r', 'ts-node/register/transpile-only'],
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    env: { PATH: process.env.PATH, TS_NODE_PROJECT: path.resolve('tsconfig.json') },
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('checkpoint_no_alcanzado'));
    }, 15000);
    child.once('error', e => {
      clearTimeout(timer);
      reject(e);
    });
    let reached = false;
    child.on('message', message => {
      if ((message as { stage: string }).stage === stage) {
        reached = true;
        child.kill('SIGKILL');
      }
    });
    child.once('exit', (_code, signal) => {
      clearTimeout(timer);
      if (reached && signal === 'SIGKILL') {
        resolve();
      } else {
        reject(new Error('hijo_terminado_antes'));
      }
    });
    child.send({
      mode,
      stage,
      a,
      root: f.root,
      connection: f.db.connection,
      env: storageEnv,
      now: f.now().toISOString(),
    });
  });
}
it.each(['reserved', 'input', 'output', 'moved', 'confirmed'])(
  'SIGKILL en subida %s conserva contabilidad',
  async stage => {
    const a = await f.repo.reserve(f.ids.Owner, f.personalTarget);
    await killAt('upload', stage, a);
    const row = (await f.db.pool.query('SELECT state FROM attachments WHERE id=$1', [a.id]))
      .rows[0];
    expect(row.state).toBe(stage === 'confirmed' ? 'pending' : 'reserved');
    const r = (
      await f.db.pool.query(
        'SELECT physical_bytes FROM attachment_reservations WHERE attachment_id=$1',
        [a.id]
      )
    ).rows[0];
    expect(r.physical_bytes).toBe(stage === 'confirmed' ? '0' : '20971520');
    f.advance(stage === 'confirmed' ? 86400000 : 61000);
    await runDeletionBatch(f.repo, f.root);
    expect(
      (await f.db.pool.query('SELECT state FROM attachments WHERE id=$1', [a.id])).rows[0].state
    ).toBe('deleted');
    expect((await fs.readdir(f.root + '/objects')).includes(a.object_key)).toBe(false);
    expect(await fs.readdir(f.root + '/tmp')).toEqual([]);
  }
);
it.each(['claimed', 'before_unlink', 'after_unlink', 'confirmed'])(
  'SIGKILL del worker %s es idempotente',
  async stage => {
    await f.repo.add(f.ids.Owner, f.personalTarget, f.pending.id);
    await f.repo.remove(f.ids.Owner, f.personalTarget, f.pending.id);
    await killAt('delete', stage, { id: f.pending.id, object_key: f.pending.key });
    f.advance(31000);
    await runDeletionBatch(f.repo, f.root);
    expect(
      (
        await f.db.pool.query('SELECT state FROM file_deletion_jobs WHERE attachment_id=$1', [
          f.pending.id,
        ])
      ).rows[0].state
    ).toBe('done');
    expect(
      (await f.db.pool.query('SELECT state FROM attachments WHERE id=$1', [f.pending.id])).rows[0]
        .state
    ).toBe('deleted');
    await expect(f.repo.add(f.ids.Owner, f.personalTarget, f.pending.id)).rejects.toMatchObject({
      code: 'ATTACHMENT_EXPIRED',
    });
  }
);
