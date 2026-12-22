import { expect, it } from 'vitest';
import { formatDateForInput, formatDateTimeForInput } from '../dateFormatter';

it('G1 un año a medio escribir conserva las cuatro cifras que pide el campo', () => {
  const date = new Date('0002-12-24T12:00:00');
  expect(formatDateForInput(date)).toBe('0002-12-24');
  expect(formatDateTimeForInput(date)).toBe('0002-12-24T12:00');
});
