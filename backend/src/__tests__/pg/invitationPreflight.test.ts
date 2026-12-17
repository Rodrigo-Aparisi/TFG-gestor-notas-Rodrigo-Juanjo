import fs from 'fs';
import { Client } from 'pg';
import {
  createTestDb,
  createEmptyDb,
  applyHistorically,
  MANIFEST_PATH,
  MIGRATIONS_DIR,
} from '../helpers/testDb';
import { createOwnedGroup } from '../helpers/ownedGroup';
import { loadMigrations } from '../../migrator/runner';
import { inspectPreflight, encodeReport } from '../../scripts/preflightB';
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
it('cuenta los cinco estados efectivos sin modificar filas ni emitir nombres', async () => {
  const db = await createTestDb();
  try {
    const users = (
      await db.pool.query(
        "INSERT INTO users(username,email,password) VALUES('Senal_invita','s1@example.test','x'),('Senal_recibe','s2@example.test','x') RETURNING id"
      )
    ).rows;
    const group = await createOwnedGroup(db.pool, users[0].id);
    for (const state of ['aceptada', 'rechazada', 'revocada', 'vencida', 'pendiente']) {
      await db.pool.query(
        "INSERT INTO group_invitations(group_id,inviter_id,recipient_id,state,answered_at) VALUES($1,$2,$3,$4,CASE WHEN $4='pendiente' THEN NULL ELSE now() END)",
        [group, users[0].id, users[1].id, state]
      );
    }
    const before = (await db.pool.query('SELECT * FROM group_invitations ORDER BY id')).rows;
    const r = await inspectPreflight(
      new Client(db.connection),
      manifest,
      loadMigrations(MIGRATIONS_DIR),
      []
    );
    for (const s of ['pendiente', 'aceptada', 'rechazada', 'revocada', 'vencida']) {
      expect(r.metricas['invitaciones_' + s]).toBe(1);
    }
    const encoded = encodeReport(r);
    expect(encoded).not.toMatch(/Senal_|example\.test/);
    for (const u of users) {
      expect(encoded).not.toContain(u.id);
    }
    expect((await db.pool.query('SELECT * FROM group_invitations ORDER BY id')).rows).toEqual(
      before
    );
    await db.pool.query(
      "UPDATE group_invitations SET created_at=now()-interval '192 hours',expires_at=now()-interval '24 hours' WHERE state='pendiente'"
    );
    const expired = await inspectPreflight(
      new Client(db.connection),
      manifest,
      loadMigrations(MIGRATIONS_DIR),
      []
    );
    expect(expired.metricas.invitaciones_pendiente).toBe(0);
    expect(expired.metricas.invitaciones_vencida).toBe(2);
    expect(
      (await db.pool.query("SELECT count(*)::int n FROM group_invitations WHERE state='pendiente'"))
        .rows[0].n
    ).toBe(1);
  } finally {
    await db.drop();
  }
});
it('antes de 010 informa ausencia y nunca un cero falso', async () => {
  const db = await createEmptyDb();
  try {
    await applyHistorically(db.connection);
    const r = await inspectPreflight(
      new Client(db.connection),
      manifest,
      loadMigrations(MIGRATIONS_DIR),
      []
    );
    for (const s of ['pendiente', 'aceptada', 'rechazada', 'revocada', 'vencida']) {
      expect(r.metricas['invitaciones_' + s]).toBe('no_aplicable_tabla_ausente');
    }
    expect(() => encodeReport(r)).not.toThrow();
  } finally {
    await db.drop();
  }
});
