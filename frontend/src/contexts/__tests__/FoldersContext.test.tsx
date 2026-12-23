import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import { FoldersProvider, useFolders } from '../FoldersContext';
import { noteService } from '../../services/api';
import { tokenStore } from '../../services/tokenStore';

vi.mock('../../services/api', () => ({
  noteService: { getGroups: vi.fn(), createGroup: vi.fn(), updateGroup: vi.fn() },
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const getGroups = noteService.getGroups as Mock;
const folder = (id: string, name: string, notes: string[] = []) => ({
  id,
  name,
  color: '#123456',
  note_ids: notes,
});

let go: (path: string) => void;
let folders: ReturnType<typeof useFolders>;
const Probe = () => {
  go = useNavigate();
  folders = useFolders();
  return (
    <>
      <p>{folders.isLoading ? 'cargando' : 'cargadas'}</p>
      <ul>
        {folders.groups.map(group => (
          <li key={group.id}>{group.name}</li>
        ))}
      </ul>
    </>
  );
};
const app = (account: string | null) => (
  <MemoryRouter initialEntries={['/reminders']}>
    <FoldersProvider account={account}>
      <Probe />
    </FoldersProvider>
  </MemoryRouter>
);

beforeEach(() => {
  getGroups.mockReset().mockResolvedValue({ groups: [folder('1', 'Trabajo')] });
});

it('sin cuenta no pide carpetas; al entrar, sí', async () => {
  const { rerender } = render(app(null));
  expect(getGroups).not.toHaveBeenCalled();
  rerender(app('ana'));
  expect(await screen.findByText('Trabajo')).toBeInTheDocument();
});

it('al cambiar de cuenta no enseña las carpetas de la anterior ni acepta su respuesta', async () => {
  let late!: (value: unknown) => void;
  const { rerender } = render(app('ana'));
  await screen.findByText('Trabajo');

  getGroups.mockReturnValueOnce(new Promise(resolve => (late = resolve)));
  act(() => go('/notes'));
  getGroups.mockResolvedValue({ groups: [folder('9', 'De Berta')] });
  rerender(app('berta'));
  expect(screen.queryByText('Trabajo')).not.toBeInTheDocument();
  await screen.findByText('De Berta');
  await act(async () => late({ groups: [folder('1', 'Trabajo')] }));

  expect(screen.queryByText('Trabajo')).not.toBeInTheDocument();
  expect(screen.getByText('De Berta')).toBeInTheDocument();
});

it('una respuesta pedida con otra sesión no vale: se vuelve a pedir', async () => {
  const epoch = vi.spyOn(tokenStore, 'epoch').mockReturnValue(1);
  let late!: (value: unknown) => void;
  getGroups.mockReturnValueOnce(new Promise(resolve => (late = resolve)));
  render(app('ana'));
  epoch.mockReturnValue(2);
  await act(async () => late({ groups: [folder('7', 'Ajena')] }));

  expect(await screen.findByText('Trabajo')).toBeInTheDocument();
  expect(screen.queryByText('Ajena')).not.toBeInTheDocument();
  epoch.mockRestore();
});

it('al cambiar de página se ponen al día sin volver a «cargando»', async () => {
  render(app('ana'));
  await screen.findByText('Trabajo');
  let answer!: (value: unknown) => void;
  getGroups.mockReturnValueOnce(new Promise(resolve => (answer = resolve)));
  act(() => go('/notes'));

  expect(screen.getByText('cargadas')).toBeInTheDocument();
  expect(screen.getByText('Trabajo')).toBeInTheDocument();
  await act(async () => answer({ groups: [folder('1', 'Trabajo'), folder('2', 'Casa')] }));
  expect(screen.getByText('Casa')).toBeInTheDocument();
});

it('un cambio hecho mientras se ponen al día no se pierde', async () => {
  render(app('ana'));
  await screen.findByText('Trabajo');
  let old!: (value: unknown) => void;
  getGroups.mockReturnValueOnce(new Promise(resolve => (old = resolve)));
  act(() => go('/notes'));
  act(() => folders.removeNoteFromAllGroups('n'));
  getGroups.mockResolvedValue({ groups: [folder('1', 'Trabajo', ['otra'])] });
  await act(async () => old({ groups: [folder('1', 'Trabajo', ['n', 'otra'])] }));

  await waitFor(() =>
    expect(folders.groups.find(group => group.id === '1')?.noteIds).toEqual(['otra'])
  );
});

it('crea una carpeta vacía y edita otra desde cualquier página', async () => {
  (noteService.createGroup as Mock).mockResolvedValue({ group: folder('2', 'Casa') });
  (noteService.updateGroup as Mock).mockResolvedValue({ group: folder('1', 'Oficina') });
  render(app('ana'));
  await screen.findByText('Trabajo');

  act(() => folders.newFolder());
  await userEvent.type(screen.getByRole('textbox'), 'Casa');
  await userEvent.click(screen.getByRole('button', { name: /crear/i }));
  expect(await screen.findByText('Casa')).toBeInTheDocument();
  expect(noteService.createGroup).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'Casa', noteIds: [] })
  );
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  act(() => folders.editFolder(folders.groups.find(group => group.id === '1')!));
  const name = screen.getByRole('textbox');
  expect(name).toHaveValue('Trabajo');
  await userEvent.clear(name);
  await userEvent.type(name, 'Oficina');
  await userEvent.click(screen.getByRole('button', { name: /guardar|actualizar/i }));
  expect(await screen.findByText('Oficina')).toBeInTheDocument();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
