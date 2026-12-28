import { createTestDb, TestDb } from '../helpers/testDb';
import { createPushJobs } from '../../push/jobs';
import { PushOutcome } from '../../push/transport';
import { runPushJob, runPushRounds } from '../../push/worker';
import { createReminderService, ReminderService } from '../../reminders/service';
import { digest } from '../../services/sessionCredentials';

let db: TestDb, service: ReminderService, now: Date, user: string;
/** Lo que contesta el servicio de avisos por cada aparato, y lo que se le ha mandado. */
let answers: Record<string, PushOutcome>;
let sent: { to: string; message: { title: string; body: string; token?: string } }[];
let mails: string[];

beforeAll(async () => {
  db = await createTestDb();
  service = createReminderService(db.pool, () => now);
});
afterAll(async () => {
  await db?.drop();
});
beforeEach(async () => {
  await db.pool.query('TRUNCATE users CASCADE');
  now = new Date('2026-01-15T07:00:00Z'); // jueves, 8:00 en Madrid
  answers = {};
  sent = [];
  mails = [];
  user = await insert("users(username,email,password) VALUES('dueno','dueno@example.test','x')");
  await db.pool.query('INSERT INTO push_settings(user_id) VALUES($1)', [user]);
});

const one = async (sql: string, values: unknown[] = []) =>
  (await db.pool.query(sql, values)).rows[0];
const insert = async (what: string): Promise<string> =>
  (await one(`INSERT INTO ${what} RETURNING id`)).id;
const at = (time: string, day = 15) => new Date(`2026-01-${day}T${time}:00Z`);
const device = (name: string, owner = user) =>
  insert(`push_devices(user_id,kind,endpoint,p256dh,auth,name,created_at,last_used_at)
    VALUES('${owner}','web','https://fcm.googleapis.com/${name}','p','a','${name}',
      '2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`);
const setting = (change: string) =>
  db.pool.query(`UPDATE push_settings SET ${change} WHERE user_id=$1`, [user]);
const make = (over: Partial<Parameters<ReminderService['create']>[1]> = {}) =>
  service.create(user, {
    title: 'Regar',
    dateTime: at('17:00'),
    hasTime: true,
    sendEmail: false,
    sendPush: true,
    noticeBefore: 0,
    ...over,
  });

const jobs = () => createPushJobs(db.pool, () => now);
const work = (queue = jobs()) =>
  runPushJob({
    jobs: queue,
    enabled: () => true,
    send: async ({ endpoint }, payload) => {
      const to = endpoint.split('/').pop() as string;
      sent.push({ to, message: JSON.parse(payload) });
      return answers[to] ?? 'sent';
    },
    email: {
      sendReminderEmail: async (_user: string, title: string) => {
        mails.push(title);
        return true;
      },
    },
  });
/** Todo lo que toca a esa hora, como hace el trabajador cuando se despierta. */
async function workAt(time: Date): Promise<string[]> {
  now = time;
  sent = [];
  while (await work()) {
    // hasta vaciar la cola
  }
  return sent.map(({ to }) => to).sort();
}
async function morning(time: Date) {
  now = time;
  sent = [];
  await runPushRounds(jobs());
  await workAt(time);
  return sent.map(({ message }) => message);
}

describe('recordatorios', () => {
  it('llega a todos los aparatos a su hora, una vez', async () => {
    await device('movil');
    await device('tableta');
    await make();
    expect(await workAt(at('16:59'))).toEqual([]);
    expect(await workAt(at('17:00'))).toEqual(['movil', 'tableta']);
    expect(sent[0].message).toMatchObject({ title: 'Regar', body: '18:00' });
    expect(await workAt(at('17:30'))).toEqual([]);
    expect(mails).toEqual([]);
  });

  it('lo reintenta solo en el aparato que falló', async () => {
    await device('movil');
    await device('tableta');
    await make();
    answers = { tableta: 'failed' };
    expect(await workAt(at('17:00'))).toEqual(['movil', 'tableta']);
    answers = {};
    expect(await workAt(at('17:01'))).toEqual(['tableta']);
    expect(await workAt(at('17:30'))).toEqual([]);
  });

  it('olvida el aparato que ya no existe y, si era el único, manda el correo', async () => {
    await device('movil');
    await make();
    answers = { movil: 'gone' };
    expect(await workAt(at('17:00'))).toEqual(['movil']);
    expect(mails).toEqual(['Regar']);
    expect((await one('SELECT count(*)::int n FROM push_devices')).n).toBe(0);
    await workAt(at('17:30'));
    expect(mails).toEqual(['Regar']);
  });

  it('con los recordatorios apagados en el teléfono sale por correo', async () => {
    await device('movil');
    await setting('reminders=false');
    await make();
    expect(await workAt(at('17:00'))).toEqual([]);
    expect(mails).toEqual(['Regar']);
  });

  it('con el servicio de avisos caído espera al tercer intento para mandar el correo', async () => {
    await device('movil');
    await make();
    answers = { movil: 'failed' };
    await workAt(at('17:00'));
    await workAt(at('17:01'));
    expect(mails).toEqual([]);
    await workAt(at('17:06'));
    expect(mails).toEqual(['Regar']);
    expect(await workAt(at('18:00'))).toEqual([]);
  });

  it('con poco plazo no espera al tercer intento, que ya no llegaría', async () => {
    await device('movil');
    await make({ noticeBefore: 15 });
    answers = { movil: 'failed' };
    // La cola estuvo parada y empieza a seis minutos de la hora.
    await workAt(at('16:54'));
    expect(mails).toEqual([]);
    await workAt(at('16:55'));
    expect(mails).toEqual(['Regar']);
    expect(await workAt(at('16:59'))).toEqual([]);
  });

  it('si ya iba por correo, no lo manda otra vez desde aquí', async () => {
    await make({ sendEmail: true });
    await workAt(at('17:00'));
    expect(mails).toEqual([]);
  });

  it('si lo posponen justo antes de enviarlo, no sale ni por aviso ni por correo hasta su hora', async () => {
    await device('movil');
    const { id } = await make();
    now = at('17:00');
    const queue = jobs();
    await work({
      ...queue,
      devices: async job => {
        const found = await queue.devices(job);
        await service.snooze(user, id, at('18:00'));
        return found;
      },
    });
    expect([sent, mails]).toEqual([[], []]);
    expect((await one('SELECT count(*)::int n FROM push_deliveries')).n).toBe(0);
    expect(await workAt(at('17:30'))).toEqual([]);
    expect(await workAt(at('18:00'))).toEqual(['movil']);
  });

  it('sin ningún aparato, si lo posponen justo antes del correo, el viejo no sale', async () => {
    const { id } = await make();
    now = at('17:00');
    const queue = jobs();
    await work({
      ...queue,
      devices: async job => {
        const found = await queue.devices(job);
        await service.snooze(user, id, at('18:00'));
        return found;
      },
    });
    expect(mails).toEqual([]);
    await workAt(at('17:30'));
    expect(mails).toEqual([]);
    await workAt(at('18:00'));
    expect(mails).toEqual(['Regar']);
  });

  it('no enseña el título si se pidió ocultarlo', async () => {
    await device('movil');
    await setting('show_title=false');
    await make();
    await workAt(at('17:00'));
    expect(JSON.stringify(sent)).not.toContain('Regar');
  });

  it('no avisa de lo que se completó antes', async () => {
    await device('movil');
    const { id } = await make();
    await service.setStatus(user, id, 2);
    expect(await workAt(at('17:00'))).toEqual([]);
    expect(mails).toEqual([]);
  });

  it('la llave que viaja en el aviso sirve para su botón, y en la base solo está su huella', async () => {
    await device('movil');
    const { id } = await make();
    await workAt(at('17:00'));
    const token = sent[0].message.token as string;
    const saved = JSON.stringify(await one('SELECT * FROM push_deliveries'));
    expect(saved).not.toContain(token);
    await expect(service.actOnDelivery(digest(token), {})).resolves.toMatchObject({
      reminderId: id,
      statusId: 2,
    });
  });

  it('la llave sirve aunque se pierda la respuesta del servicio de avisos', async () => {
    await device('movil');
    await make();
    answers = { movil: 'failed' };
    await workAt(at('17:00'));
    await expect(
      service.actOnDelivery(digest(sent[0].message.token as string), {})
    ).resolves.toMatchObject({ statusId: 2 });
  });
});

describe('resumen de la mañana', () => {
  it('sale una vez, a las 9:00, con lo de hoy y lo de ayer', async () => {
    await device('movil');
    await make();
    await make({ title: 'De mañana', dateTime: at('10:00', 16) });
    const { id } = await make({ title: 'Pan', dateTime: at('12:00') });
    await db.pool.query("UPDATE reminders SET date_time='2026-01-14 13:00' WHERE id=$1", [id]);
    await db.pool.query('DELETE FROM push_jobs WHERE reminder_id=$1', [id]);
    expect(await morning(at('07:59'))).toEqual([]);
    expect(await morning(at('08:00'))).toEqual([
      expect.objectContaining({
        title: 'Hoy, 1 recordatorio',
        body: '18:00 Regar\nDe ayer quedó: Pan',
      }),
    ]);
    expect(await morning(at('08:01'))).toEqual([]);
  });

  it('sale al arrancar si el servidor estaba parado a las 9:00, pero no pasado el mediodía', async () => {
    await device('movil');
    await make();
    expect(await morning(at('11:00'))).toEqual([]);
    expect(await morning(at('10:30'))).toHaveLength(1);
  });

  it.each([
    ['no hay nada para hoy', async () => undefined],
    ['está apagado', async () => void (await make(), await setting('digest=false'))],
    // 9:00 en Madrid: el propio recordatorio suena a la vez.
    [
      'lo único que hay suena ya a esa hora',
      async () => void (await make({ dateTime: at('08:00') })),
    ],
  ])('no sale si %s', async (_why, prepare) => {
    await device('movil');
    await prepare();
    const said = await morning(at('08:00'));
    expect(said.filter(({ title }) => title !== 'Regar')).toEqual([]);
  });

  it('un aparato activado después de las 9:00 espera al día siguiente', async () => {
    await device('movil');
    await db.pool.query('UPDATE push_devices SET created_at=$1', [at('08:30')]);
    await make({ dateTime: at('17:00', 16) });
    await make();
    expect(await morning(at('09:00'))).toEqual([]);
    expect(await morning(at('08:00', 16))).toHaveLength(1);
  });

  it('la limpieza quita lo caducado y nunca los trabajos de recordatorio', async () => {
    await device('movil');
    await make();
    await morning(at('08:00'));
    await workAt(at('17:00'));
    now = at('08:00', 31);
    await jobs().cleanUp();
    expect((await one('SELECT count(*)::int n FROM push_deliveries')).n).toBe(0);
    now = new Date('2026-02-20T08:00:00Z');
    await jobs().cleanUp();
    expect((await db.pool.query('SELECT kind FROM push_jobs')).rows).toEqual([
      { kind: 'reminder' },
    ]);
  });
});

describe('notas que se repiten', () => {
  const template = (repeat: string, since = '2026-01-01T00:00:00Z') =>
    insert(`note_templates(id,user_id,name,repeat,repeat_day,repeat_time,repeat_since)
      VALUES(gen_random_uuid(),'${user}','Revisión',${repeat},'${since}')`);

  it('avisa a su hora, una vez, y al tocarlo abre la nota desde su plantilla', async () => {
    await device('movil');
    const id = await template("'weekly',4,'17:00'");
    expect(await morning(at('15:59'))).toEqual([]);
    expect(await morning(at('16:00'))).toEqual([
      expect.objectContaining({
        title: 'Revisión',
        body: 'Tócalo y se abre ya empezada.',
        url: `/notes?template=${id}`,
      }),
    ]);
    expect(await morning(at('16:01'))).toEqual([]);
    expect(await morning(at('16:00', 16))).toEqual([]);
    expect(await morning(at('16:00', 22))).toHaveLength(1);
  });

  it('con el servidor parado sale tarde, también pasada la medianoche, pero no tras doce horas', async () => {
    await device('movil');
    await template("'daily',NULL,'20:00'");
    expect(await morning(at('00:30', 16))).toHaveLength(1);
    expect(await morning(at('07:00', 17))).toEqual([]);
  });

  it('la del día 31 sale el último día de los meses cortos', async () => {
    await device('movil');
    await template("'monthly',31,'09:00'");
    expect(await morning(new Date('2026-02-27T08:00:00Z'))).toEqual([]);
    expect(await morning(new Date('2026-02-28T08:00:00Z'))).toHaveLength(1);
    expect(await morning(new Date('2026-03-28T08:00:00Z'))).toEqual([]);
    expect(await morning(new Date('2026-03-31T07:00:00Z'))).toHaveLength(1);
  });

  it('no avisa de una hora que ya había pasado al ponerla, ni en un aparato posterior', async () => {
    await device('movil');
    await template("'daily',NULL,'08:00'", '2026-01-15T07:30:00Z');
    expect(await morning(at('08:00'))).toEqual([]);
    await db.pool.query('UPDATE push_devices SET created_at=$1', [at('07:30', 16)]);
    expect(await morning(at('08:00', 16))).toEqual([]);
    expect(await morning(at('07:00', 17))).toHaveLength(1);
  });

  it('si deja de repetirse o cambia de hora con el aviso en la cola, ese ya no sale', async () => {
    await device('movil');
    const id = await template("'daily',NULL,'08:00'");
    now = at('07:00');
    expect(await jobs().enqueueTemplates()).toBe(1);
    await db.pool.query("UPDATE note_templates SET repeat_time='18:00',repeat_since=$1", [
      at('07:01'),
    ]);
    expect(await workAt(at('07:02'))).toEqual([]);
    // El que no llegó a salir no ocupa el sitio del de hoy a la hora nueva.
    expect(await morning(at('17:00'))).toHaveLength(1);
    expect(await morning(at('17:00', 16))).toHaveLength(1);
    now = at('17:00', 17);
    expect(await jobs().enqueueTemplates()).toBe(1);
    await db.pool.query('DELETE FROM note_templates WHERE id=$1', [id]);
    expect(await workAt(at('17:01', 17))).toEqual([]);
  });

  it('el que espera un reintento con la hora vieja deja sitio al de la hora nueva', async () => {
    await device('movil');
    await template("'daily',NULL,'08:00'");
    answers = { movil: 'failed' };
    expect(await morning(at('07:00'))).toHaveLength(1);
    await db.pool.query("UPDATE note_templates SET repeat_time='08:01',repeat_since=$1", [
      new Date(+at('07:00') + 1000),
    ]);
    // El reintento del viejo no toca hasta las 08:01 y pico: el nuevo ya tiene que estar.
    await db.pool.query('UPDATE push_jobs SET next_attempt_at=$1', [at('07:05')]);
    answers = {};
    expect(await morning(at('07:01'))).toHaveLength(1);
    expect(await morning(at('07:05'))).toEqual([]);
  });

  it('si ya llegó a un aparato, cambiar la hora ese día no lo repite', async () => {
    await device('movil');
    await device('tableta');
    await template("'daily',NULL,'08:00'");
    answers = { tableta: 'failed' };
    expect(await morning(at('07:00'))).toHaveLength(2);
    await db.pool.query("UPDATE note_templates SET repeat_time='18:00',repeat_since=$1", [
      new Date(+at('07:00') + 1000),
    ]);
    answers = {};
    expect(await morning(at('07:05'))).toEqual([]);
    expect(await morning(at('17:00'))).toEqual([]);
    expect(await morning(at('17:00', 16))).toHaveLength(2);
  });

  it('si ya llegó a un aparato, la limpieza del vencido tampoco deja repetirlo a otra hora', async () => {
    await device('movil');
    await device('tableta');
    await template("'daily',NULL,'08:00'");
    answers = { tableta: 'failed' };
    expect(await morning(at('07:00'))).toHaveLength(2);
    // A las doce horas vence con la tableta sin recibirlo, y la ronda limpia.
    expect(await morning(at('19:01'))).toEqual([]);
    await db.pool.query("UPDATE note_templates SET repeat_time='21:00',repeat_since=$1", [
      at('19:05'),
    ]);
    answers = {};
    expect(await morning(at('20:00'))).toEqual([]);
    expect(await morning(at('20:00', 16))).toHaveLength(2);
  });
});
