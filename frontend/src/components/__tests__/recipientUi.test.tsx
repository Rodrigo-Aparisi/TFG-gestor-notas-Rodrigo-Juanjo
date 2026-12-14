import React from 'react';
import { act, render, screen, fireEvent, cleanup } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, jest } from '@jest/globals';
import ShareNote from '../Notes/ShareNote';
import AddMemberModal from '../UserGroups/AddMemberModal';
const user = { id: '550e8400-e29b-41d4-a716-446655440001', username: 'Ana' };
const mockSearch = jest.fn(async (_query: string, _signal?: AbortSignal) => ({ users: [user] }));
const mockGroup = jest.fn(async (_group: string, q: string, s?: AbortSignal) => mockSearch(q, s));
const mockShare = jest.fn(async (_id: string, _recipient: string, _options: unknown) => ({
  success: true,
}));
const mockPermissions = jest.fn(async (_id: string, _signal?: AbortSignal) => ({
  permissions: [],
}));
jest.mock('../../services/api', () => ({
  noteService: {
    listNotePermissions: (n: string, s?: AbortSignal) => mockPermissions(n, s),

    searchUsers: (q: string, s?: AbortSignal) => mockSearch(q, s),
    searchGroupUsers: (g: string, q: string, s?: AbortSignal) => mockGroup(g, q, s),
    shareNote: (n: string, u: string, o: unknown) => mockShare(n, u, o),
  },
}));
beforeEach(() => {
  mockPermissions.mockReset().mockResolvedValue({ permissions: [] });

  jest.useFakeTimers();
  mockSearch.mockReset().mockResolvedValue({ users: [user] });
  mockGroup
    .mockReset()
    .mockImplementation(async (_g: string, q: string, s?: AbortSignal) => mockSearch(q, s));
  mockShare.mockReset().mockResolvedValue({ success: true });
});
afterEach(() => {
  cleanup();
  jest.useRealTimers();
});
async function typeAndWait() {
  fireEvent.change(screen.getByLabelText('Nombre de usuario'), { target: { value: 'Ana' } });
  await act(async () => {
    jest.advanceTimersByTime(350);
  });
}
it('compartir exige seleccionar y envía el id con opciones', async () => {
  render(<ShareNote noteId="n" />);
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
  render(<ShareNote noteId="n" />);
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
  const add = jest.fn((_id: string) => {}),
    close = jest.fn();
  const view = render(<AddMemberModal groupId="g" onClose={close} onAddMember={add} />);
  await typeAndWait();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(close).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(mockSearch.mock.calls[0][1]?.aborted).toBe(true);
  expect(add).not.toHaveBeenCalled();
});
it('añadir confirma id, usa grupo y conserva selección si falla', async () => {
  const add = jest.fn(async (_id: string) => false);
  render(<AddMemberModal groupId="g" onClose={() => {}} onAddMember={add} />);
  await typeAndWait();
  expect(mockGroup.mock.calls[0][0]).toBe('g');
  fireEvent.click(screen.getByRole('button', { name: 'Seleccionar Ana' }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Añadir' }));
  });
  expect(add).toHaveBeenCalledWith(user.id);
  expect(screen.getByText('Destinatario: Ana')).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toBe('No se pudo añadir el miembro.');
});
it('Escape cierra y el desmontaje devuelve el foco', () => {
  const opener = document.createElement('button');
  document.body.appendChild(opener);
  opener.focus();
  const close = jest.fn();
  const view = render(<AddMemberModal onClose={close} onAddMember={() => {}} />);
  expect(document.activeElement).toBe(screen.getByLabelText('Nombre de usuario'));
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(close).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(document.activeElement).toBe(opener);
  opener.remove();
});
