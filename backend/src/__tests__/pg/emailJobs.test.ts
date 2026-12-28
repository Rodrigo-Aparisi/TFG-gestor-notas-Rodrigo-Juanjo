import { PoolClient } from 'pg';
import { createTestDb, TestDb } from '../helpers/testDb';
let db: TestDb, now: Date, user: string;
// require mantiene comprobable el commit rojo, anterior al módulo de la cola.
let jobs: any;
beforeAll(async () => {
  db = await createTestDb();
  jobs = {
    ...jest.requireActual('../../email/jobs').createEmailJobs(db.pool, () => now),
    ...jest.requireActual('../../reminders/jobs').createReminderJobs(() => now),
  };
});
beforeEach(async () => {
  await db.pool.query('TRUNCATE users CASCADE');
  now = new Date('2026-01-15T10:00:00Z');
  user = (
    await db.pool.query(
      "INSERT INTO users(username,email,password) VALUES('Correo','correo@example.test','x') RETURNING id"
    )
  ).rows[0].id;
});
afterAll(async () => {
  if (db) {
    await db.drop();
  }
});
async function tx(work: (c: PoolClient) => Promise<void>) {
  const c = await db.pool.connect();
  try {
    await c.query('BEGIN');
    await work(c);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
async function reminder(date = '2026-01-15 11:20:00', timed = true) {
  let id = '';
  await tx(async c => {
    id = (
      await c.query(
        'INSERT INTO reminders(title,user_id,date_time,has_time,send_email) VALUES($1,$2,$3,$4,true) RETURNING id',
        ['Sintética', user, date, timed]
      )
    ).rows[0].id;
    await jobs.syncReminderJobs(c, id);
  });
  return id;
}
const row = async (id: string) =>
  (await db.pool.query('SELECT * FROM email_jobs WHERE reminder_id=$1', [id])).rows[0];
async function change(id: string, sql: string) {
  await tx(async c => {
    await c.query('UPDATE reminders SET ' + sql + ' WHERE id=$1', [id]);
    await jobs.syncReminderJobs(c, id);
  });
}
it.each([
  ['2026-03-29 04:00:00', true, '2026-03-29T01:00:00.000Z', '2026-03-29T02:00:00.000Z'],
  ['2026-10-25 04:00:00', true, '2026-10-25T02:00:00.000Z', '2026-10-25T03:00:00.000Z'],
  ['2026-03-29 12:00:00', false, '2026-03-28T08:00:00.000Z', '2026-03-29T22:00:00.000Z'],
  ['2026-10-25 12:00:00', false, '2026-10-24T07:00:00.000Z', '2026-10-25T23:00:00.000Z'],
])('calcula Madrid y cambio horario: %s, con hora %s', async (date, timed, send, deadline) => {
  const j = await row(await reminder(date as string, timed as boolean));
  expect(j.send_at.toISOString()).toBe(send);
  expect(j.deadline_at.toISOString()).toBe(deadline);
});
it.each([
  // Con hora: minutos antes. "A la hora" deja una hora de margen para que salga.
  [true, 0, '2026-01-20T17:00:00.000Z', '2026-01-20T18:00:00.000Z'],
  [true, 15, '2026-01-20T16:45:00.000Z', '2026-01-20T17:00:00.000Z'],
  [true, 60, '2026-01-20T16:00:00.000Z', '2026-01-20T17:00:00.000Z'],
  [true, 1440, '2026-01-19T17:00:00.000Z', '2026-01-20T17:00:00.000Z'],
  // Todo el día: días antes, a las 9:00 de Madrid.
  [false, 0, '2026-01-20T08:00:00.000Z', '2026-01-20T23:00:00.000Z'],
  [false, 1, '2026-01-19T08:00:00.000Z', '2026-01-20T23:00:00.000Z'],
  [false, 7, '2026-01-13T08:00:00.000Z', '2026-01-20T23:00:00.000Z'],
])('respeta el aviso elegido: con hora %s, %s antes', async (timed, notice, send, deadline) => {
  const id = await reminder('2026-01-20 18:00:00', timed as boolean);
  await change(id, `notice_before=${notice}`);
  const j = await row(id);
  expect(j.send_at.toISOString()).toBe(send);
  expect(j.deadline_at.toISOString()).toBe(deadline);
});
it('un día antes conserva la hora de Madrid aunque cambie el horario esa noche', async () => {
  const id = await reminder('2026-03-29 18:00:00');
  await change(id, 'notice_before=1440');
  expect((await row(id)).send_at.toISOString()).toBe('2026-03-28T17:00:00.000Z');
});
it('dentro de 20 minutos sale ahora; dos procesos solo reservan una vez', async () => {
  const id = await reminder();
  expect((await row(id)).next_attempt_at).toEqual(now);
  const claimed = await Promise.all([jobs.claimEmailJob(), jobs.claimEmailJob()]);
  expect(claimed.filter(Boolean)).toHaveLength(1);
  expect(claimed.find(Boolean).attempts).toBe(1);
});
it('reintenta a 1, 5, 15, 30 minutos y cada hora, sin pasar el límite', async () => {
  const id = await reminder('2026-01-16 12:00:00', false);
  now = new Date('2026-01-15T10:00:00Z');
  for (const delay of [1, 5, 15, 30, 60, 60]) {
    const job = await jobs.claimEmailJob();
    expect(job).not.toBeNull();
    await jobs.finishEmailJob(job, false);
    expect((await row(id)).next_attempt_at).toEqual(new Date(+now + delay * 60000));
    expect(await jobs.claimEmailJob()).toBeNull();
    now = new Date(+now + delay * 60000);
  }
  now = new Date(+(await row(id)).deadline_at - 1000);
  const job = await jobs.claimEmailJob();
  await jobs.finishEmailJob(job, false);
  expect((await row(id)).next_attempt_at).toBeNull();
  now = (await row(id)).deadline_at;
  expect(await jobs.claimEmailJob()).toBeNull();
});
it('recupera reserva caducada y rechaza confirmación de la reserva anterior', async () => {
  const id = await reminder(),
    old = await jobs.claimEmailJob();
  now = new Date(+now + 300000);
  const replacement = await jobs.claimEmailJob();
  expect(replacement.lease_token).not.toBe(old.lease_token);
  await jobs.finishEmailJob(old, true);
  expect((await row(id)).sent_at).toBeNull();
  await jobs.finishEmailJob(replacement, true);
  expect((await row(id)).sent_at).toEqual(now);
});
it('editar hora durante envío no confirma la hora nueva; título y completar/reabrir no repiten', async () => {
  const id = await reminder(),
    old = await jobs.claimEmailJob();
  await change(id, "date_time='2026-01-15 11:30:00'");
  await jobs.finishEmailJob(old, true);
  expect((await row(id)).sent_at).toBeNull();
  await jobs.finishEmailJob(await jobs.claimEmailJob(), true);
  await change(id, "title='Otro'");
  await change(id, 'status_id=2');
  await change(id, 'status_id=1');
  expect(await jobs.claimEmailJob()).toBeNull();
  expect((await row(id)).sent_at).not.toBeNull();
});
it('completar antes de enviar se relee; borrar durante envío no deja fila', async () => {
  const id = await reminder(),
    job = await jobs.claimEmailJob();
  await change(id, 'status_id=2');
  expect(await jobs.readReminder(job)).toBeNull();
  await db.pool.query('DELETE FROM reminders WHERE id=$1', [id]);
  await expect(jobs.finishEmailJob(job, true)).resolves.toBeUndefined();
  expect(await row(id)).toBeUndefined();
});
it('un aviso ya reservado que se da por hecho en silencio no se envía', async () => {
  const id = await reminder(),
    job = await jobs.claimEmailJob();
  expect(await jobs.readReminder(job)).not.toBeNull();
  await tx(c => jobs.syncReminderJobs(c, id, { quiet: true }));
  expect((await row(id)).send_at).toEqual(job.send_at);
  expect(await jobs.readReminder(job)).toBeNull();
});
it('si SMTP acepta y pierde respuesta se reintenta; borrar en el envío no rompe el proceso', async () => {
  const id = await reminder();
  const send = jest
    .fn()
    .mockRejectedValueOnce(new Error('respuesta perdida'))
    .mockResolvedValue(true);
  const worker = jest.requireActual('../../email/worker');
  const sender = { sendReminderEmail: send, sendPasswordResetEmail: jest.fn() };
  await worker.runEmailJob(jobs, sender);
  expect(send).toHaveBeenCalledTimes(1);
  now = new Date(+now + 60000);
  send.mockImplementationOnce(async () => {
    await db.pool.query('DELETE FROM reminders WHERE id=$1', [id]);
    return true;
  });
  await expect(worker.runEmailJob(jobs, sender)).resolves.toBe(true);
  expect(send).toHaveBeenCalledTimes(2);
  expect(await row(id)).toBeUndefined();
});
it('encolar reset no emite tokens, coalesce pendientes y limpia los de más de un día', async () => {
  await jobs.enqueuePasswordReset(' CORREO@example.test ');
  await jobs.enqueuePasswordReset('correo@example.test');
  await jobs.enqueuePasswordReset('ausente@example.test');
  expect((await db.pool.query('SELECT * FROM email_jobs')).rowCount).toBe(1);
  expect((await db.pool.query('SELECT * FROM auth_reset_digests')).rowCount).toBe(0);
  now = new Date(+now + 86400001);
  await jobs.claimEmailJob();
  expect((await db.pool.query('SELECT * FROM email_jobs')).rowCount).toBe(0);
});
it('fallo al sincronizar cola revierte también el recordatorio', async () => {
  await db.pool.query(
    "CREATE FUNCTION c_queue_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'sintético'; END $$; CREATE TRIGGER c_queue_fail BEFORE INSERT ON email_jobs FOR EACH ROW EXECUTE FUNCTION c_queue_fail()"
  );
  try {
    await expect(
      jest
        .requireActual('../../reminders/service')
        .createReminderService(db.pool, () => now)
        .create(user, {
          title: 'Atómica',
          dateTime: new Date(+now + 3600000),
          hasTime: true,
          sendEmail: true,
        })
    ).rejects.toThrow('sintético');
    expect((await db.pool.query('SELECT * FROM reminders')).rowCount).toBe(0);
  } finally {
    await db.pool.query('DROP TRIGGER c_queue_fail ON email_jobs; DROP FUNCTION c_queue_fail()');
  }
});

it('cada reintento de reset emite un enlace nuevo y anula el anterior', async () => {
  const resets = jest
    .requireActual('../../services/passwordReset')
    .createPasswordResetService(db.pool, () => now);
  const tokens: string[] = [];
  const sender = {
    sendPasswordResetEmail: jest.fn(async (_email: string, token: string) => {
      tokens.push(token);
      if (tokens.length === 1) {
        throw new Error('sin respuesta');
      }
      return true;
    }),
  };
  await jobs.enqueuePasswordReset('correo@example.test');
  const run = jest.requireActual('../../email/worker').runEmailJob;
  await run(jobs, sender, resets);
  expect(await resets.validate(tokens[0])).toBe(true);
  now = new Date(+now + 60000);
  await run(jobs, sender, resets);
  expect(tokens).toHaveLength(2);
  expect(tokens[0]).not.toBe(tokens[1]);
  expect(await resets.validate(tokens[0])).toBe(false);
  expect(await resets.validate(tokens[1])).toBe(true);
  expect(JSON.stringify((await db.pool.query('SELECT * FROM email_jobs')).rows)).not.toContain(
    tokens[1]
  );
});

it('el aviso de cambio de correo va a la dirección antigua', async () => {
  await db.pool.query(
    `INSERT INTO email_jobs(kind,user_id,to_email,send_at,deadline_at,next_attempt_at,created_at)
    VALUES('email_changed',$1,'antiguo@example.test',$2,$2::timestamptz + interval '1 day',$2,$2)`,
    [user, now]
  );
  const job = await jobs.claimEmailJob(now);
  expect((await jobs.readAccount(job)).email).toBe('antiguo@example.test');
});

it('el aviso de passkey lee la cuenta solo mientras la reserva es suya', async () => {
  await db.pool.query(
    `INSERT INTO email_jobs(kind,user_id,send_at,deadline_at,next_attempt_at,created_at)
    VALUES('passkey_added',$1,$2,$2::timestamptz + interval '1 day',$2,$2)`,
    [user, now]
  );
  const job = await jobs.claimEmailJob(now);
  expect(job.kind).toBe('passkey_added');
  expect(await jobs.readAccount(job)).toEqual({
    email: 'correo@example.test',
    username: 'Correo',
  });
  now = new Date(+now + 6 * 60000);
  expect(await jobs.readAccount(job)).toBeNull();
});
