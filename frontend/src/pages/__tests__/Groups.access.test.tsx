import * as confirmDialogs from '../../utils/confirmDialog';
import React from 'react';
import { render, renderHook, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, it, expect, vi } from 'vitest';
import toast from 'react-hot-toast';
import api from '../../services/api';
import Groups from '../Groups';
import { useUserGroups } from '../../hooks/useUserGroups';
import { openGroupMenu } from '../../components/__tests__/openMenu';
vi.mock('../../services/api', () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() },
  noteService: { getSharedNotes: vi.fn().mockResolvedValue({ sharedNotes: [] }) },
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('../../hooks/useGroupInvitations', () => ({
  useGroupInvitations: () => ({ incoming: [], managed: [], reload: vi.fn() }),
}));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));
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
it('G8 G9 la URL selecciona el grupo y desde la portada se crea o se abre otro', async () => {
  render(
    <MemoryRouter initialEntries={['/groups?group=A']}>
      <Groups />
    </MemoryRouter>
  );
  await screen.findByRole('heading', { name: 'A' });
  fireEvent.click(screen.getByRole('link', { name: 'Volver a Compartido' }));
  expect(screen.getByRole('button', { name: 'Crear grupo' })).toBeVisible();
  fireEvent.click(screen.getByRole('link', { name: 'B' }));
  await screen.findByRole('heading', { name: 'B' });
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

const managedGroup = () => ({
  ...group('A'),
  members: [...group('A').members, { id: 'b', user_id: 'b', username: 'Bea', role: 'member' }],
});
async function openManaged(owner = true) {
  const current = owner ? managedGroup() : group('A', 'member');
  vi.mocked(api.get).mockImplementation(async url => ({
    data: url === '/user-groups' ? { groups: [current] } : { notes: [] },
  }));
  render(
    <MemoryRouter initialEntries={['/groups?group=A']}>
      <Groups />
    </MemoryRouter>
  );
  await screen.findByRole('heading', { name: 'A' });
}

it('pulsar Miembros nada más aparecer el grupo no se pierde', async () => {
  vi.mocked(api.get).mockImplementation(async url => ({
    data: url === '/user-groups' ? { groups: [managedGroup()] } : { notes: [] },
  }));
  // Un equipo lento: React deja paso entre pintar y correr los efectos.
  let clock = performance.now();
  const slow = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 6));
  // Pulsa en cuanto la pestaña entra en la página, antes de que corra nada más.
  let pressed = false;
  const watcher = new MutationObserver(() => {
    const tab = screen.queryByText('Miembros');
    if (!tab || pressed) return;
    pressed = true;
    tab.click();
  });
  watcher.observe(document.body, { childList: true, subtree: true });
  render(
    <MemoryRouter initialEntries={['/groups?group=A']}>
      <Groups />
    </MemoryRouter>
  );
  expect(await screen.findByRole('button', { name: 'Eliminar' })).toBeVisible();
  watcher.disconnect();
  slow.mockRestore();
});
it('no retira un miembro si cambia el grupo mientras se confirma', async () => {
  vi.mocked(api.get).mockImplementation(async url => ({
    data: url === '/user-groups' ? { groups: [managedGroup(), group('B')] } : { notes: [] },
  }));
  let answer!: (value: boolean) => void;
  vi.spyOn(confirmDialogs, 'confirmDialog').mockImplementation(
    () =>
      new Promise(resolve => {
        answer = resolve;
      })
  );
  render(
    <MemoryRouter initialEntries={['/groups?group=A']}>
      <Groups />
    </MemoryRouter>
  );
  await screen.findByRole('heading', { name: 'A' });
  fireEvent.click(screen.getByText('Miembros'));
  fireEvent.click(await screen.findByRole('button', { name: 'Eliminar' }));
  fireEvent.click(screen.getByRole('link', { name: 'Volver a Compartido' }));
  fireEvent.click(screen.getByRole('link', { name: 'B' }));
  await screen.findByRole('heading', { name: 'B' });
  await act(async () => answer(true));
  expect(api.delete).not.toHaveBeenCalled();
});
it.each([true, false])(
  'G1 transferir desde miembros reinicia salir (cancelar=%s)',
  async cancel => {
    await openManaged();
    fireEvent.click(screen.getByText('Miembros'));
    openGroupMenu('Salir del grupo');
    if (cancel) fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Transferir a Bea' }));
    expect(screen.queryByRole('button', { name: 'Ceder y salir' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Contraseña actual'), { target: { value: 'Clave123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar transferencia' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/user-groups/A/transfer-ownership', {
        newOwnerId: 'b',
        password: 'Clave123',
      })
    );
    expect(vi.mocked(api.post).mock.calls.some(([url]) => url.endsWith('/leave'))).toBe(false);
  }
);
it.each(['salir', 'ceder', 'eliminar'])(
  'G2 %s voluntariamente no muestra expulsión',
  async action => {
    await openManaged(action !== 'salir');
    vi.spyOn(confirmDialogs, 'confirmDialog').mockResolvedValue(true);
    vi.mocked(api.post).mockResolvedValue({});
    vi.mocked(api.delete).mockResolvedValue({});
    vi.mocked(api.get).mockResolvedValue({ data: { groups: [] } });
    openGroupMenu(action === 'eliminar' ? 'Eliminar grupo' : 'Salir del grupo');
    if (action !== 'salir') {
      fireEvent.change(screen.getByLabelText('Contraseña actual'), {
        target: { value: 'Clave123' },
      });
      if (action === 'eliminar')
        fireEvent.click(
          screen.getByLabelText('Confirmo que se elimina el contenido de todos los miembros')
        );
      fireEvent.click(
        screen.getByRole('button', {
          name: action === 'eliminar' ? 'Confirmar eliminación del grupo' : 'Ceder y salir',
        })
      );
    }
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'A' })).toBeNull());
    expect(toast.error).not.toHaveBeenCalledWith('Ya no formas parte de este grupo');
  }
);
it('G2 expulsión ajena mantiene el aviso', async () => {
  await openManaged();
  vi.mocked(api.get).mockResolvedValue({ data: { groups: [] } });
  await act(async () => {
    fireEvent.focus(window);
  });
  expect(toast.error).toHaveBeenCalledExactlyOnceWith('Ya no formas parte de este grupo');
});
it('G4 refresco de fondo no activa el indicador de carga', async () => {
  await openManaged();
  let finish!: (value: unknown) => void;
  vi.mocked(api.get).mockImplementation(
    () =>
      new Promise(resolve => {
        finish = resolve;
      })
  );
  fireEvent.focus(window);
  expect(screen.queryByRole('status', { name: 'Carga de grupos' })).toBeNull();
  await act(async () => {
    finish({ data: { groups: [managedGroup()] } });
  });
});
it('G3 cambiar un rol avisa del éxito tras refrescar', async () => {
  await openManaged();
  vi.mocked(api.put).mockResolvedValue({ status: 200, data: { success: true } });
  fireEvent.click(screen.getByText('Miembros'));
  fireEvent.click(screen.getByText('Editar Permisos'));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'admin' } });
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith('Permisos actualizados correctamente')
  );
});
