import { fireEvent, render, screen } from '@testing-library/react';
import React, { useRef } from 'react';
import { expect, it, vi } from 'vitest';
import { useLayerFocus } from '../useUIEffects';

const Panel = ({ onClose }: { onClose: () => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayerFocus(ref, true, onClose, 0, () => document.getElementById('card'), { modal: false });
  return (
    <div ref={ref} tabIndex={-1}>
      <textarea aria-label="Texto" data-autofocus />
    </div>
  );
};
const Modal = ({ onClose }: { onClose: () => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  useLayerFocus(ref, true, onClose);
  return (
    <div ref={ref}>
      <button>Dentro</button>
    </div>
  );
};
const Page = ({ panel = true, modal = false, onClose = vi.fn(), onModal = vi.fn() }) => (
  <>
    <input aria-label="Buscar" />
    <button id="card">Tarjeta</button>
    {panel && <Panel onClose={onClose} />}
    {modal && <Modal onClose={onModal} />}
  </>
);

it('un panel no modal recibe el foco pero deja usar el resto de la página', () => {
  render(<Page />);
  expect(screen.getByLabelText('Texto')).toHaveFocus();
  screen.getByLabelText('Buscar').focus();
  expect(screen.getByLabelText('Buscar')).toHaveFocus();
  // Tab no se intercepta
  expect(fireEvent.keyDown(screen.getByLabelText('Buscar'), { key: 'Tab' })).toBe(true);
});

it('Escape lo cierra, pero antes cierra la ventana que tenga encima', () => {
  const onClose = vi.fn();
  const onModal = vi.fn();
  const { rerender } = render(<Page onClose={onClose} onModal={onModal} modal />);
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(onModal).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  rerender(<Page onClose={onClose} onModal={onModal} />);
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('al cerrarse, el foco va a la tarjeta; si se estaba en otro sitio, no se mueve', () => {
  const { rerender } = render(<Page />);
  rerender(<Page panel={false} />);
  expect(screen.getByText('Tarjeta')).toHaveFocus();
  rerender(<Page />);
  screen.getByLabelText('Buscar').focus();
  rerender(<Page panel={false} />);
  expect(screen.getByLabelText('Buscar')).toHaveFocus();
});
