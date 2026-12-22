import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { CancelConfirmOnNavigation, ConfirmHost } from '../ConfirmHost';
import { cancelPendingConfirm, confirmDialog } from '../../utils/confirmDialog';
import { tokenStore } from '../../services/tokenStore';

const options = {
  title: 'Eliminar nota',
  message: '¿Eliminar esta nota?',
  confirmText: 'Eliminar',
  danger: true,
};
afterEach(() => {
  cleanup();
  cancelPendingConfirm();
});

function ask() {
  let answer!: Promise<boolean>;
  act(() => {
    answer = confirmDialog(options);
  });
  return answer;
}

it('si desaparece el origen devuelve el foco al contenido de la página', async () => {
  render(
    <>
      <main tabIndex={-1}>
        <h1>Notas</h1>
        <button>Origen</button>
      </main>
      <ConfirmHost />
    </>
  );
  const origin = screen.getByRole('button', { name: 'Origen' });
  origin.focus();
  const pending = ask();
  origin.remove();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(await pending).toBe(false);
  expect(screen.getByRole('main')).toHaveFocus();
});

it('aceptar resuelve una sola vez aunque se pulse dos veces', async () => {
  render(<ConfirmHost />);
  const done = vi.fn();
  const pending = ask().then(done);
  const button = screen.getByRole('button', { name: 'Eliminar' });
  fireEvent.click(button);
  fireEvent.click(button);
  await pending;
  expect(done).toHaveBeenCalledExactlyOnceWith(true);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it.each(['Cancelar', 'Escape'])('%s cancela y devuelve el foco', async action => {
  render(
    <>
      <button>Origen</button>
      <ConfirmHost />
    </>
  );
  const origin = screen.getByRole('button', { name: 'Origen' });
  origin.focus();
  const pending = ask();
  expect(screen.getByRole('dialog', { name: options.title })).toHaveAccessibleDescription(
    options.message
  );
  expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus();
  if (action === 'Escape') fireEvent.keyDown(window, { key: 'Escape' });
  else fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(await pending).toBe(false);
  expect(origin).toHaveFocus();
});

it('atrapa Tab y el foco, e inactiva el resto de la página', async () => {
  const user = userEvent.setup();
  const { container } = render(
    <>
      <button>Fuera</button>
      <ConfirmHost />
    </>
  );
  const outside = screen.getByRole('button', { name: 'Fuera' });
  const pending = ask();
  expect(container).toHaveAttribute('inert');
  expect(screen.getByRole('dialog').closest('[inert]')).toBeNull();
  await user.tab({ shift: true });
  expect(screen.getByRole('button', { name: 'Eliminar' })).toHaveFocus();
  await user.tab();
  expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus();
  outside.focus();
  expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus();
  fireEvent.keyDown(window, { key: 'Escape' });
  await pending;
  expect(container).not.toHaveAttribute('inert');
});

it('una segunda pregunta responde no sin sustituir la primera', async () => {
  render(<ConfirmHost />);
  const first = ask();
  expect(await confirmDialog({ ...options, title: 'Otra' })).toBe(false);
  expect(screen.getByRole('dialog', { name: options.title })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
  expect(await first).toBe(true);
});

it('cerrar sesión cancela la pregunta pendiente', async () => {
  render(<ConfirmHost />);
  const pending = ask();
  act(() => tokenStore.clear());
  expect(await pending).toBe(false);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('ir atrás en el navegador cancela la pregunta', async () => {
  let back!: () => void;
  function Back() {
    const navigate = useNavigate();
    back = () => navigate(-1);
    return null;
  }
  render(
    <MemoryRouter initialEntries={['/notes', '/trash']} initialIndex={1}>
      <CancelConfirmOnNavigation />
      <Back />
      <ConfirmHost />
    </MemoryRouter>
  );
  const answer = vi.fn();
  void ask().then(answer);
  await act(async () => back());
  expect(answer).toHaveBeenCalledExactlyOnceWith(false);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('Escape no llega a la ventana que está debajo', async () => {
  function Detail() {
    const [open, setOpen] = React.useState(true);
    React.useEffect(() => {
      const close = (e: KeyboardEvent) => {
        if (e.key === 'Escape') setOpen(false);
      };
      document.addEventListener('keydown', close);
      return () => document.removeEventListener('keydown', close);
    }, []);
    return open ? (
      <div role="dialog" aria-label="Detalle del recordatorio">
        Reunión
      </div>
    ) : null;
  }
  render(
    <>
      <Detail />
      <ConfirmHost />
    </>
  );
  const pending = ask();
  fireEvent.keyDown(screen.getByRole('button', { name: 'Cancelar' }), { key: 'Escape' });
  expect(await pending).toBe(false);
  expect(screen.getByRole('dialog', { name: 'Detalle del recordatorio' })).toBeVisible();
});

it('desmontar cancela y restaura el estado inactivo anterior', async () => {
  const sibling = document.createElement('div');
  sibling.setAttribute('inert', '');
  document.body.append(sibling);
  const view = render(<ConfirmHost />);
  const pending = ask();
  view.unmount();
  expect(await pending).toBe(false);
  expect(sibling).toHaveAttribute('inert');
  sibling.remove();
});

it('el código de la aplicación no usa confirmaciones del navegador', () => {
  const sources = import.meta.glob('../../**/*.{ts,tsx}', {
    query: '?raw',
    import: 'default',
    eager: true,
  });
  for (const [path, source] of Object.entries(sources)) {
    if (/\.(test|spec)\./.test(path)) continue;
    expect(source, path).not.toMatch(/window\.confirm\s*\(/);
  }
});
