import type { Reminder } from '../../../types';
import { atTime } from '../reminderDates';
import {
  errorsIn,
  fieldsOf,
  inputOf,
  newFields,
  noticesFor,
  rebase,
  ReminderFields,
  ruleOf,
  setDay,
  setEvery,
  setFrequency,
  setNotice,
  setTime,
  setVia,
  toggleWeekday,
  usualNotice,
} from '../reminderForm';

// 2026-12-23 es miércoles.
const fields = (more: Partial<ReminderFields> = {}) =>
  newFields({ title: 'Agua', day: '2026-12-23', ...more });
const weekly = (days: number[], until: string | null = null) => ({
  freq: 'weekly' as const,
  every: 1,
  days,
  until,
});
const saved = (more: Partial<Reminder> = {}): Reminder => ({
  id: 'a',
  title: 'Agua',
  description: null,
  dateTime: new Date(2026, 11, 23, 12),
  hasTime: false,
  sendEmail: false,
  sendPush: false,
  snoozedUntil: null,
  statusId: 1,
  noticeBefore: null,
  folderId: null,
  noteId: null,
  note: null,
  steps: [],
  seriesId: null,
  repeat: null,
  createdAt: new Date(2026, 0, 1),
  updatedAt: new Date(2026, 0, 1),
  ...more,
});

it('cambiar la fecha de una serie semanal mueve su único día o suma el nuevo', () => {
  expect(setDay(fields({ repeat: weekly([3]) }), '2026-12-24').repeat?.days).toEqual([4]);
  expect(setDay(fields({ repeat: weekly([1, 3]) }), '2026-12-24').repeat?.days).toEqual([1, 3, 4]);
});

it('una fecha posterior al fin de la serie quita el fin', () => {
  const ending = fields({ repeat: weekly([3], '2026-12-30') });
  expect(setDay(ending, '2026-12-30').repeat?.until).toBe('2026-12-30');
  expect(setDay(ending, '2027-01-06').repeat?.until).toBeNull();
});

it('quitar el día de la fecha la lleva al siguiente marcado y el último no se quita', () => {
  const next = toggleWeekday(fields({ repeat: weekly([1, 3]) }), 3);
  expect(next).toMatchObject({ day: '2026-12-28', repeat: { days: [1] } });
  expect(toggleWeekday(next, 1)).toBe(next);
});

it('en una serie de todo el día solo ofrece avisos que caben entre una vez y la siguiente', () => {
  const values = (now: ReminderFields) => noticesFor(now).map(([before]) => before);
  expect(values(fields())).toEqual([0, 1, 7]);
  expect(values(setFrequency(fields(), 'daily'))).toEqual([0]);
  expect(values(setFrequency(fields(), 'weekly'))).toEqual([0, 1]);
  expect(values(setFrequency(fields(), 'monthly'))).toEqual([0, 1, 7]);
  expect(values(setFrequency(fields({ time: '09:00' }), 'daily'))).toEqual([0, 15, 60, 1440]);
});

it('si el aviso elegido deja de caber, cae al más largo que cabe', () => {
  const week = setFrequency(fields({ notice: 7 }), 'weekly');
  expect(week.notice).toBe(1);
  expect(setFrequency(week, 'daily').notice).toBe(0);
  expect(setEvery(setFrequency(fields({ notice: 1 }), 'daily'), 0).repeat?.every).toBe(1);
});

it('poner o quitar la hora traduce el aviso y respeta no querer correo', () => {
  expect(setTime(fields({ notice: 1 }), '09:00').notice).toBe(1440);
  expect(setTime(fields({ notice: 60, time: '09:00' }), null).notice).toBe(0);
  expect(setTime(fields({ notice: 60, time: '09:00' }), '10:00').notice).toBe(60);
  expect(setTime(fields(), '09:00').notice).toBeNull();
});

it('enseña el aviso que de verdad saldrá cuando no se eligió ninguno', () => {
  expect(fieldsOf(saved({ sendEmail: true })).notice).toBe(1);
  expect(fieldsOf(saved({ sendEmail: true, hasTime: true })).notice).toBe(60);
  expect(fieldsOf(saved({ noticeBefore: 7 })).notice).toBeNull();
});

it('uno nuevo se envía entero, sin repetición si no se pidió', () => {
  const input = inputOf(
    fields({ title: ' Agua ', steps: [{ id: 'x', text: '  ', done: false }] }),
    null
  );
  expect(input).toEqual({
    title: 'Agua',
    description: '',
    dateTime: new Date(2026, 11, 23, 12),
    hasTime: false,
    sendEmail: false,
    sendPush: false,
    folderId: null,
    noteId: null,
    steps: [],
  });
});

it('al editar solo se envía lo que cambia, y con la repetición va siempre su aviso', () => {
  const before = fieldsOf(saved({ sendEmail: true }));
  expect(inputOf(before, before)).toEqual({});
  expect(inputOf({ ...before, folderId: 4 }, before)).toEqual({ folderId: 4 });
  expect(inputOf(setFrequency(before, 'weekly'), before)).toEqual({
    sendEmail: true,
    sendPush: false,
    noticeBefore: 1,
    repeat: { freq: 'weekly', every: 1, days: [3], until: null },
  });
  const series = setFrequency(before, 'daily');
  expect(inputOf({ ...series, repeat: null }, series)).toMatchObject({ repeat: null });
});

it('la vista previa conserva el día 31 de una serie mensual mientras no se cambie la fecha', () => {
  const old = saved({
    dateTime: new Date(2027, 1, 28, 12),
    repeat: { freq: 'monthly', every: 1, days: null, anchorDay: 31, until: null },
  });
  expect(ruleOf(fieldsOf(old), old)?.anchorDay).toBe(31);
  expect(ruleOf(setDay(fieldsOf(old), '2027-02-27'), old)?.anchorDay).toBe(27);
});

it('avisa de lo que falta y de lo que ya pasó solo si se ha movido', () => {
  const now = new Date(2026, 11, 23, 10);
  expect(errorsIn(fields({ title: ' ' }), null, true, now)).toEqual({ title: 'Ponle un título' });
  expect(errorsIn(fields({ day: '2026-12-22' }), null, true, now).when).toBe(
    'Ese día ya ha pasado'
  );
  const late = fields({ time: '09:00' });
  expect(errorsIn(late, null, true, now).when).toBe('Esa hora ya ha pasado');
  expect(errorsIn({ ...late, title: 'Otro' }, late, true, now)).toEqual({});
  expect(errorsIn({ ...late, time: '08:00' }, late, false, now)).toEqual({});
});

describe('cuando llega una versión nueva con el editor abierto', () => {
  const series = saved({
    seriesId: 's',
    repeat: { freq: 'daily', every: 1, days: null, until: null, anchorDay: 23 },
    steps: [
      { id: '1', text: 'Uno', done: false },
      { id: '2', text: 'Dos', done: false },
    ],
  });
  const before = fieldsOf(series);

  it('conserva lo escrito y toma lo demás', () => {
    const fresh = { ...series, title: 'Agua fría', folderId: 7 };
    const mine = { ...before, description: 'Dos vasos', folderId: 3 };
    expect(rebase(mine, before, fresh)).toEqual({ ...mine, title: 'Agua fría' });
  });

  it('una vez que ya no es la viva deja de poder repetirse', () => {
    const mine = { ...before, repeat: { ...before.repeat!, every: 2 } };
    expect(rebase(mine, before, { ...series, repeat: null }).repeat).toBeNull();
  });

  it('un paso hecho en otro sitio sigue hecho aunque aquí se cambien los textos', () => {
    const [one, two] = before.steps;
    const mine = {
      ...before,
      steps: [
        { ...two, done: true },
        { ...one, text: 'Uno bis' },
      ],
    };
    const fresh = { ...series, steps: [{ ...one, done: true }, two] };
    expect(rebase(mine, before, fresh).steps).toEqual([
      { ...two, done: true },
      { ...one, text: 'Uno bis', done: true },
    ]);
  });
});

it('elegir por dónde y elegir cuándo van juntos: sin vía no hay aviso', () => {
  const both = { push: true, email: true };
  const none = fields();
  expect(setVia(none, { push: true })).toMatchObject({
    notice: 0,
    via: { push: true, email: false },
  });
  expect(setNotice(none, 1, both)).toMatchObject({ notice: 1, via: both });
  const phone = setVia(setNotice(none, 7, both), { email: false });
  expect(phone).toMatchObject({ notice: 7, via: { push: true, email: false } });
  expect(setNotice(phone, 0, both).via).toEqual({ push: true, email: false });
  expect(setVia(phone, { push: false }).notice).toBeNull();
  expect(setNotice(phone, null, both).via).toEqual({ push: false, email: false });
});

it('uno nuevo avisa a su hora por las dos vías si hay un aparato, salvo que ya haya pasado', () => {
  const at = (time: string) => atTime('2026-12-23', time);
  const today = { day: '2026-12-23', time: null };
  const both = { notice: 0, via: { push: true, email: true } };
  expect(usualNotice(today, true, at('08:00'))).toEqual(both);
  expect(usualNotice(today, true, at('10:00')).notice).toBeNull();
  expect(usualNotice({ ...today, time: '18:00' }, true, at('10:00'))).toEqual(both);
  expect(usualNotice({ ...today, time: '18:00' }, false, at('08:00')).notice).toBeNull();
});
