import { readFileSync } from 'fs';
import { join } from 'path';
import { createTestDb, TestDb } from '../helpers/testDb';
import { createReminderService, ReminderService } from '../../reminders/service';

let db: TestDb, service: ReminderService, now: Date, user: string, device: string;
let keys = 0;

beforeAll(async () => {
  db = await createTestDb();
  service = createReminderService(db.pool, () => now);
});
afterAll(async () => {
  await db?.drop();
});
beforeEach(async () => {
  await db.pool.query('TRUNCATE users CASCADE');
  now = new Date('2026-01-15T10:00:00Z'); // jueves, 11:00 en Madrid
  user = await insert("users(username,email,password) VALUES('dueno','dueno@example.test','x')");
  device = await insert(
    `push_devices(user_id,kind,endpoint,p256dh,auth,name)
     VALUES('${user}','web','https://fcm.googleapis.com/a','p','a','Android')`
  );
});

async function insert(what: string): Promise<string> {
  return (await db.pool.query(`INSERT INTO ${what} RETURNING id`)).rows[0].id;
}
const at = (time: string) => new Date(`2026-01-15T${time}:00Z`);
const make = (over: Partial<Parameters<ReminderService['create']>[1]> = {}) =>
  service.create(user, {
    title: 'Regar',
    dateTime: at('17:00'),
    hasTime: true,
    sendEmail: true,
    sendPush: true,
    noticeBefore: 60,
    ...over,
  });
/** Cuándo sale el siguiente de cada cola; `enviado` si ya salió y `no` si no hay ninguno por salir. */
async function queues(id: string): Promise<{ email: string; push: string }> {
  const next = async (table: string) => {
    const row = (await db.pool.query(`SELECT * FROM ${table} WHERE reminder_id=$1`, [id])).rows[0];
    if (row?.sent_at) {
      return 'enviado';
    }
    return row?.next_attempt_at ? row.next_attempt_at.toISOString().slice(11, 16) : 'no';
  };
  return { email: await next('email_jobs'), push: await next('push_jobs') };
}
/** Da por enviado lo que haya en las dos colas, como hacen sus trabajadores. */
async function sent(id: string): Promise<void> {
  for (const table of ['email_jobs', 'push_jobs']) {
    await db.pool.query(
      `UPDATE ${table} SET sent_at=$2,next_attempt_at=NULL WHERE reminder_id=$1 AND next_attempt_at IS NOT NULL`,
      [id, now]
    );
  }
}
async function deliver(id: string): Promise<string> {
  const token = `huella-${++keys}`;
  await db.pool.query(
    `INSERT INTO push_deliveries(job_id,device_id,reminder_id,token_digest,reminder_at,send_at,expires_at)
     SELECT j.id,$2,r.id,$3,r.date_time AT TIME ZONE 'Europe/Madrid',j.send_at,$4::timestamptz + interval '7 days'
     FROM reminders r JOIN push_jobs j ON j.reminder_id=r.id WHERE r.id=$1`,
    [id, device, token, now]
  );
  return token;
}

it('la migración se puede aplicar dos veces', async () => {
  const sql = readFileSync(join(__dirname, '../../../migrations/023_avisos.sql'), 'utf8');
  await expect(db.pool.query(sql)).resolves.toBeDefined();
});

describe('las dos vías', () => {
  it('cada una tiene su cola, a la misma hora, y solo si se eligió', async () => {
    expect(await queues((await make()).id)).toEqual({ email: '16:00', push: '16:00' });
    expect(await queues((await make({ sendPush: false })).id)).toEqual({
      email: '16:00',
      push: 'no',
    });
    const onlyPhone = await make({ sendEmail: false });
    expect(onlyPhone).toMatchObject({ sendEmail: false, sendPush: true, snoozedUntil: null });
    expect(await queues(onlyPhone.id)).toEqual({ email: 'no', push: '16:00' });
  });

  it('quitar una después la saca de su cola sin tocar la otra', async () => {
    const { id } = await make();
    await service.update(user, id, { sendPush: false });
    expect(await queues(id)).toEqual({ email: '16:00', push: 'no' });
  });
});

describe('posponer', () => {
  it('vuelve a avisar por donde avisaba y no mueve la fecha', async () => {
    const { id } = await make();
    now = at('16:00');
    await sent(id);
    const later = await service.snooze(user, id, at('18:00'));
    expect(later.snoozedUntil).toEqual(at('18:00'));
    expect(later.dateTime).toEqual(at('17:00'));
    expect(await queues(id)).toEqual({ email: '18:00', push: '18:00' });
  });

  it('deshacerlo no repite el aviso que ya había salido', async () => {
    const { id } = await make();
    now = at('16:00');
    await sent(id);
    await service.snooze(user, id, at('18:00'));
    expect((await service.snooze(user, id, null)).snoozedUntil).toBeNull();
    expect(await queues(id)).toEqual({ email: 'enviado', push: 'enviado' });
  });

  it('si no avisaba por ningún sitio, suena en los aparatos', async () => {
    const { id } = await make({ sendEmail: false, sendPush: false });
    await service.snooze(user, id, at('12:00'));
    expect(await queues(id)).toEqual({ email: 'no', push: '12:00' });
  });

  it('una hora que ya pasó es ahora: se pidió sin conexión', async () => {
    const { id } = await make();
    expect((await service.snooze(user, id, at('09:00'))).snoozedUntil).toEqual(now);
    expect(await queues(id)).toEqual({ email: '10:00', push: '10:00' });
  });

  it('cambiar la fecha manda sobre lo pospuesto, y cambiar el título no', async () => {
    const { id } = await make();
    await service.snooze(user, id, at('12:00'));
    await service.update(user, id, { title: 'Regar el balcón' });
    expect(await queues(id)).toEqual({ email: '12:00', push: '12:00' });
    await service.update(user, id, { dateTime: at('20:00') });
    expect(await queues(id)).toEqual({ email: '19:00', push: '19:00' });
  });

  it('en una serie, la siguiente vez sale a su hora', async () => {
    const { id } = await make({ repeat: { freq: 'daily', every: 1, days: null, until: null } });
    await service.snooze(user, id, at('20:00'));
    const { next } = await service.setStatus(user, id, 2);
    expect(next).toMatchObject({ snoozedUntil: null, dateTime: new Date('2026-01-16T17:00:00Z') });
    expect(await queues(id)).toMatchObject({ push: 'no' });
    expect(await queues(next!.id)).toEqual({ email: '16:00', push: '16:00' });
  });

  it('no se pospone uno resuelto, ni a más de un año, ni el de otra persona', async () => {
    const { id } = await make();
    await expect(service.snooze(user, id, new Date('2028-01-01'))).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(service.snooze(device, id, at('12:00'))).rejects.toMatchObject({
      statusCode: 404,
    });
    await service.setStatus(user, id, 2);
    await expect(service.snooze(user, id, at('12:00'))).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('desde el propio aviso', () => {
  it('"Hecho" lo completa, y repetirlo no hace nada más', async () => {
    const { id } = await make();
    const key = await deliver(id);
    expect(await service.actOnDelivery(key, {})).toMatchObject({ reminderId: id, statusId: 2 });
    await service.setStatus(user, id, 1); // alguien lo reabre: el reintento no lo vuelve a cerrar
    expect(await service.actOnDelivery(key, {})).toMatchObject({ statusId: 1 });
  });

  it('"Más tarde" lo pospone y todavía deja darlo por hecho', async () => {
    const { id } = await make();
    const key = await deliver(id);
    const later = await service.actOnDelivery(key, { until: at('12:00') });
    expect(later).toEqual({ reminderId: id, statusId: 1, snoozedUntil: at('12:00') });
    expect(await service.actOnDelivery(key, {})).toMatchObject({ statusId: 2 });
    await expect(service.actOnDelivery(key, { until: at('13:00') })).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('la llave no sirve si cambiaron la fecha, si caducó o si quitaron el aparato', async () => {
    const { id } = await make();
    const key = await deliver(id);
    await service.update(user, id, { dateTime: at('20:00') });
    await expect(service.actOnDelivery(key, {})).rejects.toMatchObject({ statusCode: 409 });

    const fresh = await deliver(id);
    now = new Date('2026-01-23T10:00:00Z');
    await expect(service.actOnDelivery(fresh, {})).rejects.toMatchObject({ statusCode: 404 });

    const last = await deliver(id);
    await db.pool.query('DELETE FROM push_devices');
    await expect(service.actOnDelivery(last, {})).rejects.toMatchObject({ statusCode: 404 });
    expect((await service.update(user, id, { title: 'Sigue' })).reminder.statusId).toBe(1);
  });
});
