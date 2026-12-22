import * as confirmDialogs from '../../utils/confirmDialog';
import React from 'react';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, it, expect, vi } from 'vitest';
import Reminders from '../Reminders';
import api, { calendarService } from '../../services/api';
import toast from 'react-hot-toast';
import { ConfirmHost } from '../../components/ConfirmHost';
import { tokenStore } from '../../services/tokenStore';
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
  vi.spyOn(confirmDialogs, 'confirmDialog').mockResolvedValue(true);
});
const mount = (url = '/reminders') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Reminders />
    </MemoryRouter>
  );
const openForm = () => {
  const button = screen.getByRole('button', { name: 'Nuevo recordatorio' });
  button.focus();
  fireEvent.click(button);
};
const title = () => screen.getByLabelText('Título del recordatorio');
const create = () => fireEvent.click(screen.getByRole('button', { name: 'Crear Recordatorio' }));
it('el formulario se abre con el día elegido y el cursor en el título', async () => {
  mount('/reminders?date=2030-01-31');
  await screen.findByText('Abrir día');
  expect(screen.queryByLabelText('Título del recordatorio')).toBeNull();
  openForm();
  expect(title()).toHaveFocus();
  expect(screen.getByLabelText('Fecha del recordatorio')).toHaveValue('2030-01-31');
  expect(screen.getByRole('dialog', { name: 'Nuevo recordatorio' })).toBeVisible();
});
it('crear cierra el formulario y el siguiente empieza limpio', async () => {
  mount();
  openForm();
  fireEvent.change(title(), { target: { value: 'Primero' } });
  fireEvent.change(screen.getByLabelText('Estado'), { target: { value: '3' } });
  create();
  await waitFor(() => expect(screen.queryByLabelText('Título del recordatorio')).toBeNull());
  expect(calendarService.createReminder).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Primero', statusId: 3 })
  );
  expect(screen.getByRole('button', { name: 'Nuevo recordatorio' })).toHaveFocus();
  openForm();
  expect(title()).toHaveValue('');
  expect(screen.getByLabelText('Estado')).toHaveValue('1');
});
it('si crear falla, el formulario sigue abierto con lo escrito', async () => {
  vi.mocked(calendarService.createReminder).mockRejectedValue(new Error('Sin conexión'));
  mount();
  openForm();
  create();
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Por favor ingresa un título'));
  fireEvent.change(title(), { target: { value: 'No se pierde' } });
  create();
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Sin conexión'));
  expect(title()).toHaveValue('No se pierde');
});
it('cancelar sin haber escrito cierra sin preguntar', async () => {
  mount();
  openForm();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => expect(screen.queryByLabelText('Título del recordatorio')).toBeNull());
  expect(confirmDialogs.confirmDialog).not.toHaveBeenCalled();
});
it('cancelar con algo escrito pregunta y, si no se acepta, lo conserva', async () => {
  vi.mocked(confirmDialogs.confirmDialog).mockResolvedValue(false);
  mount();
  openForm();
  fireEvent.change(title(), { target: { value: 'Me lo quedo' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  });
  expect(confirmDialogs.confirmDialog).toHaveBeenCalledTimes(1);
  expect(title()).toHaveValue('Me lo quedo');
});
it('cancelar cierra el formulario sin crear nada', async () => {
  mount();
  openForm();
  fireEvent.change(title(), { target: { value: 'No quiero' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => expect(screen.queryByLabelText('Título del recordatorio')).toBeNull());
  expect(calendarService.createReminder).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Nuevo recordatorio' })).toHaveFocus();
});
it('la semana sigue a la vista mientras se carga otra vez, aunque esté vacía', async () => {
  vi.mocked(calendarService.getReminders).mockResolvedValue({ reminders: [] });
  mount();
  await screen.findByText('Abrir día');
  vi.mocked(calendarService.getReminders).mockReturnValue(new Promise(() => {}));
  fireEvent.click(screen.getByRole('button', { name: 'Mes siguiente' }));
  expect(screen.getByRole('status', { name: 'Carga de recordatorios' })).toBeInTheDocument();
  expect(screen.getByText('Abrir día')).toBeInTheDocument();
});
it('R1 R11 dos creaciones conservan el día visible y avisan', async () => {
  mount();
  await screen.findByText('Abrir día');
  openForm();
  fireEvent.change(screen.getByLabelText('Fecha del recordatorio'), {
    target: { value: '2030-01-31' },
  });
  for (const text of ['Primero', 'Segundo']) {
    fireEvent.change(title(), { target: { value: text } });
    create();
    await waitFor(() => expect(screen.queryByLabelText('Título del recordatorio')).toBeNull());
    openForm();
    expect(title()).toHaveValue('');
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
  openForm();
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
  expect(confirmDialogs.confirmDialog).toHaveBeenCalledOnce();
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

it('Escape cancela la confirmación y mantiene el detalle del recordatorio', async () => {
  vi.mocked(confirmDialogs.confirmDialog).mockRestore();
  render(<ConfirmHost />);
  mount();
  fireEvent.click(await screen.findByText('Abrir detalle'));
  const detail = screen.getByRole('dialog', { name: 'Detalle del recordatorio' });
  fireEvent.click(within(detail).getByRole('button', { name: 'Eliminar recordatorio' }));
  fireEvent.keyDown(screen.getByRole('button', { name: 'Cancelar' }), { key: 'Escape' });
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Eliminar recordatorio' })).toBeNull()
  );
  expect(detail).toBeVisible();
  expect(document.body.style.overflow).toBe('hidden');
  expect(calendarService.deleteReminder).not.toHaveBeenCalled();
});

it('Escape no descarta los cambios del recordatorio al cancelar la pregunta', async () => {
  vi.mocked(confirmDialogs.confirmDialog).mockRestore();
  render(<ConfirmHost />);
  mount();
  fireEvent.click(await screen.findByText('Abrir detalle'));
  fireEvent.click(screen.getByRole('button', { name: 'Editar recordatorio' }));
  const field = screen.getByRole('textbox', { name: 'Título del recordatorio' });
  fireEvent.change(field, { target: { value: 'Cambios pendientes' } });
  field.focus();
  fireEvent.keyDown(field, { key: 'Escape' });
  const question = await screen.findByRole('dialog', { name: 'Descartar cambios' });
  fireEvent.keyDown(within(question).getByRole('button', { name: 'Cancelar' }), { key: 'Escape' });
  expect(screen.getByRole('textbox', { name: 'Título del recordatorio' })).toHaveValue(
    'Cambios pendientes'
  );
  expect(field).toHaveFocus();
  expect(calendarService.updateReminder).not.toHaveBeenCalled();
});

it('no elimina si cambia la sesión durante la pregunta', async () => {
  let answer!: (value: boolean) => void;
  vi.mocked(confirmDialogs.confirmDialog).mockImplementation(
    () =>
      new Promise(resolve => {
        answer = resolve;
      })
  );
  mount();
  fireEvent.click(await screen.findByText('Abrir detalle'));
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar recordatorio' }));
  await act(async () => {
    tokenStore.clear();
    answer(true);
  });
  expect(calendarService.deleteReminder).not.toHaveBeenCalled();
});
it('R3 V3 crear con error estructurado muestra castellano', async () => {
  vi.mocked(calendarService.createReminder).mockRejectedValue({
    response: { data: { error: { code: 'REMINDER_IN_PAST', message: 'Esa hora ya ha pasado' } } },
  });
  mount();
  openForm();
  fireEvent.change(title(), { target: { value: 'Pasado' } });
  create();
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
