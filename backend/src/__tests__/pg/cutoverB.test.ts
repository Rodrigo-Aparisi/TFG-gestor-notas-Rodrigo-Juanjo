import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import request from 'supertest';
import { ownershipFixture, ownershipPassword as password } from '../helpers/ownershipFixture';
import { storageEnv } from '../helpers/storageFixture';
import { runDeletionBatch } from '../../attachments/worker';
it('el ensayo testDb acepta invitación y elimina grupo, cuentas, reservas y bytes antes de abrir', async () => {
  const previous = { ...process.env };
  Object.assign(process.env, storageEnv);
  const f = await ownershipFixture();
  try {
    const invitations = await import('../../services/groupInvitations');
    const i = await invitations.createInvitation(f.ids.Owner, f.group, f.ids.Stranger);
    await invitations.answerInvitation(f.ids.Stranger, i.id, 'accept');
    for (const a of [f.pending, f.groupPending]) {
      expect(
        (
          await request(f.app)
            .delete('/api/attachments/pending/' + a.id)
            .set(f.headers.Owner)
            .send({})
        ).status
      ).toBe(204);
    }
    expect(
      (
        await request(f.app)
          .delete('/api/user-groups/' + f.group)
          .set(f.headers.Owner)
          .send({ password, confirmAllContent: true })
      ).status
    ).toBe(200);
    for (const who of Object.keys(f.ids)) {
      expect(
        (await request(f.app).delete('/api/account/delete').set(f.headers[who]).send({ password }))
          .status
      ).toBe(200);
    }
    for (let n = 0; n < 20; n++) {
      await runDeletionBatch(f.repo, f.root);
      if (
        Number(
          (await f.db.pool.query("SELECT count(*) n FROM file_deletion_jobs WHERE state<>'done'"))
            .rows[0].n
        ) === 0
      ) {
        break;
      }
    }
    for (const t of [
      'users',
      'notes',
      'group_notes',
      'user_groups',
      'group_invitations',
      'note_attachments',
      'group_note_attachments',
      'profile_attachments',
    ]) {
      expect(Number((await f.db.pool.query('SELECT count(*) n FROM ' + t)).rows[0].n)).toBe(0);
    }
    expect(
      Number(
        (
          await f.db.pool.query(
            "SELECT count(*) n FROM attachment_reservations WHERE state IN ('held','reclaiming')"
          )
        ).rows[0].n
      )
    ).toBe(0);
    expect(
      Number(
        (await f.db.pool.query("SELECT count(*) n FROM file_deletion_jobs WHERE state<>'done'"))
          .rows[0].n
      )
    ).toBe(0);
    expect(fs.readdirSync(path.join(f.root, 'objects'))).toEqual([]);
  } finally {
    await f.close();
    process.env = previous;
  }
});
it('cada comando nuevo del procedimiento existe y los guiones no aceptan destino productivo', () => {
  const root = path.resolve(__dirname, '../../../..'),
    doc = fs.readFileSync(path.join(root, 'docs/despliegue.md'), 'utf8');
  for (const name of [
    'scripts/rehearse-b15.sh',
    'scripts/scan-b15.sh',
    'scripts/b15-audit.cjs',
    'e2e/cutover-check.cjs',
    'backend/src/scripts/preflightB.ts',
    'backend/src/scripts/backfillAttachments.ts',
    'backend/src/scripts/finalizeB.ts',
    'backend/src/scripts/verifyB.ts',
    'backend/src/migrate.ts',
  ]) {
    expect(fs.existsSync(path.join(root, name))).toBe(true);
  }
  for (const command of [
    'scripts/rehearse-b15.sh --check',
    'scripts/rehearse-b15.sh --run',
    'scripts/scan-b15.sh',
  ]) {
    expect(doc).toContain(command);
  }
  for (const file of ['scripts/rehearse-b15.sh', 'scripts/scan-b15.sh']) {
    execFileSync('bash', ['-n', path.join(root, file)]);
  }
  const script = fs.readFileSync(path.join(root, 'scripts/rehearse-b15.sh'), 'utf8');
  expect(script).toContain('olympus-b15-cutover');
  expect(script).toContain('olympus-b15-recovery');
  expect(script).toContain('--env-file .env.ci');
  expect(script).not.toContain('olympus-scribe exec');
});
