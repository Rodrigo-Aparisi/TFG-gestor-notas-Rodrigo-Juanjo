import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { ActionMenu } from '../ActionMenu';

function open(onRowClick = vi.fn()) {
  const edit = vi.fn(),
    remove = vi.fn();
  render(
    <div onClick={onRowClick}>
      <ActionMenu
        label="Acciones de Casa"
        items={[
          { label: 'Editar', onSelect: edit },
          { label: 'Mover', onSelect: vi.fn(), disabled: true },
          { label: 'Eliminar', onSelect: remove, danger: true },
        ]}
      />
      <p>Fuera</p>
    </div>
  );
  const button = screen.getByRole('button', { name: 'Acciones de Casa' });
  fireEvent.click(button);
  return { button, edit, remove, onRowClick };
}
const item = (name: string) => screen.getByRole('menuitem', { name });
const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });

it('el botón dice si el menú está abierto y al abrir enfoca la primera opción', () => {
  const { button } = open();
  expect(button).toHaveAttribute('aria-haspopup', 'menu');
  expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(item('Editar')).toHaveFocus();
  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('menu')).toBeNull();
});
it('las flechas, Inicio y Fin recorren las opciones y saltan las desactivadas', () => {
  open();
  press('ArrowDown');
  expect(item('Eliminar')).toHaveFocus();
  press('ArrowDown');
  expect(item('Editar')).toHaveFocus();
  press('ArrowUp');
  expect(item('Eliminar')).toHaveFocus();
  press('Home');
  expect(item('Editar')).toHaveFocus();
  press('End');
  expect(item('Eliminar')).toHaveFocus();
});
it.each(['Escape', 'Tab'])('%s cierra el menú sin elegir y devuelve el foco al botón', key => {
  const { button, edit } = open();
  press(key);
  expect(screen.queryByRole('menu')).toBeNull();
  expect(button).toHaveFocus();
  expect(edit).not.toHaveBeenCalled();
});
it('pulsar fuera cierra el menú', () => {
  const { button } = open();
  fireEvent.mouseDown(screen.getByText('Fuera'));
  expect(screen.queryByRole('menu')).toBeNull();
  expect(button).toHaveFocus();
});
it('elegir cierra el menú, hace la acción una vez y no pulsa lo que hay debajo', () => {
  const { button, remove, onRowClick } = open();
  fireEvent.click(item('Eliminar'));
  expect(remove).toHaveBeenCalledOnce();
  expect(screen.queryByRole('menu')).toBeNull();
  expect(button).toHaveFocus();
  expect(onRowClick).not.toHaveBeenCalled();
});
