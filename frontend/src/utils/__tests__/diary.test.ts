import { describe, expect, it } from 'vitest';
import type { Note } from '../../types';
import {
  dayExcerpt,
  bring,
  createdOn,
  dayLabel,
  diaryNoteId,
  jot,
  leftOver,
  noteOfDay,
  writtenBefore,
  yearBefore,
} from '../diary';
import { DIARY_TEXT } from '../templates';

const EMPTY = DIARY_TEXT.content;
const note = (id: string, fields: Partial<Note>) => ({ id, title: '', ...fields }) as Note;

it('el día se llama como se dice', () => {
  const today = '2026-12-31';
  expect(
    ['2026-12-31', '2026-12-30', '2027-01-01', '2026-05-02', '2025-12-31'].map(day =>
      dayLabel(day, today)
    )
  ).toEqual(['Hoy', 'Ayer', 'Mañana', '', '2025']);
});

it('cada cuenta y cada día tienen su id, siempre el mismo', async () => {
  const id = await diaryNoteId('ana', '2026-12-24');
  expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(await diaryNoteId('ana', '2026-12-24')).toBe(id);
  expect(await diaryNoteId('ana', '2026-12-25')).not.toBe(id);
  expect(await diaryNoteId('eva', '2026-12-24')).not.toBe(id);
});

describe('lo que quedó de otro día', () => {
  it('son las casillas sin marcar, con texto, que no están ya hoy', () => {
    const before = '## Hoy\n- [ ] Pan\n- [x] Leche\n- [ ] \n  - [ ] Luz\n- [ ] Pan\n- suelta';
    expect(leftOver(before, '')).toEqual(['Pan', 'Luz']);
    expect(leftOver(before, '- [x] Pan')).toEqual(['Luz']);
  });

  it('sustituye a la casilla vacía o va detrás de la última', () => {
    expect(bring(EMPTY, ['Pan', 'Luz'])).toBe('## Hoy\n- [ ] Pan\n- [ ] Luz\n\n## Apuntes\n');
    expect(bring('## Hoy\n- [x] Uno\n- [ ] Dos\n\n## Apuntes\n- [ ] no', ['Pan'])).toBe(
      '## Hoy\n- [x] Uno\n- [ ] Dos\n- [ ] Pan\n\n## Apuntes\n- [ ] no'
    );
  });

  it('entra aunque no haya casillas, apartados ni texto', () => {
    expect(bring('## Hoy\n\n## Apuntes\n', ['Pan'])).toBe('## Hoy\n- [ ] Pan\n\n## Apuntes\n');
    expect(bring('Un texto', ['Pan'])).toBe('Un texto\n- [ ] Pan');
    expect(bring('', ['Pan'])).toBe('- [ ] Pan');
    expect(bring(EMPTY, [])).toBe(EMPTY);
  });
});

describe('apuntar', () => {
  const at = new Date('2026-12-24T08:05:00Z');

  it('va al final de Apuntes, con su hora', () => {
    expect(jot(EMPTY, ' Llamó\nMarta ', at)).toBe(
      '## Hoy\n- [ ] \n\n## Apuntes\n- 9:05 Llamó Marta\n'
    );
    expect(jot('## Apuntes\n- uno\n\n## Otra\nx', 'dos')).toBe(
      '## Apuntes\n- uno\n- dos\n\n## Otra\nx'
    );
    expect(jot('## Apuntes\n- uno\n- ', 'dos')).toBe('## Apuntes\n- uno\n- dos');
  });

  it('sin ese apartado va al final de la nota', () => {
    expect(jot('', 'uno')).toBe('- uno');
    expect(jot('Un texto\n', 'uno')).toBe('Un texto\n\n- uno');
    expect(jot('- uno', 'dos')).toBe('- uno\n- dos');
  });
});

it('encuentra la nota de un día, la del último escrito antes y las creadas ese día', () => {
  const notes = [
    note('hoy', { diary_day: '2026-12-24', created_at: '2026-12-24T08:00:00Z' }),
    note('lunes', { diary_day: '2026-12-21', created_at: '2026-12-21T08:00:00Z' }),
    note('viejo', { diary_day: '2026-12-01', created_at: '2026-12-01T08:00:00Z' }),
    note('tarde', { created_at: '2026-12-24T20:00:00Z' }),
    // Las 0:30 del 24 en Madrid.
    note('noche', { created_at: '2026-12-23T23:30:00Z' }),
    note('otra', { created_at: '2026-12-24T23:30:00Z' }),
  ];
  expect(noteOfDay(notes, '2026-12-24')?.id).toBe('hoy');
  expect(noteOfDay(notes, '2026-12-23')).toBeUndefined();
  expect(writtenBefore(notes, '2026-12-24')?.id).toBe('lunes');
  expect(writtenBefore(notes, '2026-12-01')).toBeUndefined();
  expect(createdOn(notes, '2026-12-24').map(({ id }) => id)).toEqual(['noche', 'tarde']);
});

it('hace un año es el mismo día, y el 29 de febrero no tiene', () => {
  expect(yearBefore('2026-12-24')).toBe('2025-12-24');
  expect(yearBefore('2028-02-29')).toBeUndefined();
});

it('de un día se recuerdan sus apuntes o, si no hay, lo que tenga escrito', () => {
  expect(dayExcerpt('## Hoy\n- [x] Pan\n\n## Apuntes\n- 9:05 **Nieva**\n- 10:00 Mercado')).toBe(
    '9:05 Nieva 10:00 Mercado'
  );
  expect(dayExcerpt('## Hoy\n\nFuimos al monte')).toBe('Fuimos al monte');
});
