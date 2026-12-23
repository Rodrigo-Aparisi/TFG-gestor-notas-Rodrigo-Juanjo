import { expect, it } from 'vitest';
import { withSaved } from '../savedNote';

const image = { id: 'i1', url: '/uploads/i1.png' };
const rows = [
  { id: 'a', title: 'A', version: 3, attachments: [image] },
  { id: 'b', title: 'B', version: 1, attachments: [] },
];

it('pone lo guardado en su nota y conserva las imágenes si no vienen', () => {
  const [a, b] = withSaved(rows, { id: 'a', title: 'A nueva', version: 4 });
  expect(a).toEqual({ id: 'a', title: 'A nueva', version: 4, attachments: [image] });
  expect(b).toBe(rows[1]);
});

it('una respuesta que llega tarde no pisa una versión posterior', () => {
  expect(withSaved(rows, { id: 'a', title: 'A vieja', version: 2 })).toEqual(rows);
});

it('sin número de versión se acepta lo que diga el servidor', () => {
  expect(withSaved(rows, { id: 'a', title: 'A nueva' })[0]!.title).toBe('A nueva');
});
