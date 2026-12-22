import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, it, expect, vi } from 'vitest';
import Reminders from '../Reminders';
import api, { calendarService } from '../../services/api';
import toast from 'react-hot-toast';
vi.mock('../../services/api', () => ({
  default: { get: vi.fn() },
  calendarService: {
    getReminders: vi.fn(),
    createReminder: vi.fn(),
    updateReminder: vi.fn(),
    deleteReminder: vi.fn(),
  },
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../components/Reminders/WeekView', () => ({
  default: ({
    onShowMore,
    onReminderClick,
    reminders,
  }: {
    onShowMore: (d: Date) => void;
    onReminderClick: (r: unknown, e: React.MouseEvent) => void;
    reminders: unknown[];
  }) => (
    <>
      <button onClick={() => onShowMore(new Date(2030, 0, 31))}>Abrir día</button>
      <button onClick={e => onReminderClick(reminders[0], e)}>Abrir detalle</button>
    </>
  ),
}));
const reminder = {
  id: 'r',
  title: 'Reunión',
  description: 'Texto',
  dateTime: new Date(2030, 0, 31, 12),
  statusId: 2,
  hasTime: false,
  sendEmail: true,
};
beforeEach(() => {
  vi.mocked(calendarService.getReminders).mockResolvedValue({ reminders: [reminder] });
  vi.mocked(calendarService.createReminder).mockResolvedValue({ reminder });
  vi.mocked(calendarService.updateReminder).mockResolvedValue({ reminder });
  vi.mocked(calendarService.deleteReminder).mockResolvedValue({});
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
const mount = (url = '/reminders') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Reminders />
    </MemoryRouter>
  );
it('R1 R11 dos creaciones conservan el día visible y avisan', async () => {
  mount();
  await screen.findByText('Abrir día');
  fireEvent.change(screen.getByLabelText('Fecha del recordatorio'), {
    target: { value: '2030-01-31' },
  });
  for (const title of ['Primero', 'Segundo']) {
    fireEvent.change(screen.getByLabelText('Título del recordatorio'), {
      target: { value: title },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear Recordatorio' }));
    await waitFor(() => expect(screen.getByLabelText('Título del recordatorio')).toHaveValue(''));
  }
  expect(
    vi.mocked(calendarService.createReminder).mock.calls.map(([r]) => r.dateTime.getDate())
  ).toEqual([31, 31]);
  expect(toast.success).toHaveBeenCalledTimes(2);
});
it('R8 URL abre el día solicitado', async () => {
  mount('/reminders?date=2030-01-31');
  expect(await screen.findByRole('dialog', { name: 'Recordatorios del día' })).toHaveTextContent(
    'jueves, 31 de enero'
  );
  expect(screen.getByLabelText('Fecha del recordatorio')).toHaveValue('2030-01-31');
});
it('R9 R10 editar desde el día conserva estado y correo', async () => {
  mount();
  fireEvent.click(await screen.findByText('Abrir día'));
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Recordatorios del día' })).getByText('Editar')
  );
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() =>
    expect(calendarService.updateReminder).toHaveBeenCalledWith(
      'r',
      expect.objectContaining({ statusId: 2, sendEmail: true })
    )
  );
  expect(toast.success).toHaveBeenCalled();
});
it('R4 eliminar desde el día confirma una sola vez', async () => {
  mount();
  fireEvent.click(await screen.findByText('Abrir día'));
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Recordatorios del día' })).getByText('Eliminar')
  );
  await waitFor(() => expect(calendarService.deleteReminder).toHaveBeenCalledOnce());
  expect(window.confirm).toHaveBeenCalledOnce();
  expect(toast.success).toHaveBeenCalled();
});
it('R2 eliminar el detalle devuelve el desplazamiento', async () => {
  mount();
  fireEvent.click(await screen.findByText('Abrir detalle'));
  expect(document.body.style.overflow).toBe('hidden');
  fireEvent.click(
    within(screen.getByRole('dialog', { name: 'Detalle del recordatorio' })).getByText('Eliminar')
  );
  await waitFor(() => expect(document.body.style.overflow).toBe(''));
});
it('R3 V3 crear con error estructurado muestra castellano', async () => {
  vi.mocked(calendarService.createReminder).mockRejectedValue({
    response: { data: { error: { code: 'REMINDER_IN_PAST', message: 'Esa hora ya ha pasado' } } },
  });
  mount();
  fireEvent.change(screen.getByLabelText('Título del recordatorio'), {
    target: { value: 'Pasado' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Crear Recordatorio' }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Esa hora ya ha pasado'));
});
it('R3 fallo de borrar avisa y conserva el detalle', async () => {
  vi.mocked(calendarService.deleteReminder).mockRejectedValue(new Error('fallo'));
  mount();
  fireEvent.click(await screen.findByText('Abrir detalle'));
  fireEvent.click(within(screen.getByRole('dialog')).getByText('Eliminar'));
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(screen.getByRole('dialog')).toBeVisible();
});
it('R7 buscador consulta todo el servidor', async () => {
  vi.mocked(api.get).mockResolvedValue({
    data: { reminders: [{ ...reminder, title: 'Lejano', dateTime: '2040-01-01T12:00:00Z' }] },
  });
  mount();
  await screen.findByText('Abrir día');
  fireEvent.change(screen.getByPlaceholderText(/Buscar/), { target: { value: 'Lejano' } });
  await waitFor(() =>
    expect(api.get).toHaveBeenCalledWith(
      '/reminders/search',
      expect.objectContaining({ params: { query: 'Lejano' } })
    )
  );
  expect(await screen.findByText('Lejano')).toBeVisible();
});
