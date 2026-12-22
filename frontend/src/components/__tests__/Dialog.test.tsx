import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';
import Dialog from '../Dialog';

const open = (onClose = vi.fn(), onParentClick = vi.fn()) => {
  render(
    <div onClick={onParentClick}>
      <Dialog title="Ventana" onClose={onClose}>
        <input aria-label="Nombre" />
      </Dialog>
    </div>
  );
  return { onClose, onParentClick, dialog: screen.getByRole('dialog', { name: 'Ventana' }) };
};

test('se cierra con Escape, con su botón y pulsando fuera', () => {
  const { onClose, dialog } = open();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  expect(onClose).toHaveBeenCalledTimes(2);
  fireEvent.mouseDown(dialog.parentElement!);
  fireEvent.click(dialog.parentElement!);
  expect(onClose).toHaveBeenCalledTimes(3);
});

test('seleccionar texto y soltar fuera no la cierra', () => {
  const { onClose, dialog } = open();
  fireEvent.mouseDown(screen.getByLabelText('Nombre'));
  fireEvent.click(dialog.parentElement!);
  expect(onClose).not.toHaveBeenCalled();
});

test('sus clics no llegan a lo que hay detrás', () => {
  const { onParentClick, dialog } = open();
  fireEvent.click(screen.getByLabelText('Nombre'));
  fireEvent.click(dialog.parentElement!);
  expect(onParentClick).not.toHaveBeenCalled();
});

test('al cerrarse, el foco vuelve al botón que la abrió', () => {
  const Page = () => {
    const [shown, setShown] = useState(false);
    return (
      <>
        <button onClick={() => setShown(true)}>Abrir</button>
        {shown && (
          <Dialog title="Ventana" onClose={() => setShown(false)}>
            <input aria-label="Nombre" data-autofocus />
          </Dialog>
        )}
      </>
    );
  };
  render(<Page />);
  const button = screen.getByRole('button', { name: 'Abrir' });
  button.focus();
  fireEvent.click(button);
  expect(screen.getByLabelText('Nombre')).toHaveFocus();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(button).toHaveFocus();
});
