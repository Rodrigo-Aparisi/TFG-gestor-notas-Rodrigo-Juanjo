import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { it, expect, vi } from 'vitest';
import { ActionMenu } from '../ActionMenu';

function open(onRowClick = vi.fn()) {
  const edit = vi.fn(),
    remove = vi.fn();
  render(
    <div onClick={onRowClick}>
      <button>Antes</button>
      <ActionMenu
        label="Acciones de Casa"
        items={[
          { label: 'Editar', onSelect: edit },
          { label: 'Mover', onSelect: vi.fn(), disabled: true },
          { label: 'Eliminar', onSelect: remove, danger: true },
        ]}
      />
      <button>Después</button>
      <p>Fuera</p>
    </div>
  );
  const button = screen.getByRole('button', { name: 'Acciones de Casa' });
  fireEvent.click(button);
  return { button, edit, remove, onRowClick };
}
const item = (name: string) => screen.getByRole('menuitem', { name });
const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });

it('Escape con el menú cerrado llega a la ventana que lo contiene', () => {
  const closeWindow = vi.fn();
  render(
    <div onKeyDown={closeWindow}>
      <ActionMenu label="Acciones" items={[]} />
    </div>
  );
  fireEvent.keyDown(screen.getByRole('button'), { key: 'Escape' });
  expect(closeWindow).toHaveBeenCalledOnce();
});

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
it('Escape cierra el menú sin elegir y devuelve el foco al botón', () => {
  const { button, edit } = open();
  press('Escape');
  expect(screen.queryByRole('menu')).toBeNull();
  expect(button).toHaveFocus();
  expect(edit).not.toHaveBeenCalled();
});
it.each([
  ['Tab', false, 'Después'],
  ['Mayúsculas y Tab', true, 'Antes'],
])('%s cierra el menú sin elegir y sigue desde el botón', async (_name, shift, next) => {
  const { edit } = open();
  await userEvent.tab({ shift });
  expect(screen.queryByRole('menu')).toBeNull();
  expect(screen.getByRole('button', { name: next })).toHaveFocus();
  expect(edit).not.toHaveBeenCalled();
});
it('volver a la página anterior cierra el menú: ya no se ve de qué era', () => {
  const { button } = open();
  fireEvent.popState(window);
  expect(screen.queryByRole('menu')).toBeNull();
  expect(button).toHaveFocus();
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

it('dos opciones con el mismo nombre no se confunden', () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const second = vi.fn();
  render(
    <ActionMenu
      label="Carpetas"
      items={[
        { label: 'Casa', onSelect: vi.fn() },
        { label: 'Casa', onSelect: second },
      ]}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Carpetas' }));
  fireEvent.click(screen.getAllByRole('menuitem', { name: 'Casa' })[1]);
  expect(second).toHaveBeenCalledOnce();
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
});

it('se cierra si su botón se mueve, no por un aviso de desplazamiento que lo deja donde estaba', () => {
  const { button } = open();
  // Enfocar el botón desplaza la tarjeta, y ese aviso llega con el menú ya abierto
  fireEvent.scroll(document.body);
  expect(item('Editar')).toBeInTheDocument();

  button.getBoundingClientRect = () => new DOMRect(0, -50, 36, 36);
  fireEvent.scroll(document.body);
  expect(screen.queryByRole('menu')).toBeNull();
  expect(button).toHaveFocus();
});

it('enseña lo que va encima y qué pasa al elegir cada cosa', () => {
  render(
    <ActionMenu
      label="Del día"
      heading={<p>Se guarda en Diario</p>}
      items={[{ label: 'Quitar', detail: 'Va a la papelera', onSelect: vi.fn() }]}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Del día' }));
  expect(screen.getByText('Se guarda en Diario')).toBeInTheDocument();
  expect(screen.getByRole('menuitem')).toHaveTextContent('QuitarVa a la papelera');
});
