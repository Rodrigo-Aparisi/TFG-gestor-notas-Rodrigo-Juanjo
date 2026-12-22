import { describe, expect, it } from 'vitest';
import { columnsFor, noteColumns } from '../noteColumns';

describe('columnsFor', () => {
  it.each([
    [360, 1],
    [768, 2],
    [820, 1],
    [1024, 2],
    [1280, 3],
    [1440, 4],
    [1920, 5],
  ])('a %i px pone %i columnas', (width, columns) => {
    expect(columnsFor(width)).toBe(columns);
  });

  it('el corte incluye su propio ancho y el píxel siguiente ya no', () => {
    const cut = Math.max(...Object.keys(noteColumns).map(Number).filter(Boolean));
    expect(columnsFor(cut)).toBe(noteColumns[cut]);
    expect(columnsFor(cut + 1)).toBe(noteColumns.default);
  });
});
