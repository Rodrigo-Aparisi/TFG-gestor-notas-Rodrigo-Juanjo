import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect, vi } from 'vitest';
import GroupModal from '../GroupModal';
it('N10 cambiar color no devuelve el foco al nombre', () => {
  function View() {
    const [newGroup, setNewGroup] = useState({ name: 'Grupo', color: '#ffffff' });
    return (
      <GroupModal
        newGroup={newGroup}
        setNewGroup={setNewGroup}
        onClose={() => {}}
        onCreateGroup={vi.fn()}
      />
    );
  }
  const { container } = render(<View />);
  const color = container.querySelector('input[type=color]') as HTMLInputElement;
  color.focus();
  fireEvent.change(color, { target: { value: '#000000' } });
  expect(color).toHaveFocus();
  expect(screen.getByDisplayValue('Grupo')).not.toHaveFocus();
});

it('Enter en el nombre guarda el grupo una vez y Cancelar no lo guarda', async () => {
  const user = userEvent.setup();
  const create = vi.fn();
  const close = vi.fn();
  render(
    <GroupModal
      newGroup={{ name: 'Casa', color: '#ffffff' }}
      setNewGroup={vi.fn()}
      onClose={close}
      onCreateGroup={create}
    />
  );
  await user.type(screen.getByLabelText('Nombre del grupo'), '{Enter}');
  expect(create).toHaveBeenCalledOnce();
  expect(screen.getByLabelText('Color del grupo')).toHaveValue('#ffffff');
  await user.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(close).toHaveBeenCalledOnce();
  expect(create).toHaveBeenCalledOnce();
});
