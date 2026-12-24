import { describe, expect, it } from 'vitest';
import type { NoteTemplate } from '../../types';
import {
  asTemplate,
  diaryTemplate,
  DIARY_TEXT,
  fillTemplate,
  questionsOf,
  reminderDate,
  reminderText,
  repeatText,
  SAMPLES,
  startedTitle,
} from '../templates';

// En Madrid son las 0:05 del 25; en UTC todavía es 24.
const now = new Date('2026-12-24T23:05:00Z');

describe('rellenar', () => {
  it('pone la fecha y la hora de Madrid', () => {
    expect(fillTemplate('{{fecha}} a las {{hora}}', { now })).toBe('25 de diciembre a las 0:05');
  });

  it('pone cada respuesta en todos sus sitios, y puntos en lo que no se contesta', () => {
    const text = '{{?Destino}} y {{?Destino}}, {{? Hotel }}, {{?Tren}}';
    expect(fillTemplate(text, { answers: { Destino: ' Roma ', Hotel: '  ' } })).toBe(
      'Roma y Roma, ..., ...'
    );
  });

  it('una respuesta con llaves o con dólares se queda como se escribió', () => {
    expect(fillTemplate('{{?A}} {{?B}}', { answers: { A: '{{?B}}', B: '$& $1' } })).toBe(
      '{{?B}} $& $1'
    );
  });

  it('una pregunta que se llama como algo de los objetos no trae nada raro', () => {
    expect(fillTemplate('{{?constructor}}')).toBe('...');
  });

  it('no toca otras llaves', () => {
    expect(fillTemplate('{{otra}} {fecha} {{?}}')).toBe('{{otra}} {fecha} {{?}}');
  });
});

it('las preguntas salen una vez, primero las del título', () => {
  expect(
    questionsOf({
      title: 'Viaje a {{?Destino}}',
      content: '{{?Día}} {{?Destino}} {{fecha}} {{? }}',
    })
  ).toEqual(['Destino', 'Día']);
});

it('el recordatorio cuenta días de Madrid, también al cambiar la hora', () => {
  expect(reminderDate({ days: 1, time: '09:00' }, now).toISOString()).toBe(
    '2026-12-26T08:00:00.000Z'
  );
  expect(
    reminderDate({ days: 7, time: '09:00' }, new Date('2026-03-25T12:00:00Z')).toISOString()
  ).toBe('2026-04-01T07:00:00.000Z');
});

it('al guardar una nota como plantilla solo se desmarcan las casillas', () => {
  expect(asTemplate('- [x] Uno\n  1. [X] Dos\n- [ ] Tres\n[x] no\n- [x](enlace)')).toBe(
    '- [ ] Uno\n  1. [ ] Dos\n- [ ] Tres\n[x] no\n- [x](enlace)'
  );
});

it('la nota del día usa la suya o, si no la hay, la que viene con la app', () => {
  const mine: NoteTemplate = { ...DIARY_TEXT, id: 'd', isDiary: true, version: 3, content: 'Mía' };
  expect(diaryTemplate([])).toMatchObject({ content: DIARY_TEXT.content, version: 0 });
  expect(diaryTemplate([{ ...mine, id: 'x', isDiary: false }, mine])).toBe(mine);
});

it('las de muestra no llevan huecos que no se rellenen', () => {
  for (const sample of SAMPLES)
    expect(fillTemplate(`${sample.title}\n${sample.content}`, { now })).not.toMatch(/\{\{|\}\}/);
});

it.each([
  ['Viaje a {{?Destino}}', { Destino: 'Roma' }, 'Viaje a Roma'],
  ['Viaje a {{?Destino}}', {}, 'Viaje'],
  ['Reunión con {{?Con quién}}', { 'Con quién': ' ' }, 'Reunión'],
  ['{{?Tema}}, {{fecha}}', {}, '..., 25 de diciembre'],
  ['{{?Tema}}', {}, ''],
])('el título «%s» con %o queda «%s»', (title, answers, expected) => {
  expect(startedTitle(title, answers as Record<string, string>, now)).toBe(expected);
});

it('dice cuándo avisa y cada cuánto se empieza', () => {
  expect(reminderText({ days: 0, time: '18:00' })).toBe('El mismo día, 18:00');
  expect(reminderText({ days: 12, time: '09:00' })).toBe('A los 12 días, 9:00');
  expect(repeatText({ every: 'daily', day: null, time: '09:00' })).toMatch(/9:00$/);
  expect(repeatText({ every: 'weekly', day: 7, time: '18:30' })).toMatch(/domingo.*18:30$/i);
  expect(repeatText({ every: 'monthly', day: 31, time: '18:30' })).toMatch(/31.*18:30$/);
});
