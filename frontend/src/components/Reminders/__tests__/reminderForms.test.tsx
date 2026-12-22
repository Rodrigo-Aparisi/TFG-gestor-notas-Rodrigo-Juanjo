import React, { useState } from 'react';
import userEvent from '@testing-library/user-event';
import MiniCalendar from '../MiniCalendar';
import ReminderDashboard from '../ReminderDashboard';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import api from '../../../services/api';
import ReminderDetail from '../ReminderDetail';
import ReminderForm from '../ReminderForm';
import { EditingReminder, Reminder } from '../../../types';
const reminder = {
  id: 'r',
  title: 'Título',
  description: '',
  dateTime: new Date(2026, 0, 31, 10),
  statusId: 1,
  hasTime: true,
  sendEmail: false,
} as Reminder;
function View() {
  const [editing, setEditing] = useState<EditingReminder | null>({
    ...reminder,
    description: '',
  });
  return (
    <ReminderDetail
      focusedReminder={reminder}
      editingReminder={editing}
      editingStatus={1}
      setEditingReminder={setEditing}
      setEditingStatus={vi.fn()}
      handleSaveReminder={vi.fn()}
      handleDeleteReminder={vi.fn()}
      handleCloseReminder={vi.fn()}
      isFromPopup={false}
      setIsFromPopup={vi.fn()}
    />
  );
}
it('R6 año mes y día cambian juntos sin saltar febrero', () => {
  const { container } = render(<View />);
  const date = container.querySelector('input[type=date]')!;
  fireEvent.change(date, { target: { value: '2026-02-28' } });
  expect(date).toHaveValue('2026-02-28');
});
it.each(['date', 'time'])('R5 vaciar %s explica el error sin una fecha inválida', type => {
  const { container } = render(<View />);
  fireEvent.change(container.querySelector(`input[type=${type}]`)!, {
    target: { value: '' },
  });
  expect(screen.getByRole('alert')).toHaveTextContent(
    type === 'date' ? 'Elige una fecha válida' : 'Elige una hora válida'
  );
  expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
});
it('R5 crear sin fecha no propaga Invalid Date', () => {
  const select = vi.fn();
  render(
    <ReminderForm
      newReminder={{
        title: '',
        description: '',
        date: reminder.dateTime,
        time: '',
        hasTime: false,
      }}
      selectedDate={reminder.dateTime}
      selectedStatus={1}
      setNewReminder={vi.fn()}
      setSelectedStatus={vi.fn()}
      handleCreateReminder={vi.fn()}
      handleDateSelect={select}
      onCancel={vi.fn()}
    />
  );
  fireEvent.change(screen.getByLabelText('Fecha del recordatorio'), {
    target: { value: '' },
  });
  expect(screen.getByRole('alert')).toHaveTextContent('Elige una fecha válida');
  expect(select).not.toHaveBeenCalled();
  expect(screen.getByText('Crear Recordatorio')).toBeDisabled();
});

// Al escribir 24/12/2026 tecla a tecla, el navegador entrega antes 0002, 0020 y 0202
function FormView({ date, select }: { date: Date; select: (date: Date) => void }) {
  return (
    <ReminderForm
      newReminder={{
        title: '',
        description: '',
        date,
        time: '',
        hasTime: false,
      }}
      selectedDate={date}
      selectedStatus={1}
      setNewReminder={vi.fn()}
      setSelectedStatus={vi.fn()}
      handleCreateReminder={vi.fn()}
      handleDateSelect={select}
      onCancel={vi.fn()}
    />
  );
}
it('dos formularios mantienen identificadores y etiquetas independientes', () => {
  const { container } = render(
    <>
      <FormView date={reminder.dateTime} select={vi.fn()} />
      <FormView date={reminder.dateTime} select={vi.fn()} />
    </>
  );
  const ids = [...container.querySelectorAll('[id]')].map(element => element.id);
  expect(new Set(ids).size).toBe(ids.length);
  const titles = screen.getAllByRole('textbox', { name: 'Título del recordatorio' });
  expect(titles).toHaveLength(2);
  expect(screen.getAllByLabelText('Fecha del recordatorio')).toHaveLength(2);
});
it('el mes pequeño permite elegir un día con el teclado', async () => {
  const select = vi.fn();
  render(
    <MiniCalendar
      currentMonth={reminder.dateTime}
      selectedDate={reminder.dateTime}
      reminders={[]}
      onDateSelect={select}
      onMonthChange={vi.fn()}
    />
  );
  screen.getByRole('button', { name: '15 de enero de 2026' }).focus();
  await userEvent.keyboard(' ');
  expect(select).toHaveBeenCalledWith(new Date(2026, 0, 15));
});
it('la lista anuncia el orden y se ordena con el teclado', async () => {
  render(
    <ReminderDashboard
      reminders={[reminder, { ...reminder, id: 'a', title: 'Alfa' }]}
      selectedDate={reminder.dateTime}
      onReminderClick={vi.fn()}
    />
  );
  within(screen.getByRole('columnheader', { name: /Título/ }))
    .getByRole('button')
    .focus();
  await userEvent.keyboard('{Enter}');
  expect(screen.getByRole('columnheader', { name: /Título/ })).toHaveAttribute(
    'aria-sort',
    'ascending'
  );
  expect(screen.getAllByRole('row')[1]).toHaveTextContent('Alfa');
  await userEvent.keyboard('{Enter}');
  expect(screen.getByRole('columnheader', { name: /Título/ })).toHaveAttribute(
    'aria-sort',
    'descending'
  );
  expect(screen.getAllByRole('row')[1]).toHaveTextContent('Título');
  expect(screen.getByRole('combobox', { name: 'Filtrar por estado' })).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'Buscar recordatorios' })).toBeVisible();
});
it('G1 al crear, un año a medio escribir se queda en el campo y no cambia de semana', () => {
  const select = vi.fn();
  render(<FormView date={reminder.dateTime} select={select} />);
  const date = screen.getByLabelText('Fecha del recordatorio');
  fireEvent.change(date, { target: { value: '0202-12-24' } });
  expect(date).toHaveValue('0202-12-24');
  expect(select).not.toHaveBeenCalled();
  expect(screen.getByText('Crear Recordatorio')).toBeDisabled();
  fireEvent.change(date, { target: { value: '2026-12-24' } });
  expect(select).toHaveBeenCalledOnce();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
it('G1 al editar, un año a medio escribir se queda en el campo y no se puede guardar', () => {
  const { container } = render(<View />);
  const date = container.querySelector('input[type=date]')!;
  fireEvent.change(date, { target: { value: '0202-12-24' } });
  expect(date).toHaveValue('0202-12-24');
  expect(screen.getByRole('button', { name: 'Guardar' })).toBeDisabled();
  fireEvent.change(date, { target: { value: '2026-12-24' } });
  expect(date).toHaveValue('2026-12-24');
  expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();
});
it('G1 al crear, un año con una cifra de más se queda en el campo y no cambia de semana', () => {
  const select = vi.fn();
  render(<FormView date={reminder.dateTime} select={select} />);
  const date = screen.getByLabelText('Fecha del recordatorio');
  fireEvent.change(date, { target: { value: '20266-12-24' } });
  expect(date).toHaveValue('20266-12-24');
  expect(select).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('Elige una fecha válida');
});
it('G1 elegir un día en el calendario quita el error de la fecha', () => {
  const { rerender } = render(<FormView date={reminder.dateTime} select={vi.fn()} />);
  const date = screen.getByLabelText('Fecha del recordatorio');
  fireEvent.change(date, { target: { value: '' } });
  expect(screen.getByRole('alert')).toBeInTheDocument();
  rerender(<FormView date={new Date(2026, 1, 3)} select={vi.fn()} />);
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(date).toHaveValue('2026-02-03');
});
it('en la lista, toda la fila abre el recordatorio y el título lo abre una sola vez', async () => {
  const onReminderClick = vi.fn();
  render(
    <ReminderDashboard
      reminders={[reminder]}
      selectedDate={reminder.dateTime}
      onReminderClick={onReminderClick}
    />
  );
  const row = screen.getAllByRole('row')[1];
  await userEvent.click(within(row).getAllByRole('cell')[0]);
  expect(onReminderClick).toHaveBeenCalledTimes(1);
  within(row).getByRole('button', { name: 'Título' }).focus();
  await userEvent.keyboard('{Enter}');
  expect(onReminderClick).toHaveBeenCalledTimes(2);
});

it('sin recordatorios en las fechas cargadas no culpa a los filtros', () => {
  render(
    <ReminderDashboard reminders={[]} selectedDate={reminder.dateTime} onReminderClick={vi.fn()} />
  );
  expect(screen.queryByText(/coincidan con los filtros/)).toBeNull();
  expect(
    screen.getByText('No hay recordatorios en estas fechas. Los que crees aparecerán aquí.')
  ).toBeInTheDocument();
});

it('una búsqueda sin resultados habla de los filtros, y solo cuando ha terminado', async () => {
  let resolve!: (value: unknown) => void;
  vi.spyOn(api, 'get').mockReturnValueOnce(new Promise(yes => (resolve = yes)));
  render(
    <ReminderDashboard reminders={[]} selectedDate={reminder.dateTime} onReminderClick={vi.fn()} />
  );
  await userEvent.type(screen.getByLabelText('Buscar recordatorios'), 'x');
  expect(screen.getByText('Buscando recordatorios...')).toBeInTheDocument();
  expect(screen.queryByText(/No hay recordatorios/)).toBeNull();

  await waitFor(() => expect(api.get).toHaveBeenCalled());
  resolve({ data: { reminders: [] } });
  expect(
    await screen.findByText('No hay recordatorios que coincidan con los filtros')
  ).toBeInTheDocument();
});

it('mientras se crea un recordatorio no se puede seguir escribiendo en él', async () => {
  let resolve!: () => void;
  render(
    <ReminderForm
      newReminder={{ title: 'Pan', description: '', date: new Date(), time: '', hasTime: false }}
      selectedDate={new Date()}
      selectedStatus={1}
      setNewReminder={vi.fn()}
      setSelectedStatus={vi.fn()}
      handleCreateReminder={() => new Promise(yes => (resolve = yes))}
      handleDateSelect={vi.fn()}
      onCancel={vi.fn()}
    />
  );
  const title = screen.getByLabelText('Título del recordatorio');
  expect(title).toBeEnabled();
  await userEvent.click(screen.getByText('Crear Recordatorio'));
  expect(title).toBeDisabled();
  resolve();
  await waitFor(() => expect(title).toBeEnabled());
});
