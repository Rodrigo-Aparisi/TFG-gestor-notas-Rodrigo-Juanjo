import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { linkNotes } from '../../../services/noteLinkSource';
import { noteLinks } from '../../../services/noteLinks';
import type { Note, Reminder } from '../../../types';
import { NotePicker } from '../NotePicker';
import { fieldsOf } from '../reminderForm';

const id = '22222222-2222-4222-8222-222222222222';
const named = (title: string) => linkNotes([{ id, title, content: '' } as Note]);

beforeEach(() => noteLinks.clear());

it('una nota sin título que empieza con un enlace se lee con el nombre de la enlazada', () => {
  named('Maleta');
  const { note } = fieldsOf({
    title: 'Viaje',
    dateTime: new Date(2026, 11, 23),
    note: { id: 'n1', title: null, content: `Ver [[${id}]]\nmás`, isDeleted: false },
    steps: [],
  } as unknown as Reminder);
  render(
    <MemoryRouter>
      <NotePicker note={note} openable onChange={vi.fn()} />
    </MemoryRouter>
  );
  expect(screen.getByRole('link', { name: 'Ver Maleta' })).toBeInTheDocument();
  act(() => named('Equipaje'));
  expect(screen.getByRole('link', { name: 'Ver Equipaje' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Quitar la nota Ver Equipaje' })).toBeInTheDocument();
});
