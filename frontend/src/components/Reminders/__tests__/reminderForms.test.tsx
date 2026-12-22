import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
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
