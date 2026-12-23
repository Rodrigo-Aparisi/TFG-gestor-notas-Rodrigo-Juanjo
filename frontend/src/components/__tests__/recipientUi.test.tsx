import React from 'react';
import toast from 'react-hot-toast';
import { act, render, screen, fireEvent, cleanup } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import ShareNote from '../Notes/ShareNote';
import AddMemberModal from '../UserGroups/AddMemberModal';
import * as confirmDialogs from '../../utils/confirmDialog';
const user = { id: '550e8400-e29b-41d4-a716-446655440001', username: 'Ana' };
const mockSearch =
  vi.fn<(_query: string, _signal?: AbortSignal) => Promise<{ users: (typeof user)[] }>>();
const mockGroup =
  vi.fn<(_group: string, q: string, s?: AbortSignal) => Promise<{ users: (typeof user)[] }>>();
const mockShare =
  vi.fn<(_id: string, _recipient: string, _options: unknown) => Promise<{ success: boolean }>>();
const mockPermissions =
  vi.fn<(_id: string, _signal?: AbortSignal) => Promise<{ permissions: never[] }>>();
vi.mock('../../services/api', () => ({
  noteService: {
    listNotePermissions: (n: string, s?: AbortSignal) => mockPermissions(n, s),

    searchUsers: (q: string, s?: AbortSignal) => mockSearch(q, s),
    searchGroupUsers: (g: string, q: string, s?: AbortSignal) => mockGroup(g, q, s),
    shareNote: (n: string, u: string, o: unknown) => mockShare(n, u, o),
  },
}));
const onClose = vi.fn();
beforeEach(() => {
  onClose.mockReset();
  mockPermissions.mockReset().mockResolvedValue({ permissions: [] });

  vi.useFakeTimers();
  mockSearch.mockReset().mockResolvedValue({ users: [user] });
  mockGroup
    .mockReset()
    .mockImplementation(async (_g: string, q: string, s?: AbortSignal) => mockSearch(q, s));
  mockShare.mockReset().mockResolvedValue({ success: true });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
async function typeAndWait() {
  fireEvent.change(screen.getByLabelText('Nombre de usuario'), { target: { value: 'Ana' } });
  await act(async () => {
    vi.advanceTimersByTime(350);
  });
}
it('compartir exige seleccionar y envía el id con opciones', async () => {
  render(<ShareNote noteId="n" onClose={onClose} />);
  await typeAndWait();
  fireEvent.click(screen.getByRole('button', { name: 'Compartir' }));
  expect(mockShare).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Seleccionar Ana' }));
  expect(screen.getByText('Destinatario: Ana')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Compartir imágenes'));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Compartir' }));
  });
  expect(mockPermissions).toHaveBeenCalledTimes(2);
  expect(mockShare).toHaveBeenCalledWith('n', user.id, { includeImages: false, canEdit: false });
});
it('editar el nombre quita la confirmación y bloquea compartir', async () => {
  render(<ShareNote noteId="n" onClose={onClose} />);
  await typeAndWait();
  fireEvent.click(screen.getByRole('button', { name: 'Seleccionar Ana' }));
  fireEvent.change(screen.getByLabelText('Nombre de usuario'), { target: { value: 'Bea' } });
  expect(screen.queryByText('Destinatario: Ana')).toBeNull();
  expect((screen.getByRole('button', { name: 'Compartir' }) as HTMLButtonElement).disabled).toBe(
    true
  );
});
it('cancelar el modal aborta la búsqueda y no añade a nadie', async () => {
  mockSearch.mockImplementationOnce(() => new Promise(() => {}));
  const add = vi.fn((_id: string) => {}),
    close = vi.fn();
  const view = render(<AddMemberModal groupId="g" onClose={close} onAddMember={add} />);
  await typeAndWait();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(close).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(mockSearch.mock.calls[0][1]?.aborted).toBe(true);
  expect(add).not.toHaveBeenCalled();
});
it('añadir confirma id, usa grupo y conserva selección si falla', async () => {
  const add = vi.fn(async (_id: string) => false);
  render(<AddMemberModal groupId="g" onClose={() => {}} onAddMember={add} />);
  await typeAndWait();
  expect(mockGroup.mock.calls[0][0]).toBe('g');
  fireEvent.click(screen.getByRole('button', { name: 'Seleccionar Ana' }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Enviar invitación' }));
  });
  expect(add).toHaveBeenCalledWith(user.id);
  expect(screen.getByText('Destinatario: Ana')).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toBe('No se pudo enviar la invitación.');
});
it('Escape cierra y el desmontaje devuelve el foco', () => {
  const opener = document.createElement('button');
  document.body.appendChild(opener);
  opener.focus();
  const close = vi.fn();
  const view = render(<AddMemberModal onClose={close} onAddMember={() => {}} />);
  expect(document.activeElement).toBe(screen.getByLabelText('Nombre de usuario'));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(close).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(document.activeElement).toBe(opener);
  opener.remove();
});
const limited = {
  response: {
    status: 429,
    data: { error: { message: 'Demasiadas solicitudes. Espera un minuto.', code: 'LIMIT' } },
  },
};
it('si compartir falla dice la razón que da el servidor', async () => {
  const error = vi.spyOn(toast, 'error').mockReturnValue('');
  mockShare.mockRejectedValue(limited);
  render(<ShareNote noteId="n" onClose={onClose} />);
  await typeAndWait();
  fireEvent.click(screen.getByRole('button', { name: 'Seleccionar Ana' }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Compartir' }));
  });
  expect(error).toHaveBeenCalledWith('Demasiadas solicitudes. Espera un minuto.');
  error.mockRestore();
});
it('si la búsqueda falla dice la razón que da el servidor', async () => {
  mockSearch.mockRejectedValue(limited);
  render(<ShareNote noteId="n" onClose={onClose} />);
  await typeAndWait();
  expect(screen.getByRole('alert')).toHaveTextContent('Espera un minuto');
});
it.each(['compartir', 'invitar'])('al %s avisa si nadie tiene ese nombre', async kind => {
  mockSearch.mockResolvedValue({ users: [] });
  render(
    kind === 'compartir' ? (
      <ShareNote noteId="n" onClose={onClose} />
    ) : (
      <AddMemberModal groupId="g" onClose={() => {}} onAddMember={() => {}} />
    )
  );
  await typeAndWait();
  const text =
    kind === 'compartir'
      ? 'No hay nadie más con ese nombre. Escríbelo completo.'
      : 'No hay nadie con ese nombre fuera del grupo. Escríbelo completo.';
  expect(screen.getByText(text)).toHaveAttribute('role', 'status');
  fireEvent.change(screen.getByLabelText('Nombre de usuario'), { target: { value: 'Anab' } });
  expect(screen.queryByText(text)).toBeNull();
});
it('cerrar sin haber escrito nada no pregunta', async () => {
  const ask = vi.spyOn(confirmDialogs, 'confirmDialog');
  render(<ShareNote noteId="n" onClose={onClose} />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  });
  expect(ask).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledTimes(1);
});
it.each([true, false])(
  'cerrar con un nombre escrito pregunta antes (acepta: %s)',
  async accepts => {
    const ask = vi.spyOn(confirmDialogs, 'confirmDialog').mockResolvedValue(accepts);
    render(<ShareNote noteId="n" onClose={onClose} />);
    await typeAndWait();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    });
    expect(ask).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(accepts ? 1 : 0);
    expect(screen.getByLabelText('Nombre de usuario')).toHaveValue('Ana');
  }
);
it('mientras se comparte, la ventana no se cierra', async () => {
  mockShare.mockReturnValue(new Promise(() => {}));
  render(<ShareNote noteId="n" onClose={onClose} />);
  await typeAndWait();
  fireEvent.click(screen.getByRole('button', { name: 'Seleccionar Ana' }));
  fireEvent.click(screen.getByRole('button', { name: 'Compartir' }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  });
  expect(onClose).not.toHaveBeenCalled();
});

it('al cerrar, el foco vuelve al botón de la nota aunque su tarjeta se haya rehecho', async () => {
  const card = () => {
    const element = document.createElement('div');
    element.className = 'note-card';
    element.dataset.noteId = 'n';
    element.innerHTML = '<button class="action-menu-button">C</button>';
    return element;
  };
  const old = card();
  document.body.append(old);
  old.querySelector('button')!.focus();
  const view = render(<ShareNote noteId="n" onClose={onClose} />);
  await act(async () => {});
  const fresh = card();
  old.replaceWith(fresh);
  view.unmount();
  const focused = document.activeElement;
  fresh.remove();
  expect(focused).toBe(fresh.querySelector('button'));
});
