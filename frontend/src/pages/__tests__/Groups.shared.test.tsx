import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import toast from 'react-hot-toast';
import api, { noteService } from '../../services/api';
import { draftStore } from '../../services/draftStore';
import Groups from '../Groups';

vi.mock('../../services/api', () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() },
  noteService: { getSharedNotes: vi.fn(), updateSharedNote: vi.fn(), leaveSharedNote: vi.fn() },
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('../../hooks/useGroupInvitations', () => ({
  useGroupInvitations: () => ({ incoming: [], managed: [], error: '', reload: vi.fn() }),
}));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn(), success: vi.fn() } }));

const group = (id: string, role = 'owner') => ({
  id,
  name: `Grupo ${id}`,
  description: `Para ${id}`,
  is_owner: role === 'owner',
  members: [{ id: 'm', user_id: 'me', username: 'Yo', role }],
});
const shared = {
  id: 's1',
  title: 'Receta',
  content: 'Harina',
  shared_by_username: 'Bea',
  can_edit: true,
  version: 1,
  images: [],
};
let groups: ReturnType<typeof group>[];

const Where = () => {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="where">{pathname + search}</output>
      <button onClick={() => navigate(-1)}>Atrás del navegador</button>
    </>
  );
};
const show = (url = '/groups') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Groups />
      <Where />
    </MemoryRouter>
  );
const where = () => screen.getByTestId('where').textContent;

beforeEach(() => {
  vi.clearAllMocks();
  draftStore.clear();
  draftStore.activate('cuenta');
  groups = [group('A'), group('B', 'member')];
  vi.mocked(api.get).mockImplementation(async url => ({
    data: url === '/user-groups' ? { groups } : { notes: [] },
  }));
  vi.mocked(noteService.getSharedNotes).mockResolvedValue({ sharedNotes: [shared] });
});

it('junta los grupos y las notas que otros me comparten', async () => {
  show();
  expect(screen.getByRole('heading', { level: 1, name: 'Compartido' })).toBeVisible();
  const list = screen.getByRole('list', { name: 'Grupos' });
  expect(await within(list).findAllByRole('link')).toHaveLength(2);
  expect(within(list).getByText('Para A')).toBeVisible();
  expect(within(list).getAllByText('1 miembro')).toHaveLength(2);
  expect(
    screen.getByRole('heading', { level: 2, name: 'Notas compartidas conmigo' })
  ).toBeVisible();
  expect(await screen.findByText('Receta')).toBeVisible();
});

it('elegir un grupo cambia la dirección y volver lleva a Compartido', async () => {
  show();
  fireEvent.click(await screen.findByRole('link', { name: 'Grupo A' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Grupo A' })).toHaveFocus();
  expect(where()).toBe('/groups?group=A');
  expect(screen.queryByText('Receta')).toBeNull();
  expect(screen.queryByRole('list', { name: 'Grupos' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Atrás del navegador' }));
  expect(await screen.findByRole('link', { name: 'Grupo B' })).toBeVisible();
  expect(where()).toBe('/groups');
  expect(toast.error).not.toHaveBeenCalled();
});

it('dentro del grupo hay un enlace de vuelta', async () => {
  show('/groups?group=A');
  await screen.findByRole('heading', { level: 1, name: 'Grupo A' });
  fireEvent.click(screen.getByRole('link', { name: 'Volver a Compartido' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Compartido' })).toBeVisible();
});

it('crear un grupo lo abre', async () => {
  vi.mocked(api.post).mockResolvedValue({ data: { group: { ...group('N'), name: 'Nuevo' } } });
  show();
  await screen.findByRole('link', { name: 'Grupo A' });
  fireEvent.click(screen.getByRole('button', { name: 'Crear grupo' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText(/Nombre/), { target: { value: 'Nuevo' } });
  fireEvent.click(within(dialog).getByRole('button', { name: /Crear/ }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Nuevo' })).toBeVisible();
  expect(where()).toBe('/groups?group=N');
});

it('una nota compartida se abre por su dirección y se cierra sin salir', async () => {
  show('/groups?note=s1');
  const dialog = await screen.findByRole('dialog', { name: 'Nota: Receta' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cerrar nota' }));
  await waitFor(() => expect(where()).toBe('/groups'));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('una nota que no existe avisa y se queda en Compartido', async () => {
  show('/groups?note=nada');
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Esta nota ya no está disponible'));
  await waitFor(() => expect(where()).toBe('/groups'));
});

it('si me retiran del grupo vuelvo a Compartido', async () => {
  show('/groups?group=B&note=n1');
  await screen.findByRole('heading', { level: 1, name: 'Grupo B' });
  groups = [group('A')];
  await act(async () => {
    fireEvent.focus(window);
  });
  expect(await screen.findByRole('heading', { level: 1, name: 'Compartido' })).toBeVisible();
  expect(where()).toBe('/groups');
});

it('un grupo que no existe avisa una vez y vuelve a Compartido', async () => {
  show('/groups?group=Z');
  await waitFor(() => expect(where()).toBe('/groups'));
  expect(toast.error).toHaveBeenCalledTimes(1);
  expect(toast.error).toHaveBeenCalledWith('Este grupo no existe o ya no formas parte de él');
});
