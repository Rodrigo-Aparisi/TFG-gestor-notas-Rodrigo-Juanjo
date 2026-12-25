import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { Note } from '../../../types';
import { NoteSearch } from '../NoteSearch';

it('encuentra la nota con las palabras en cualquier orden, y los signos tal cual', async () => {
  const notes = [
    { id: 'a', title: 'Camión', content: 'La canción del verano' },
    { id: 'b', title: 'Compra', content: '- [ ] pan' },
  ] as Note[];
  render(<NoteSearch notes={notes} onPick={vi.fn()} />);
  const search = screen.getByRole('searchbox', { name: 'Buscar la nota' });
  const names = () => screen.queryAllByRole('listitem').map(item => item.textContent);
  await userEvent.type(search, 'verano camion');
  expect(names()).toEqual(['Camión']);
  await userEvent.type(search, ' invierno');
  expect(names()).toEqual([]);
  await userEvent.clear(search);
  await userEvent.type(search, '[[ ]');
  expect(names()).toEqual(['Compra']);
});
