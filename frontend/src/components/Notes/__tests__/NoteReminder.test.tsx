import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { useNoteReminders } from '../../../hooks/useNoteReminders';
import NoteReminder from '../NoteReminder';
import { NoteReminders } from '../NoteReminders';
import { FoldersProvider } from '../../../contexts/FoldersContext';
import { NEW_REMINDER, useOpenReminder } from '../../../hooks/useOpenReminder';
import { calendarService, noteService } from '../../../services/api';
import type { Reminder } from '../../../types';
import type { ReminderDraft } from '../../Reminders/reminderForm';

vi.mock('../../../services/api', () => ({
  noteService: { getGroups: vi.fn(), getNotes: vi.fn() },
  calendarService: {
    createReminder: vi.fn(),
    updateReminder: vi.fn(),
    getNoteReminders: vi.fn(),
  },
}));

const FromNote = () => {
  const opened = useOpenReminder();
  const data = useNoteReminders('nota-1');
  const [draft, setDraft] = useState<ReminderDraft | null>(null);
  return (
    <>
      <NoteReminders
        noteId="nota-1"
        data={data}
        onOpen={opened.open}
        onNew={next => {
          setDraft(next);
          opened.open(NEW_REMINDER);
        }}
      />
      {opened.id && (
        <NoteReminder opened={opened} noteId="nota-1" title="Receta" draft={draft} data={data} />
      )}
    </>
  );
};

const saved = (more: Partial<Reminder> = {}): Reminder => ({
  id: 'r1',
  title: 'Comprar harina',
  description: null,
  dateTime: new Date(2099, 0, 5, 10),
  hasTime: true,
  noticeBefore: null,
  statusId: 1,
  sendEmail: false,
  sendPush: false,
  snoozedUntil: null,
  folderId: null,
  steps: [],
  repeat: null,
  seriesId: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  noteId: 'nota-1',
  note: { id: 'nota-1', title: 'Receta', content: null, isDeleted: false },
  ...more,
});

const show = (search = '') =>
  render(
    <MemoryRouter initialEntries={[`/notes?note=nota-1${search}`]}>
      <FoldersProvider account="u">
        <FromNote />
      </FoldersProvider>
    </MemoryRouter>
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(noteService.getGroups).mockResolvedValue({ groups: [] });
  vi.mocked(calendarService.getNoteReminders).mockResolvedValue([]);
});

it('crear desde una nota lleva su nombre y la deja enlazada', async () => {
  vi.mocked(calendarService.createReminder).mockResolvedValue(saved());
  show('&reminder=nuevo');
  expect(screen.getByLabelText('Título del recordatorio')).toHaveValue('Receta');
  await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(calendarService.createReminder).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Receta', noteId: 'nota-1' })
  );
});

it('se añade uno escribiendo en la nota y aparece en su lista', async () => {
  vi.mocked(calendarService.createReminder).mockResolvedValue(saved());
  show();
  await userEvent.type(await screen.findByLabelText('Nuevo recordatorio'), 'Comprar harina');
  await userEvent.click(screen.getByRole('button', { name: 'Añadir' }));
  expect(await screen.findByText('Comprar harina')).toBeVisible();
  expect(calendarService.createReminder).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Comprar harina', noteId: 'nota-1', hasTime: false })
  );
});

it('quitarle la nota lo saca de la lista', async () => {
  vi.mocked(calendarService.getNoteReminders).mockResolvedValue([saved()]);
  vi.mocked(calendarService.updateReminder).mockResolvedValue({
    reminder: saved({ noteId: null, note: null }),
  });
  show('&reminder=r1');
  const title = await screen.findByLabelText('Título del recordatorio');
  expect(title).toHaveValue('Comprar harina');
  await userEvent.type(title, ' integral');
  await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByText('Comprar harina')).toBeNull();
});

it('si no cargan, se dice y se puede reintentar', async () => {
  vi.mocked(calendarService.getNoteReminders).mockRejectedValueOnce(new Error('red'));
  show();
  vi.mocked(calendarService.getNoteReminders).mockResolvedValue([saved()]);
  await userEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
  expect(await screen.findByText('Comprar harina')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});
