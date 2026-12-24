/** La pantalla que abre un aviso: solo la API es de mentira. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast, { Toaster } from 'react-hot-toast';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ReminderPage from '../Reminder';
import { FoldersProvider } from '../../contexts/FoldersContext';
import { calendarService, noteService } from '../../services/api';
import type { Reminder } from '../../types';

vi.mock('../../services/api', () => ({
  noteService: { getGroups: vi.fn(), getNotes: vi.fn() },
  calendarService: {
    getReminder: vi.fn(),
    updateReminderStatus: vi.fn(),
    snoozeReminder: vi.fn(),
  },
}));
const api = vi.mocked(calendarService);

// Miércoles, 9 de enero de 2030, a las diez.
const NOW = new Date(2030, 0, 9, 10);
const dentist: Reminder = {
  id: 'r1',
  title: 'Llamar al dentista',
  description: null,
  dateTime: NOW,
  hasTime: true,
  sendEmail: false,
  sendPush: true,
  snoozedUntil: null,
  statusId: 1,
  noticeBefore: 0,
  folderId: 7,
  noteId: null,
  note: null,
  steps: [],
  seriesId: null,
  repeat: null,
  createdAt: NOW,
  updatedAt: NOW,
};
const show = () =>
  render(
    <MemoryRouter initialEntries={['/reminder/r1']}>
      <FoldersProvider account="u">
        <Routes>
          <Route path="/reminder/:id" element={<ReminderPage />} />
          <Route path="/reminders" element={<p>La lista</p>} />
        </Routes>
      </FoldersProvider>
      <Toaster />
    </MemoryRouter>
  );
const button = (name: string) => screen.findByRole('button', { name });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  vi.mocked(noteService.getGroups).mockResolvedValue({
    groups: [{ id: '7', name: 'Casa', color: '#336699' }],
  });
  api.getReminder.mockResolvedValue(dentist);
});
afterEach(() => {
  cleanup();
  toast.remove();
  vi.useRealTimers();
});

test('enseña qué, cuándo y dónde; Hecho lo completa y vuelve a la lista', async () => {
  api.updateReminderStatus.mockResolvedValue({ reminder: { ...dentist, statusId: 2 } } as never);
  show();
  expect(await screen.findByRole('heading', { name: 'Llamar al dentista' })).toBeVisible();
  expect(await screen.findByText('Hoy, 10:00 · Casa')).toBeVisible();
  await userEvent.click(await button('Hecho'));
  expect(await screen.findByText('La lista')).toBeVisible();
  expect(api.updateReminderStatus).toHaveBeenCalledExactlyOnceWith('r1', 2);
  expect(screen.getByRole('button', { name: 'Deshacer' })).toBeInTheDocument();
});

test('posponer una hora cuenta desde ahora y vuelve a la lista', async () => {
  const until = new Date(2030, 0, 9, 11);
  api.snoozeReminder.mockResolvedValue({ ...dentist, snoozedUntil: until });
  show();
  await userEvent.click(await button('En 1 hora'));
  expect(await screen.findByText('La lista')).toBeVisible();
  expect(api.snoozeReminder).toHaveBeenCalledExactlyOnceWith('r1', until);
});

test('otro momento no puede haber pasado', async () => {
  const until = new Date(2030, 0, 11, 18, 30);
  api.snoozeReminder.mockResolvedValue({ ...dentist, snoozedUntil: until });
  show();
  const send = await button('Recordármelo entonces');
  const field = screen.getByLabelText('Otro momento');
  await userEvent.click(send);
  expect(screen.getByRole('alert')).toHaveTextContent('Elige el día y la hora');
  fireEvent.change(field, { target: { value: '2030-01-09T09:00' } });
  await userEvent.click(send);
  expect(screen.getByRole('alert')).toHaveTextContent('Ese momento ya ha pasado');
  expect(api.snoozeReminder).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: '2030-01-11T18:30' } });
  await userEvent.click(send);
  expect(await screen.findByText('La lista')).toBeVisible();
  expect(api.snoozeReminder).toHaveBeenCalledExactlyOnceWith('r1', until);
});

test('si no se puede guardar, se queda y lo dice', async () => {
  api.snoozeReminder.mockRejectedValue({
    isAxiosError: true,
    response: { status: 500, data: { error: { code: 'INTERNAL_ERROR' } } },
  });
  show();
  await userEvent.click(await button('Mañana, 9:00'));
  expect(await screen.findByText(/No se pudo posponer/)).toBeInTheDocument();
  expect(screen.queryByText('La lista')).toBeNull();
  await waitFor(async () => expect(await button('Hecho')).toBeEnabled());
});

test('de noche no ofrece las nueve de la noche', async () => {
  vi.setSystemTime(new Date(2030, 0, 9, 21, 5));
  show();
  await button('En 1 hora');
  expect(screen.queryByRole('button', { name: 'Hoy, 21:00' })).toBeNull();
});

test('uno ya hecho se puede volver a poner pendiente, sin posponer', async () => {
  api.getReminder.mockResolvedValue({ ...dentist, statusId: 2 });
  api.updateReminderStatus.mockResolvedValue({ reminder: dentist } as never);
  show();
  expect(await screen.findByText('Ya está hecho.')).toBeVisible();
  expect(screen.queryByText('Recordármelo más tarde')).toBeNull();
  await userEvent.click(await button('Volver a ponerlo pendiente'));
  expect(await button('Hecho')).toBeVisible();
});

test('si ya no existe lo dice; si no carga, deja reintentar', async () => {
  api.getReminder.mockRejectedValueOnce(new Error('no'));
  api.getReminder.mockRejectedValueOnce({ isAxiosError: true, response: { status: 404 } });
  show();
  await userEvent.click(await button('Reintentar'));
  expect(await screen.findByText(/ya no existe/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Volver' })).toHaveAttribute('href', '/reminders');
});
