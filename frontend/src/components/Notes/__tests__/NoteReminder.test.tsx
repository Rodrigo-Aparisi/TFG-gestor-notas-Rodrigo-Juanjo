import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import NoteReminder from '../NoteReminder';
import { FoldersProvider } from '../../../contexts/FoldersContext';
import { useOpenReminder } from '../../../hooks/useOpenReminder';
import { calendarService, noteService } from '../../../services/api';
import type { Reminder } from '../../../types';

vi.mock('../../../services/api', () => ({
  noteService: { getGroups: vi.fn(), getNotes: vi.fn() },
  calendarService: { createReminder: vi.fn() },
}));

const FromNote = () => {
  const opened = useOpenReminder();
  return opened.id ? <NoteReminder opened={opened} noteId="nota-1" title="Receta" /> : null;
};

it('crear desde una nota lleva su nombre y la deja enlazada', async () => {
  vi.mocked(noteService.getGroups).mockResolvedValue({ groups: [] });
  vi.mocked(calendarService.createReminder).mockResolvedValue({} as Reminder);
  render(
    <MemoryRouter initialEntries={['/notes?note=nota-1&reminder=nuevo']}>
      <FoldersProvider account="u">
        <FromNote />
      </FoldersProvider>
    </MemoryRouter>
  );
  expect(screen.getByLabelText('Título del recordatorio')).toHaveValue('Receta');
  await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(calendarService.createReminder).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Receta', noteId: 'nota-1' })
  );
});
