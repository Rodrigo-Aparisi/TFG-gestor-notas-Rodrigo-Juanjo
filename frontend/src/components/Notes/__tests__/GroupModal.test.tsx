import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect, vi } from 'vitest';
import GroupModal from '../GroupModal';
import { ConfirmHost } from '../../ConfirmHost';
import { DialogBackdrop } from '../../Dialog';

it('Escape pregunta antes de perder el nombre escrito y permite seguir editándolo', async () => {
  const close = vi.fn();
  function View() {
    const [newGroup, setNewGroup] = useState({ name: '', color: '#ffffff' });
    return (
      <>
        <GroupModal
          newGroup={newGroup}
          setNewGroup={setNewGroup}
          onClose={close}
          onCreateGroup={vi.fn()}
        />
        <ConfirmHost />
      </>
    );
  }
  render(<View />);
  await userEvent.type(screen.getByLabelText('Nombre de la carpeta'), 'Trabajo');
  await userEvent.keyboard('{Escape}');
  expect(screen.getByRole('dialog', { name: 'Descartar cambios' })).toBeVisible();
  await userEvent.keyboard('{Escape}');
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Nombre de la carpeta')).toHaveValue('Trabajo');
  expect(screen.getByLabelText('Nombre de la carpeta')).toHaveFocus();
});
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
  render(<View />);
  const color = screen.getByLabelText('Color de la carpeta');
  color.focus();
  fireEvent.change(color, { target: { value: '#000000' } });
  expect(color).toHaveFocus();
  expect(screen.getByDisplayValue('Grupo')).not.toHaveFocus();
});

it('Enter en el nombre guarda el grupo una vez y Cancelar no lo guarda', async () => {
  const user = userEvent.setup();
  const create = vi.fn();
  const close = vi.fn();
  render(<ConfirmHost />);
  render(
    <GroupModal
      newGroup={{ name: 'Casa', color: '#ffffff' }}
      setNewGroup={vi.fn()}
      onClose={close}
      onCreateGroup={create}
    />
  );
  await user.type(screen.getByLabelText('Nombre de la carpeta'), '{Enter}');
  expect(create).toHaveBeenCalledOnce();
  expect(screen.getByLabelText('Color de la carpeta')).toHaveValue('#ffffff');
  await user.click(screen.getByRole('button', { name: 'Cancelar' }));
  await user.click(screen.getByRole('button', { name: 'Descartar' }));
  expect(close).toHaveBeenCalledOnce();
  expect(create).toHaveBeenCalledOnce();
});

it('abierta desde una nota, queda por encima de la ventana de la nota', () => {
  render(
    <>
      <DialogBackdrop onClose={() => {}}>Nota</DialogBackdrop>
      <div className="notes-layout">
        <GroupModal
          newGroup={{ name: '', color: '#ffffff' }}
          setNewGroup={() => {}}
          onClose={() => {}}
          onCreateGroup={() => {}}
        />
      </div>
    </>
  );
  const top = document.body.lastElementChild;
  expect(top).toHaveClass('dialog-backdrop');
  expect(top).toContainElement(screen.getByLabelText('Nombre de la carpeta'));
});
