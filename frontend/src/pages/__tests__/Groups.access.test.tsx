import React from 'react';
import { render, renderHook, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, it, expect, vi } from 'vitest';
import api from '../../services/api';
import Groups from '../Groups';
import { useUserGroups } from '../../hooks/useUserGroups';
vi.mock('../../services/api', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('../../hooks/useGroupInvitations', () => ({
  useGroupInvitations: () => ({ incoming: [], managed: [], reload: vi.fn() }),
}));
const group = (id: string, role = 'owner') => ({
  id,
  name: id,
  description: 'Descripción',
  is_owner: role === 'owner',
  members: [{ id: 'm', user_id: 'me', username: 'Yo', role }],
});
beforeEach(() => {
  vi.mocked(api.get).mockImplementation(async url => ({
    data:
      url === '/user-groups'
        ? { groups: [group('A'), group('B'), group('C', 'member')] }
        : { notes: [] },
  }));
});
it('G2 G3 V2 edita el grupo pulsado con una petición y conserva el fallo', async () => {
  vi.mocked(api.put).mockRejectedValue(new Error('fallo'));
  render(
    <MemoryRouter>
      <Groups />
    </MemoryRouter>
  );
  await screen.findByText('B');
  const edits = screen.getAllByTitle('Editar grupo');
  expect(edits).toHaveLength(2);
  fireEvent.click(edits[1]);
  expect(screen.getByLabelText('Nombre del grupo')).toHaveValue('B');
  fireEvent.change(screen.getByLabelText('Nombre del grupo'), { target: { value: 'B nuevo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() =>
    expect(api.put).toHaveBeenCalledWith('/user-groups/B', {
      name: 'B nuevo',
      description: 'Descripción',
    })
  );
  expect(api.put).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('Nombre del grupo')).toHaveValue('B nuevo');
});
it('G8 G9 la URL selecciona una vez y crear sigue visible', async () => {
  render(
    <MemoryRouter initialEntries={['/groups?group=A']}>
      <Groups />
    </MemoryRouter>
  );
  await screen.findByRole('heading', { name: 'A' });
  fireEvent.click(screen.getByRole('option', { name: /B/ }));
  await screen.findByRole('heading', { name: 'B' });
  expect(screen.getByRole('button', { name: /Crear Nuevo Grupo/ })).toBeVisible();
});
it('G11 ignora notas tardías de otro grupo', async () => {
  let finish!: (v: unknown) => void;
  const { result } = renderHook(() => useUserGroups());
  await waitFor(() => expect(result.current.userGroups).toHaveLength(3));
  vi.mocked(api.get).mockImplementation(url =>
    url.includes('/A/notes')
      ? new Promise(resolve => {
          finish = resolve;
        })
      : Promise.resolve({ data: { notes: [{ id: 'B-note' }] } })
  );
  let first!: Promise<void>;
  act(() => {
    first = result.current.selectGroup('A');
  });
  await act(async () => {
    await result.current.selectGroup('B');
  });
  await act(async () => {
    finish({ data: { notes: [{ id: 'A-note' }] } });
    await first;
  });
  expect(result.current.groupNotes.map(n => n.id)).toEqual(['B-note']);
});
it.each([403, 404])('V4 relee los grupos tras %s y cierra el expulsado', async status => {
  const { result } = renderHook(() => useUserGroups());
  await waitFor(() => expect(result.current.userGroups).toHaveLength(3));
  vi.mocked(api.get).mockImplementation(url =>
    url === '/user-groups'
      ? Promise.resolve({ data: { groups: [] } })
      : Promise.reject({ response: { status } })
  );
  await act(async () => {
    await result.current.selectGroup('A');
  });
  expect(result.current.selectedGroup).toBeNull();
  expect(result.current.groupNotes).toEqual([]);
});
it('V4 al volver a la ventana relee la pertenencia', async () => {
  const { result } = renderHook(() => useUserGroups());
  await waitFor(() => expect(result.current.userGroups).toHaveLength(3));
  await act(async () => {
    await result.current.selectGroup('A');
  });
  vi.mocked(api.get).mockResolvedValue({ data: { groups: [] } });
  await act(async () => {
    fireEvent.focus(window);
  });
  expect(result.current.selectedGroup).toBeNull();
});
