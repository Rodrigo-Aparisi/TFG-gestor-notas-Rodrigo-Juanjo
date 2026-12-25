import { randomUUID } from 'crypto';
import { createTestDb, TestDb } from '../helpers/testDb';
import { createReminderService, ReminderService } from '../../reminders/service';

let db: TestDb, service: ReminderService, now: Date, user: string, stranger: string;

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
  user = await newUser('dueno');
  stranger = await newUser('ajeno');
});

async function newUser(name: string): Promise<string> {
  const { rows } = await db.pool.query(
    "INSERT INTO users(username,email,password) VALUES($1,$2,'x') RETURNING id",
    [name, `${name}@example.test`]
  );
  return rows[0].id;
}
const newNote = async (owner: string, title = 'Nota') =>
  (
    await db.pool.query(
      "INSERT INTO notes(title,content,user_id) VALUES($1,'Texto',$2) RETURNING id",
      [title, owner]
    )
  ).rows[0].id as string;
const newFolder = async (owner: string) =>
  (
    await db.pool.query("INSERT INTO note_groups(name,user_id) VALUES('Casa',$1) RETURNING id", [
      owner,
    ])
  ).rows[0].id as number;

const daily = { freq: 'daily' as const, every: 1, days: null, until: null };
const make = (over: Partial<Parameters<ReminderService['create']>[1]> = {}) =>
  service.create(user, {
    title: 'Regar',
    dateTime: new Date('2026-01-15T17:00:00Z'), // 18:00 en Madrid
    hasTime: true,
    sendEmail: false,
    ...over,
  });
const rows = async () =>
  (
    await db.pool.query(
      `SELECT r.id, to_char(date_time,'MM-DD HH24:MI') AS at, status_id AS status, rr.id IS NOT NULL AS live
       FROM reminders r LEFT JOIN reminder_recurrence rr ON rr.reminder_id=r.id ORDER BY date_time, r.created_at`
    )
  ).rows as { id: string; at: string; status: number; live: boolean }[];
const brief = async () => (await rows()).map(r => `${r.at} ${r.status}${r.live ? ' viva' : ''}`);
const rules = async () =>
  (await db.pool.query('SELECT count(*)::int AS n FROM reminder_recurrence')).rows[0].n as number;

describe('crear y leer', () => {
  it('guarda la hora de Madrid y devuelve el mismo instante, con todo lo elegido', async () => {
    const noteId = await newNote(user, 'Plantas');
    const folderId = await newFolder(user);
    const steps = [{ id: 'a', text: 'Balcón', done: true }];
    const created = await make({
      noticeBefore: 15,
      noteId,
      folderId,
      steps,
      repeat: { ...daily, freq: 'weekly', days: [1, 4] },
    });
    expect(created).toMatchObject({
      title: 'Regar',
      dateTime: new Date('2026-01-15T17:00:00Z'),
      hasTime: true,
      statusId: 1,
      noticeBefore: 15,
      folderId,
      steps,
      repeat: { freq: 'weekly', every: 1, days: [1, 4], until: null, anchorDay: 15 },
      note: { id: noteId, title: 'Plantas', content: 'Texto', isDeleted: false },
    });
    expect(created.seriesId).not.toBeNull();
    expect(await brief()).toEqual(['01-15 18:00 1 viva']);
    expect((await service.pending(user)).reminders).toEqual([created]);
    expect((await service.pending(stranger)).reminders).toEqual([]);
  });

  it.each([
    ['nota ajena', async () => ({ noteId: await newNote(stranger) })],
    ['carpeta ajena', async () => ({ folderId: await newFolder(stranger) })],
    ['nota que no existe', async () => ({ noteId: randomUUID() })],
    [
      'nota en la papelera',
      async () => {
        const noteId = await newNote(user);
        await db.pool.query('UPDATE notes SET is_deleted=true, deleted_at=now() WHERE id=$1', [
          noteId,
        ]);
        return { noteId };
      },
    ],
    ['fin anterior a la fecha', async () => ({ repeat: { ...daily, until: '2026-01-14' } })],
    ['aviso de días en uno con hora', async () => ({ noticeBefore: 7 })],
    ['aviso de minutos en uno de todo el día', async () => ({ hasTime: false, noticeBefore: 60 })],
    [
      'aviso que no cabe entre dos veces',
      async () => ({ hasTime: false, sendEmail: true, noticeBefore: 1, repeat: daily }),
    ],
  ])('rechaza %s sin guardar nada', async (_name, input) => {
    await expect(make(await input())).rejects.toMatchObject({ statusCode: 400 });
    expect(await rows()).toEqual([]);
  });

  it('se lee uno por su id, también completado, y nunca el de otra cuenta', async () => {
    const { id } = await make({ statusId: 2 });
    expect(await service.get(user, id)).toMatchObject({ id, statusId: 2 });
    await expect(service.get(stranger, id)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('el aviso tampoco cabe si la primera vez cae fuera de los días elegidos', async () => {
    // Jueves 15 suelto y después cada viernes: un día entre las dos primeras, siete después.
    const input = { hasTime: false, sendEmail: true, dateTime: new Date('2026-01-15T11:00:00Z') };
    const repeat = { ...daily, freq: 'weekly' as const, days: [5] };
    await expect(make({ ...input, noticeBefore: 1, repeat })).rejects.toMatchObject({
      statusCode: 400,
    });
    // Si acaba antes de esa segunda vez, no hay ninguna anterior que pisar.
    await make({ ...input, noticeBefore: 1, repeat: { ...repeat, until: '2026-01-15' } });
    await make({ ...input, noticeBefore: 0, repeat });
  });

  it('el rango y la búsqueda usan la hora de Madrid', async () => {
    await make({ title: 'Medianoche', dateTime: new Date('2026-01-15T23:00:00Z'), hasTime: false });
    const day = (from: string, to: string) => service.range(user, new Date(from), new Date(to));
    expect(await day('2026-01-14T23:00:00Z', '2026-01-15T23:00:00Z')).toEqual([]);
    expect(await day('2026-01-15T23:00:00Z', '2026-01-16T23:00:00Z')).toHaveLength(1);
    expect(await service.search(user, 'noche')).toHaveLength(1);
    expect(await service.search(user, 'noche', new Date('2026-01-16T23:00:00Z'))).toEqual([]);
  });

  it('buscar %, _ o \\ encuentra esos signos, no cualquier texto', async () => {
    await make({ title: 'Rebaja del 50%' });
    await make({ title: 'copia_final' });
    await make({ title: 'C:\\fotos' });
    await make({ title: 'Otra cosa' });
    const found = async (text: string) => (await service.search(user, text)).map(r => r.title);
    expect(await found('%')).toEqual(['Rebaja del 50%']);
    expect(await found('_')).toEqual(['copia_final']);
    expect(await found('\\')).toEqual(['C:\\fotos']);
  });

  it('la búsqueda pide todas las palabras, en cualquier orden y entre título y descripción', async () => {
    await make({ title: 'Viaje en avión', description: 'Con Ana' });
    await make({ title: 'Viaje en tren' });
    const found = async (text: string) => (await service.search(user, text)).map(r => r.title);
    expect(await found('ana  avión viaje')).toEqual(['Viaje en avión']);
    expect(await found('tren viaje')).toEqual(['Viaje en tren']);
    expect(await found('viaje barco')).toEqual([]);
  });

  it('la búsqueda no distingue acentos y mira también los pasos y el nombre de la nota', async () => {
    const note = async (title: string, content: string) =>
      (
        await db.pool.query<{ id: string }>(
          'INSERT INTO notes(user_id,title,content) VALUES($1,$2,$3) RETURNING id',
          [user, title, content]
        )
      ).rows[0].id;
    await make({
      title: 'Médico',
      steps: [{ id: 'a', text: 'Llevar la radiografía', done: false }],
    });
    await make({ title: 'Repasar', noteId: await note('Física', 'Óptica') });
    await make({ title: 'Leer', noteId: await note('', '\n\nCanción de cuna\nLetra') });
    const found = async (text: string) => (await service.search(user, text)).map(r => r.title);
    expect(await found('medico')).toEqual(['Médico']);
    expect(await found('MÉDICO radiografia')).toEqual(['Médico']);
    expect(await found('fisica')).toEqual(['Repasar']);
    expect(await found('cancion')).toEqual(['Leer']);
    expect(await found('optica')).toEqual([]);
    expect(await found('done')).toEqual([]);
    await db.pool.query('UPDATE notes SET is_deleted=true,deleted_at=now() WHERE user_id=$1', [
      user,
    ]);
    expect(await found('fisica')).toEqual([]);
  });

  it('los completados se leen por páginas, sin repetir ni saltar', async () => {
    for (const title of ['a', 'b', 'c']) {
      await service.setStatus(user, (await make({ title })).id, 2);
    }
    const first = await service.done(user, null, 2);
    const second = await service.done(user, first.next, 2);
    expect([...first.reminders, ...second.reminders].map(r => r.title)).toEqual(['c', 'b', 'a']);
    expect(second.next).toBeNull();
  });
});

describe('avanzar', () => {
  it('completar crea la siguiente con los pasos sin marcar y deja la anterior suelta', async () => {
    const first = await make({ steps: [{ id: 'a', text: 'Balcón', done: true }], repeat: daily });
    const { reminder, next } = await service.setStatus(user, first.id, 2);
    expect(reminder).toMatchObject({ id: first.id, statusId: 2, repeat: null });
    expect(next).toMatchObject({
      dateTime: new Date('2026-01-16T17:00:00Z'),
      statusId: 1,
      steps: [{ id: 'a', text: 'Balcón', done: false }],
      seriesId: first.seriesId,
      repeat: { freq: 'daily' },
    });
    expect(await brief()).toEqual(['01-15 18:00 2', '01-16 18:00 1 viva']);
  });

  it('dos pulsaciones a la vez, y la tarea a la vez, crean una sola siguiente', async () => {
    const { id } = await make({ repeat: daily });
    now = new Date('2026-01-15T17:00:00Z');
    await Promise.all([
      service.setStatus(user, id, 2),
      service.setStatus(user, id, 2),
      service.advanceDue(),
      service.advanceDue(),
    ]);
    expect(await brief()).toEqual(['01-15 18:00 2', '01-16 18:00 1 viva']);
  });

  it('tras una caída salen todas las perdidas y ningún correo caducado', async () => {
    await make({ sendEmail: true, noticeBefore: 60, repeat: daily });
    now = new Date('2026-01-18T08:00:00Z');
    await service.advanceDue();
    expect(await brief()).toEqual([
      '01-15 18:00 1',
      '01-16 18:00 1',
      '01-17 18:00 1',
      '01-18 18:00 1 viva',
    ]);
    const jobs = await db.pool.query(
      'SELECT send_at FROM email_jobs WHERE next_attempt_at IS NOT NULL ORDER BY deadline_at'
    );
    // El primero ya estaba en la cola; el proceso de correo lo descarta por caducado.
    expect(jobs.rows.map(r => r.send_at.toISOString())).toEqual([
      '2026-01-15T16:00:00.000Z',
      '2026-01-18T16:00:00.000Z',
    ]);
  });

  it('el de todo el día vence al acabar el día en Madrid', async () => {
    await make({ hasTime: false, dateTime: new Date('2026-01-14T23:00:00Z'), repeat: daily });
    now = new Date('2026-01-15T22:59:00Z');
    await service.advanceDue();
    expect(await rows()).toHaveLength(1);
    now = new Date('2026-01-15T23:00:00Z');
    await service.advanceDue();
    expect(await brief()).toEqual(['01-15 00:00 1', '01-16 00:00 1 viva']);
  });

  it('conserva la hora de Madrid al cambiar la hora', async () => {
    now = new Date('2026-03-28T08:00:00Z');
    const { id } = await make({ dateTime: new Date('2026-03-28T17:00:00Z'), repeat: daily });
    const { next } = await service.setStatus(user, id, 2);
    expect(next?.dateTime).toEqual(new Date('2026-03-29T16:00:00Z'));
  });

  it('al pasar del fin la serie termina', async () => {
    const { id } = await make({ repeat: { ...daily, until: '2026-01-15' } });
    const { next } = await service.setStatus(user, id, 2);
    expect(next).toBeUndefined();
    expect(await rules()).toBe(0);
  });

  it('una serie que falla no detiene a las demás', async () => {
    await make({ title: 'Rota', repeat: daily });
    await make({ title: 'Buena', dateTime: new Date('2026-01-15T18:00:00Z'), repeat: daily });
    await db.pool.query(
      `CREATE FUNCTION rota() RETURNS trigger AS $$ BEGIN
         IF NEW.title='Rota' THEN RAISE EXCEPTION 'rota'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`
    );
    await db.pool.query(
      'CREATE TRIGGER rota BEFORE INSERT ON reminders FOR EACH ROW EXECUTE FUNCTION rota()'
    );
    try {
      now = new Date('2026-01-15T19:00:00Z');
      await service.advanceDue();
      expect(await brief()).toEqual(['01-15 18:00 1 viva', '01-15 19:00 1', '01-16 19:00 1 viva']);
    } finally {
      await db.pool.query('DROP FUNCTION rota() CASCADE');
    }
  });

  it('no se bloquea con el borrado de la nota, la carpeta o la cuenta', async () => {
    const noteId = await newNote(user);
    const folderId = await newFolder(user);
    const { id } = await make({ noteId, folderId, repeat: daily });
    await Promise.all([
      service.setStatus(user, id, 2),
      db.pool.query('DELETE FROM note_groups WHERE id=$1', [folderId]),
      db.pool.query('DELETE FROM notes WHERE id=$1', [noteId]),
    ]);
    expect(await brief()).toEqual(['01-15 18:00 2', '01-16 18:00 1 viva']);
    now = new Date('2026-01-20T08:00:00Z');
    await Promise.all([
      service.advanceDue(),
      db.pool.query('DELETE FROM users WHERE id=$1', [user]),
    ]);
    expect(await rows()).toEqual([]);
    expect(await rules()).toBe(0);
  });
});

describe('deshacer un completado', () => {
  it('quita la siguiente y la serie vuelve a la anterior', async () => {
    const { id } = await make({ repeat: daily });
    const { next } = await service.setStatus(user, id, 2);
    const undone = await service.setStatus(user, id, 1);
    expect(undone.removedId).toBe(next?.id);
    expect(undone.reminder.repeat).toMatchObject({ freq: 'daily' });
    expect(await brief()).toEqual(['01-15 18:00 1 viva']);
  });

  it.each([
    [
      'si ya se tocó la siguiente',
      async (next: string) => void (await service.update(user, next, { title: 'Otro' })),
    ],
    [
      'si la completada ya ha vencido',
      async () => {
        now = new Date('2026-01-15T17:30:00Z');
      },
    ],
  ])('%s, vuelve suelta y no se borra nada', async (_name, change) => {
    const { id } = await make({ repeat: daily });
    const { next } = await service.setStatus(user, id, 2);
    await change(next!.id);
    const undone = await service.setStatus(user, id, 1);
    expect(undone.removedId).toBeUndefined();
    expect(await brief()).toEqual(['01-15 18:00 1', '01-16 18:00 1 viva']);
  });
});

describe('editar', () => {
  it('sin repeat no toca la serie; con null la quita', async () => {
    const { id } = await make({ repeat: daily });
    expect((await service.update(user, id, { title: 'Nuevo' })).reminder.repeat).not.toBeNull();
    const loose = (await service.update(user, id, { repeat: null })).reminder;
    expect(loose).toMatchObject({ repeat: null, seriesId: null });
    expect(await rules()).toBe(0);
  });

  it('uno suelto puede empezar a repetirse', async () => {
    const { id } = await make();
    const { reminder } = await service.update(user, id, { repeat: daily });
    expect(reminder.repeat).toMatchObject({ freq: 'daily', anchorDay: 15 });
    expect(reminder.seriesId).not.toBeNull();
  });

  it('el 31 se conserva en febrero y solo cambia al mover la fecha', async () => {
    const monthly = { ...daily, freq: 'monthly' as const };
    const { id } = await make({ dateTime: new Date('2026-01-31T17:00:00Z'), repeat: monthly });
    const { next } = await service.setStatus(user, id, 2);
    expect(next?.dateTime).toEqual(new Date('2026-02-28T17:00:00Z'));
    const same = await service.update(user, next!.id, {
      title: 'Alquiler',
      dateTime: next!.dateTime,
      repeat: monthly,
    });
    expect(same.reminder.repeat?.anchorDay).toBe(31);
    const moved = await service.update(user, next!.id, {
      dateTime: new Date('2026-02-20T17:00:00Z'),
    });
    expect(moved.reminder.repeat?.anchorDay).toBe(20);
  });

  it('una vez que dejó de ser la viva se edita sola y no admite repeat', async () => {
    const { id } = await make({ repeat: daily });
    now = new Date('2026-01-15T17:00:00Z');
    await service.advanceDue();
    await expect(service.update(user, id, { title: 'x', repeat: daily })).rejects.toMatchObject({
      statusCode: 409,
      code: 'REMINDER_NOT_CURRENT',
    });
    await service.update(user, id, { title: 'Solo esta' });
    expect((await service.pending(user)).reminders.map(r => r.title)).toEqual([
      'Solo esta',
      'Regar',
    ]);
  });

  it('la viva no se mueve al pasado, pero una atrasada suelta sí se puede guardar', async () => {
    const past = { dateTime: new Date('2026-01-14T17:00:00Z') };
    const live = await make({ repeat: daily });
    await expect(service.update(user, live.id, past)).rejects.toMatchObject({
      code: 'REMINDER_IN_PAST',
    });
    const loose = await make();
    await service.update(user, loose.id, past);
    await expect(service.update(user, loose.id, { repeat: daily })).rejects.toMatchObject({
      code: 'REMINDER_IN_PAST',
    });
  });

  it('pasar a todo el día suelta el aviso de minutos', async () => {
    const { id } = await make({ noticeBefore: 15 });
    expect((await service.update(user, id, { hasTime: false })).reminder.noticeBefore).toBeNull();
  });

  it('una pestaña antigua que completa con el formulario también avanza', async () => {
    const { id } = await make({ repeat: daily });
    const { reminder, next } = await service.update(user, id, { title: 'Hecho', statusId: 2 });
    expect(reminder).toMatchObject({ title: 'Hecho', statusId: 2 });
    expect(next?.title).toBe('Hecho');
  });

  it('marcar un paso no pisa los otros', async () => {
    const step = (id: string) => ({ id, text: id, done: false });
    const { id } = await make({ steps: [step('a'), step('b')] });
    await Promise.all([service.setStep(user, id, 'a', true), service.setStep(user, id, 'b', true)]);
    expect((await service.pending(user)).reminders[0].steps.every(s => s.done)).toBe(true);
    await expect(service.setStep(user, id, 'c', true)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('borrar', () => {
  it('la viva pide elegir; una salta a la siguiente y todas quita la serie', async () => {
    const { id } = await make({ repeat: daily });
    await expect(service.remove(user, id)).rejects.toMatchObject({ statusCode: 400 });
    const { next } = await service.remove(user, id, 'one');
    expect(await brief()).toEqual(['01-16 18:00 1 viva']);
    now = new Date('2026-01-16T17:00:00Z');
    await service.advanceDue();
    const last = (await rows()).find(r => r.live)!;
    await service.remove(user, last.id, 'all');
    expect((await rows()).map(r => r.id)).toEqual([next!.id]);
    expect(await rules()).toBe(0);
  });

  it('restaurar uno atrasado lo deja como estaba y no repite un aviso ya enviado', async () => {
    const jobs = async () =>
      (
        await db.pool.query(
          `SELECT sent_at IS NOT NULL AS sent, next_attempt_at IS NOT NULL AS waiting
           FROM email_jobs`
        )
      ).rows;
    const input = { sendEmail: true, noticeBefore: 0 };
    const { id } = await make(input);
    // Diez minutos tarde: el correo "a la hora" todavía está dentro de su margen.
    now = new Date('2026-01-15T17:10:00Z');
    const unsent = await service.remove(user, id);
    expect(unsent).toEqual({ emailSent: false });
    const pending = await make({ ...input, restore: unsent });
    expect(await jobs()).toEqual([{ sent: false, waiting: true }]);

    await db.pool.query('UPDATE email_jobs SET sent_at=$1, next_attempt_at=NULL', [now]);
    const sent = await service.remove(user, pending.id);
    expect(sent).toEqual({ emailSent: true });
    const back = await make({ ...input, restore: sent });
    expect(back.dateTime).toEqual(new Date('2026-01-15T17:00:00Z'));
    expect(await jobs()).toEqual([{ sent: true, waiting: false }]);
    await service.setStatus(user, back.id, 2);
    await service.setStatus(user, back.id, 1);
    expect(await jobs()).toEqual([{ sent: true, waiting: false }]);
  });

  it('restaurar con el correo apagado recuerda que ya salió, por si se vuelve a encender', async () => {
    const back = await make({ sendEmail: false, noticeBefore: 60, restore: { emailSent: true } });
    await service.update(user, back.id, { sendEmail: true, noticeBefore: 60 });
    const jobs = await db.pool.query('SELECT sent_at, next_attempt_at FROM email_jobs');
    expect(jobs.rows).toEqual([{ sent_at: now, next_attempt_at: null }]);
    // Otro aviso sí sale.
    await service.update(user, back.id, { noticeBefore: 0 });
    const moved = await db.pool.query('SELECT sent_at, next_attempt_at FROM email_jobs');
    expect(moved.rows).toEqual([{ sent_at: null, next_attempt_at: expect.any(Date) }]);
  });

  it('"todas" sobre una que ya no es la viva avisa en vez de borrar solo una', async () => {
    const { id } = await make({ repeat: daily });
    now = new Date('2026-01-15T17:00:00Z');
    await service.advanceDue();
    await expect(service.remove(user, id, 'all')).rejects.toMatchObject({
      code: 'REMINDER_NOT_CURRENT',
    });
  });
});

describe('mover solo esta vez', () => {
  const at = (iso: string) => new Date(iso);
  it.each([
    ['diaria', daily, '2026-01-15T17:00:00Z', '01-16 18:00 1 viva'],
    [
      'semanal de varios días',
      { ...daily, freq: 'weekly' as const, days: [1, 4] },
      '2026-01-15T17:00:00Z',
      '01-19 18:00 1 viva',
    ],
    [
      'mensual del 31',
      { ...daily, freq: 'monthly' as const },
      '2026-01-31T17:00:00Z',
      '02-28 18:00 1 viva',
    ],
  ])('%s: la siguiente sigue en su día y a su hora', async (_name, repeat, start, following) => {
    const { id } = await make({ dateTime: at(start), repeat });
    const change = await service.update(user, id, { dateTime: at('2026-01-15T19:30:00Z') }, 'one');
    expect(change.reminder).toMatchObject({ id, repeat: null, statusId: 1 });
    expect(change.next?.repeat).toMatchObject({ freq: repeat.freq });
    expect(await brief()).toEqual(['01-15 20:30 1', following]);
  });

  it('el 31 no se pierde aunque la vez movida sea la de febrero', async () => {
    const { id } = await make({
      dateTime: at('2026-01-31T17:00:00Z'),
      repeat: { ...daily, freq: 'monthly' },
    });
    const { next } = await service.setStatus(user, id, 2);
    await service.update(user, next!.id, { dateTime: at('2026-03-02T17:00:00Z') }, 'one');
    expect(await brief()).toEqual(['01-31 18:00 2', '03-02 18:00 1', '03-31 18:00 1 viva']);
  });

  it('la última de la serie se mueve y la serie termina', async () => {
    const { id } = await make({ repeat: { ...daily, until: '2026-01-15' } });
    const change = await service.update(user, id, { dateTime: at('2026-01-17T17:00:00Z') }, 'one');
    expect(change.next).toBeUndefined();
    expect(await brief()).toEqual(['01-17 18:00 1']);
    expect(await rules()).toBe(0);
  });

  it('en una que ya no es la viva, o en una suelta, es un cambio normal', async () => {
    const { id } = await make({ repeat: daily });
    now = at('2026-01-15T17:00:00Z');
    await service.advanceDue();
    const change = await service.update(user, id, { dateTime: at('2026-01-15T19:00:00Z') }, 'one');
    expect(change.next).toBeUndefined();
    expect(await brief()).toEqual(['01-15 20:00 1', '01-16 18:00 1 viva']);
  });

  it('si el cambio no vale, tampoco nace la siguiente', async () => {
    const { id } = await make({ repeat: daily });
    await expect(service.update(user, id, { noticeBefore: 7 }, 'one')).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(await brief()).toEqual(['01-15 18:00 1 viva']);
  });

  it('completar y deshacer una movida de hora no se lleva la siguiente', async () => {
    const { id } = await make({ repeat: daily });
    await service.update(user, id, { dateTime: at('2026-01-15T19:00:00Z') }, 'one');
    await service.setStatus(user, id, 2);
    expect((await service.setStatus(user, id, 1)).removedId).toBeUndefined();
    expect(await brief()).toEqual(['01-15 20:00 1', '01-16 18:00 1 viva']);
  });
});

describe('varios a la vez', () => {
  const statuses = (ids: string[], statusId: number) => ids.map(id => ({ id, statusId }));
  const today = { dateTime: new Date('2026-01-18T17:00:00Z'), hasTime: true };
  /** Tres días sin hacer nada: 15, 16 y 17 atrasados y el 18 vivo. */
  const behind = async (over: Parameters<typeof make>[0] = {}) => {
    await make({ repeat: daily, ...over });
    now = new Date('2026-01-18T08:00:00Z');
    await service.advanceDue();
    return (await rows()).slice(0, 3).map(r => r.id);
  };

  it('completa los atrasados sin tocar la que toca, y otro lote lo deshace', async () => {
    const ids = await behind();
    const changes = await service.batch(user, statuses(ids, 2));
    expect(changes.map(c => [c.reminder.id, c.reminder.statusId])).toEqual(ids.map(id => [id, 2]));
    expect(await brief()).toEqual([
      '01-15 18:00 2',
      '01-16 18:00 2',
      '01-17 18:00 2',
      '01-18 18:00 1 viva',
    ]);
    await service.batch(user, statuses(ids, 1));
    expect((await brief()).map(r => r.slice(12))).toEqual(['1', '1', '1', '1 viva']);
  });

  it('completar la viva en el lote crea su siguiente y la devuelve', async () => {
    const { id } = await make({ repeat: daily });
    const other = await make();
    const changes = await service.batch(user, statuses([id, other.id], 2));
    expect(changes[0].next?.repeat).toMatchObject({ freq: 'daily' });
    expect(changes[1].next).toBeUndefined();
    const [undone] = await service.batch(user, statuses([id], 1));
    expect(undone.removedId).toBe(changes[0].next?.id);
  });

  it('todo o nada: uno ajeno, uno que no existe o uno que no vale no dejan nada hecho', async () => {
    const ids = await behind();
    const foreign = await service.create(stranger, {
      title: 'Ajeno',
      dateTime: now,
      hasTime: false,
      sendEmail: false,
    });
    const before = await brief();
    for (const bad of [foreign.id, randomUUID()]) {
      await expect(service.batch(user, statuses([...ids, bad], 2))).rejects.toMatchObject({
        statusCode: 404,
      });
    }
    await expect(
      service.batch(user, [
        ...statuses(ids.slice(0, 2), 2),
        { id: ids[2], ...today, noticeBefore: 7 },
      ])
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(await brief()).toEqual(before);
  });

  it('dos lotes a la vez en orden contrario, y la tarea a la vez, no se bloquean', async () => {
    const ids = await behind();
    now = new Date('2026-01-18T18:00:00Z');
    await Promise.all([
      service.batch(user, statuses(ids, 2)),
      service.batch(user, statuses([...ids].reverse(), 2)),
      service.advanceDue(),
    ]);
    expect(await brief()).toEqual([
      '01-15 18:00 2',
      '01-16 18:00 2',
      '01-17 18:00 2',
      '01-18 18:00 1',
      '01-19 18:00 1 viva',
    ]);
  });

  it('con la fecha que se espera, no pisa un cambio posterior ni deja nada hecho', async () => {
    const one = await make();
    const two = await make();
    const old = { dateTime: one.dateTime, hasTime: true, noticeBefore: null };
    const moved = { ...today, noticeBefore: null };
    await service.batch(
      user,
      [one, two].map(({ id }) => ({ id, ...moved }))
    );
    await service.update(user, one.id, { title: 'Otro' });
    await service.update(user, two.id, { noticeBefore: 15 });
    const undo = (ids: string[]) =>
      service.batch(
        user,
        ids.map(id => ({ id, ...old, expected: moved }))
      );
    await expect(undo([one.id, two.id])).rejects.toMatchObject({
      statusCode: 409,
      code: 'REMINDER_CHANGED',
    });
    expect((await service.get(user, one.id)).dateTime).toEqual(today.dateTime);
    const [undone] = await undo([one.id]);
    expect(undone.reminder).toMatchObject({ title: 'Otro', dateTime: old.dateTime });
  });

  it('mueve la fecha, y un aviso cuya hora ya pasó no sale ni después', async () => {
    const late = await make({ sendEmail: true, noticeBefore: 60 });
    now = new Date('2026-01-18T16:30:00Z');
    const jobs = async () =>
      (
        await db.pool.query(
          `SELECT sent_at IS NOT NULL AS told, next_attempt_at IS NOT NULL AS waiting FROM email_jobs`
        )
      ).rows;
    // A las 18:00, con aviso una hora antes: tocaba a las 17:00 y son las 17:30.
    await service.batch(user, [{ id: late.id, ...today, noticeBefore: 60 }]);
    expect(await jobs()).toEqual([{ told: true, waiting: false }]);
    await service.update(user, late.id, { title: 'Otro' });
    await service.setStatus(user, late.id, 2);
    await service.setStatus(user, late.id, 1);
    expect(await jobs()).toEqual([{ told: true, waiting: false }]);
    // Uno que aún no ha llegado sí sale.
    const tomorrow = { ...today, dateTime: new Date('2026-01-19T17:00:00Z') };
    await service.batch(user, [{ id: late.id, ...tomorrow, noticeBefore: 60 }]);
    expect(await jobs()).toEqual([{ told: false, waiting: true }]);
  });
});

it('los de una nota: pendientes, por fecha y solo los propios', async () => {
  const noteId = await newNote(user);
  const second = await make({ noteId, dateTime: new Date('2026-01-16T17:00:00Z') });
  const first = await make({ noteId });
  await make({ noteId, statusId: 2 });
  await make();
  expect((await service.ofNote(user, noteId)).map(r => r.id)).toEqual([first.id, second.id]);
  expect(await service.ofNote(stranger, noteId)).toEqual([]);
});

it('nadie toca los de otra cuenta', async () => {
  const { id } = await make({ steps: [{ id: 'a', text: 'a', done: false }] });
  const notFound = { statusCode: 404 };
  await expect(service.update(stranger, id, { title: 'x' })).rejects.toMatchObject(notFound);
  await expect(service.setStatus(stranger, id, 2)).rejects.toMatchObject(notFound);
  await expect(service.setStep(stranger, id, 'a', true)).rejects.toMatchObject(notFound);
  await expect(service.remove(stranger, id)).rejects.toMatchObject(notFound);
  expect(await brief()).toEqual(['01-15 18:00 1']);
});
