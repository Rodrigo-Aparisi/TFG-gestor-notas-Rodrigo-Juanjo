/**
 * Router real de /api/reminders (validación incluida) con la sesión y el servicio simulados:
 * comprueba el contrato HTTP que usa la web. Lo que hace el servicio está en pg/reminderService.
 */
import express from 'express';
import request from 'supertest';
import { ConflictError } from '../errors/AppError';
import { errorHandler } from '../middleware/errorHandler';
import { reminderService } from '../reminders/service';
import reminderRoutes from '../routes/reminderRoutes';

jest.mock('../middleware/auth', () => ({
  authenticateToken: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.user = { id: 'u-1', email: 'u@test.com' };
    next();
  },
}));
jest.mock('../reminders/service', () => ({
  reminderService: {
    create: jest.fn(),
    update: jest.fn(),
    batch: jest.fn(),
    ofNote: jest.fn(),
    setStatus: jest.fn(),
    snooze: jest.fn(),
    setStep: jest.fn(),
    remove: jest.fn(),
    get: jest.fn(),
    pending: jest.fn(),
    done: jest.fn(),
    range: jest.fn(),
    search: jest.fn(),
  },
}));

const service = reminderService as jest.Mocked<typeof reminderService>;
const id = '550e8400-e29b-41d4-a716-446655440000';
const note = '650e8400-e29b-41d4-a716-446655440000';
const base = '/api/reminders';
const app = express();
app.use(express.json());
app.use(base, reminderRoutes);
app.use(errorHandler);

const futureIso = () => new Date(Date.now() + 86400000).toISOString();
beforeEach(() => jest.resetAllMocks());

describe('PATCH /:id/snooze', () => {
  it('pospone hasta una hora o lo deshace, y no admite otra cosa', async () => {
    service.snooze.mockResolvedValue({ id } as never);
    const snooze = (body: object) => request(app).patch(`${base}/${id}/snooze`).send(body);
    const until = futureIso();
    expect((await snooze({ until })).body).toEqual({ reminder: { id } });
    expect(service.snooze).toHaveBeenLastCalledWith('u-1', id, new Date(until));
    await snooze({ until: null });
    expect(service.snooze).toHaveBeenLastCalledWith('u-1', id, null);
    expect((await snooze({})).status).toBe(400);
    expect((await snooze({ until: 'mañana' })).status).toBe(400);
    expect(service.snooze).toHaveBeenCalledTimes(2);
  });
});

describe('POST /', () => {
  it('pasa al servicio todos los campos, con la fecha como instante', async () => {
    const dateTime = futureIso();
    const extras = {
      statusId: 2,
      hasTime: false,
      sendEmail: true,
      sendPush: true,
      noticeBefore: 1,
      folderId: 4,
      noteId: note,
      steps: [{ id: 'a1', text: 'Pedir cita', done: false }],
      repeat: { freq: 'weekly', every: 2, days: [1, 4], until: '2099-12-31' },
    };
    service.create.mockResolvedValue({ id } as never);
    const res = await request(app)
      .post(base)
      .send({ title: ' Dentista ', dateTime, ...extras });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ reminder: { id } });
    expect(service.create).toHaveBeenCalledWith('u-1', {
      title: 'Dentista',
      dateTime: new Date(dateTime),
      ...extras,
    });
  });

  it('deshacer un borrado admite una fecha pasada y dice si el aviso ya salió', async () => {
    service.create.mockResolvedValue({ id } as never);
    const body = { title: 'Dentista', dateTime: '2020-01-01T10:00:00.000Z' };
    const restore = { emailSent: true };
    const res = await request(app)
      .post(base)
      .send({ ...body, restore });
    expect(res.status).toBe(201);
    expect(service.create).toHaveBeenCalledWith(
      'u-1',
      expect.objectContaining({ restore: { emailSent: true, snoozedUntil: null } })
    );
    const wrong = await request(app)
      .post(base)
      .send({ ...body, restore: {} });
    expect(wrong.status).toBe(400);
  });

  it('una fecha pasada responde con su código', async () => {
    const res = await request(app)
      .post(base)
      .send({ title: 'Tarde', dateTime: '2020-01-01T10:00:00.000Z' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('REMINDER_IN_PAST');
  });

  const step = { id: 'a', text: 'x', done: false };
  it.each([
    ['estado fuera de 1..3', { statusId: 7 }],
    ['aviso que no existe', { noticeBefore: 30 }],
    ['nota que no es un id', { noteId: 'nota' }],
    ['pasos con id repetido', { steps: [step, step] }],
    ['paso vacío', { steps: [{ ...step, text: '  ' }] }],
    [
      'más de 50 pasos',
      { steps: Array.from({ length: 51 }, (_, i) => ({ ...step, id: `p${i}` })) },
    ],
    ['repetir cada 0', { repeat: { freq: 'daily', every: 0 } }],
    ['ningún día de la semana', { repeat: { freq: 'weekly', every: 1, days: [] } }],
    ['fin que no es una fecha', { repeat: { freq: 'daily', every: 1, until: '2027-02-30' } }],
    ['campo desconocido', { userId: 'otro' }],
  ])('rechaza %s', async (_name, extra) => {
    const res = await request(app)
      .post(base)
      .send({ title: 'Dentista', dateTime: futureIso(), ...extra });
    expect(res.status).toBe(400);
    expect(service.create).not.toHaveBeenCalled();
  });
});

describe('cambios', () => {
  it('PUT acepta una fecha pasada, no añade lo que no viene y devuelve la siguiente', async () => {
    service.update.mockResolvedValue({ reminder: { id }, next: { id: note } } as never);
    const res = await request(app)
      .put(`${base}/${id}`)
      .send({ title: 'Dentista', dateTime: '2020-01-01T10:00:00.000Z', statusId: 2 });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ reminder: { id }, next: { id: note } });
    expect(service.update).toHaveBeenCalledWith(
      'u-1',
      id,
      {
        title: 'Dentista',
        dateTime: new Date('2020-01-01T10:00:00.000Z'),
        statusId: 2,
      },
      undefined
    );
  });

  it('PUT solo esta vez lo dice aparte y no admite cambiar la repetición', async () => {
    service.update.mockResolvedValue({ reminder: { id } } as never);
    const put = (body: object) => request(app).put(`${base}/${id}`).send(body);
    expect((await put({ title: 'x', scope: 'one' })).status).toBe(200);
    expect(service.update).toHaveBeenCalledWith('u-1', id, { title: 'x' }, 'one');
    expect((await put({ repeat: null, scope: 'one' })).status).toBe(400);
    expect((await put({ title: 'x', scope: 'all' })).status).toBe(400);
  });

  it('PUT distingue quitar la repetición de no tocarla', async () => {
    service.update.mockResolvedValue({ reminder: { id } } as never);
    await request(app).put(`${base}/${id}`).send({ repeat: null });
    await request(app).put(`${base}/${id}`).send({ title: 'Otro' });
    expect(service.update.mock.calls.map(call => call[2])).toEqual([
      { repeat: null },
      { title: 'Otro' },
    ]);
  });

  it('PATCH del estado devuelve la vez que se ha quitado y conserva el código de un conflicto', async () => {
    service.setStatus.mockResolvedValueOnce({ reminder: { id }, removedId: note } as never);
    const undone = await request(app).patch(`${base}/${id}/status`).send({ statusId: 1 });
    expect(undone.body).toEqual({ reminder: { id }, removedId: note });
    expect(service.setStatus).toHaveBeenCalledWith('u-1', id, 1);

    service.setStatus.mockRejectedValueOnce(
      new ConflictError('Ya no toca', 'REMINDER_NOT_CURRENT')
    );
    const conflict = await request(app).patch(`${base}/${id}/status`).send({ statusId: 2 });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('REMINDER_NOT_CURRENT');
  });

  it('PATCH de un paso manda solo ese paso', async () => {
    service.setStep.mockResolvedValue({ id } as never);
    const res = await request(app).patch(`${base}/${id}/steps/a1`).send({ done: true });
    expect(res.body).toEqual({ reminder: { id } });
    expect(service.setStep).toHaveBeenCalledWith('u-1', id, 'a1', true);
  });

  it('DELETE pasa qué se borra de la serie y rechaza otra cosa', async () => {
    service.remove.mockResolvedValue({ next: { id: note }, emailSent: true } as never);
    const one = await request(app).delete(`${base}/${id}?scope=one`);
    expect(one.body).toEqual({
      message: 'Recordatorio eliminado',
      next: { id: note },
      emailSent: true,
    });
    expect(service.remove).toHaveBeenCalledWith('u-1', id, 'one');
    expect((await request(app).delete(`${base}/${id}?scope=todo`)).status).toBe(400);
    expect(service.remove).toHaveBeenCalledTimes(1);
  });
});

describe('POST /batch', () => {
  const other = '750e8400-e29b-41d4-a716-446655440000';
  const move = { id: other, dateTime: '2020-01-01T10:00:00.000Z', hasTime: true, noticeBefore: 15 };
  const post = (items: unknown) =>
    request(app)
      .post(base + '/batch')
      .send({ items });

  it('pasa estados y fechas, también pasadas, y devuelve los cambios', async () => {
    service.batch.mockResolvedValue([{ reminder: { id } }] as never);
    const res = await post([{ id, statusId: 2 }, move]);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ changes: [{ reminder: { id } }] });
    expect(service.batch).toHaveBeenCalledWith('u-1', [
      { id, statusId: 2 },
      { ...move, dateTime: new Date(move.dateTime) },
    ]);
  });

  it('la fecha que se espera también llega como instante', async () => {
    service.batch.mockResolvedValue([]);
    const { id: _id, ...expected } = move;
    expect((await post([{ ...move, expected }])).status).toBe(200);
    const dateTime = new Date(move.dateTime);
    expect(service.batch).toHaveBeenCalledWith('u-1', [
      { ...move, dateTime, expected: { ...expected, dateTime } },
    ]);
  });

  it.each([
    ['vacío', []],
    [
      'repetidos, aunque cambien las mayúsculas',
      [
        { id, statusId: 2 },
        { id: id.toUpperCase(), statusId: 1 },
      ],
    ],
    ['estado y fecha a la vez', [{ ...move, statusId: 2 }]],
    ['otros campos', [{ id, statusId: 2, title: 'x' }]],
    ['más de mil', Array.from({ length: 1001 }, () => ({ id, statusId: 2 }))],
  ])('rechaza %s', async (_name, items) => {
    expect((await post(items)).status).toBe(400);
    expect(service.batch).not.toHaveBeenCalled();
  });
});

describe('lecturas', () => {
  it('los de una nota, que ha de ser un id', async () => {
    service.ofNote.mockResolvedValue([{ id }] as never);
    const res = await request(app).get(`${base}/note/${note}`);
    expect(res.body).toEqual({ reminders: [{ id }] });
    expect(service.ofNote).toHaveBeenCalledWith('u-1', note);
    expect((await request(app).get(`${base}/note/x`)).status).toBe(400);
  });

  it('uno solo, por su id', async () => {
    service.get.mockResolvedValue({ id } as never);
    expect((await request(app).get(`${base}/${id}`)).body).toEqual({ reminder: { id } });
    expect(service.get).toHaveBeenCalledWith('u-1', id);
    expect((await request(app).get(`${base}/perdido`)).status).toBe(400);
  });

  it('las rutas fijas no se leen como un id', async () => {
    service.pending.mockResolvedValue({ reminders: [], more: false });
    service.done.mockResolvedValue({ reminders: [], next: null });
    service.search.mockResolvedValue([]);
    expect((await request(app).get(`${base}/pending`)).body).toEqual({
      reminders: [],
      more: false,
    });
    expect((await request(app).get(`${base}/done`)).body).toEqual({ reminders: [], next: null });
    expect(service.done).toHaveBeenCalledWith('u-1', null);
    expect((await request(app).get(`${base}/search?query=%20luz%20`)).status).toBe(200);
    expect(service.search).toHaveBeenCalledWith('u-1', 'luz', undefined, undefined);
  });

  it('completados acepta su propio cursor y rechaza uno inventado', async () => {
    service.done.mockResolvedValue({ reminders: [], next: null });
    const cursor = `2026-12-23T10:00:00.123456_${id}`;
    expect((await request(app).get(`${base}/done?cursor=${cursor}`)).status).toBe(200);
    expect(service.done).toHaveBeenCalledWith('u-1', cursor);
    for (const bad of ['x', `2026-13-45T10:00:00.123456_${id}`, `${cursor}'`]) {
      expect(
        (
          await request(app)
            .get(base + '/done')
            .query({ cursor: bad })
        ).status
      ).toBe(400);
    }
    expect(service.done).toHaveBeenCalledTimes(1);
  });

  it('el rango pasa instantes y exige que acabe después de empezar', async () => {
    service.range.mockResolvedValue([]);
    const [startDate, endDate] = ['2026-12-21T23:00:00.000Z', '2026-12-28T23:00:00.000Z'];
    expect((await request(app).get(base).query({ startDate, endDate })).status).toBe(200);
    expect(service.range).toHaveBeenCalledWith('u-1', new Date(startDate), new Date(endDate));
    const backwards = await request(app)
      .get(base)
      .query({ startDate: endDate, endDate: startDate });
    expect(backwards.status).toBe(400);
  });
});
