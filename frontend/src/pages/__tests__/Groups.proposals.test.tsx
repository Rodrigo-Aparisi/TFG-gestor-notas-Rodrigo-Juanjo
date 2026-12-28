/** Proponer en la nota de un grupo, se pueda editar o no, y ver ahí las que esperan. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { ProposalsProvider } from '../../contexts/ProposalsContext';
import api from '../../services/api';
import { draftStore } from '../../services/draftStore';
import type { MyProposal, Proposal } from '../../services/proposals';
import { notesRestored } from '../../services/undoTrash';
import Groups from '../Groups';

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'me', username: 'Marta' } }),
}));
vi.mock('../../hooks/useGroupInvitations', () => ({
  useGroupInvitations: () => ({ incoming: [], managed: [], reload: vi.fn() }),
}));

const member = (id: string, username: string, role = 'member') => ({
  id,
  user_id: id,
  username,
  role,
});
const note = {
  id: 'n1',
  group_id: 'g1',
  user_id: 'ana',
  created_by_username: 'Ana',
  title: 'Compra',
  content: 'pan',
  version: 3,
  can_edit: false,
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
};
const waiting = (id: string, title: string, group: Proposal['group']) =>
  ({ id, kind: 'change', state: 'waiting', by: 'person', name: 'Leo', title, group }) as Proposal;
let members: ReturnType<typeof member>[];
let shown: typeof note;
let mine: Partial<MyProposal>[];
let theirs: Proposal[];
const get = vi.spyOn(api, 'get');
const post = vi.spyOn(api, 'post');
const put = vi.spyOn(api, 'put');
const failed = vi.spyOn(toast, 'error');

const show = async (at = '/groups?group=g1&note=n1') => {
  render(
    <MemoryRouter initialEntries={[at]}>
      <ProposalsProvider account="me">
        <Groups />
      </ProposalsProvider>
    </MemoryRouter>
  );
  await screen.findByRole('heading', { name: 'Familia', hidden: true });
};
const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }));

beforeEach(() => {
  draftStore.clear();
  draftStore.activate('me');
  members = [member('me', 'Marta'), member('ana', 'Ana'), member('bea', 'Bea', 'owner')];
  shown = note;
  mine = [];
  theirs = [];
  get.mockReset().mockImplementation(async url => {
    if (url === '/user-groups')
      return { data: { groups: [{ id: 'g1', name: 'Familia', is_owner: false, members }] } };
    if (url === '/user-groups/g1/notes') return { data: { notes: [shown] } };
    if (url === '/proposals') return { data: { waiting: theirs, done: [] } };
    if (url === '/proposals/mine') return { data: { proposals: mine } };
    return { data: {} };
  });
  put.mockReset().mockImplementation(async (_url, fields) => {
    shown = { ...shown, ...(fields as object), version: shown.version + 1 };
    return { data: { note: shown } };
  });
  failed.mockReset();
  post.mockReset().mockImplementation(async () => {
    mine = [{ id: 'm1', state: 'waiting', owner: 'Ana', note: { ...note } }];
    return { data: {} };
  });
});

it('un miembro que solo la lee propone, y la nota dice a quién espera', async () => {
  await show();
  await press('Proponer un cambio');
  await userEvent.type(screen.getByRole('textbox', { name: 'Texto' }), ' y leche');
  await press('Enviar a Ana');
  expect(post).toHaveBeenCalledWith('/proposals/group/n1', {
    version: 3,
    title: 'Compra',
    content: 'pan y leche',
  });
  expect(await screen.findByText('Tu propuesta espera a Ana')).toBeInTheDocument();
});

it('si quien la hizo ya no está, se envía a quien administra el grupo', async () => {
  members = members.filter(({ user_id }) => user_id !== 'ana');
  await show();
  await press('Proponer un cambio');
  expect(screen.getByText(/hasta que quien administra Familia lo acepte/)).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Enviar a quien administra Familia' })
  ).toBeInTheDocument();
});

/** El menú de la nota abierta; las tarjetas de detrás tienen el suyo. */
const openMenu = async () => {
  const editor = within(await screen.findByRole('dialog', { name: /^Nota: / }));
  await userEvent.click(await editor.findByRole('button', { name: 'Más acciones' }));
};
const propose = async () => {
  await openMenu();
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Proponer un cambio' }));
};
/** Lo que ofrece el menú, ya con las propuestas cargadas. */
const offered = async () => {
  await waitFor(() => expect(get).toHaveBeenCalledWith('/proposals/mine'));
  await openMenu();
  return screen.getAllByRole('menuitem').map(item => item.textContent);
};
const title = () => screen.findByRole('textbox', { name: 'Título de la nota' });

it('quien la edita propone desde el menú, con lo que tenía sin guardar ya guardado', async () => {
  shown = { ...note, can_edit: true };
  await show();
  await userEvent.type(await title(), ' grande');
  expect(screen.queryByRole('button', { name: 'Proponer un cambio' })).toBeNull();
  await propose();
  const text = await screen.findByRole('textbox', { name: 'Texto' });
  expect(put).toHaveBeenCalledTimes(1);
  expect(put).toHaveBeenCalledWith('/user-groups/g1/notes/n1', {
    title: 'Compra grande',
    version: 3,
  });
  // Lo suyo ya está en la nota: aún no hay nada que proponer
  expect(screen.getByRole('button', { name: 'Enviar a Ana' })).toBeDisabled();
  await userEvent.type(text, ' y leche');
  await press('Enviar a Ana');
  expect(post).toHaveBeenCalledWith('/proposals/group/n1', {
    version: 4,
    title: 'Compra grande',
    content: 'pan y leche',
  });
  expect(await screen.findByText('Tu propuesta espera a Ana')).toBeInTheDocument();
  expect(put).toHaveBeenCalledTimes(1);
});

it('si lo escrito no se puede guardar, no se abre y se dice', async () => {
  shown = { ...note, can_edit: true };
  put.mockRejectedValue(new Error('sin red'));
  await show();
  await userEvent.type(await title(), ' grande');
  await propose();
  await waitFor(() =>
    expect(failed).toHaveBeenCalledWith(
      'No se ha podido guardar lo que has escrito. Guárdalo antes de proponer un cambio.'
    )
  );
  expect(screen.queryByRole('textbox', { name: 'Texto' })).toBeNull();
  expect(await title()).toHaveValue('Compra grande');
});

it('quien creó la nota la propone a quien administra el grupo', async () => {
  shown = { ...note, user_id: 'me', created_by_username: 'Marta', can_edit: true };
  await show();
  await propose();
  expect(
    await screen.findByRole('button', { name: 'Enviar a quien administra Familia' })
  ).toBeInTheDocument();
});

it('al cancelar se vuelve a la nota, con el foco en ella', async () => {
  shown = { ...note, can_edit: true };
  await show();
  await propose();
  await press('Cancelar');
  expect(await title()).toHaveValue('Compra');
  expect(screen.getByRole('dialog', { name: 'Nota: Compra' })).toContainElement(
    document.activeElement as HTMLElement
  );
  expect(put).not.toHaveBeenCalled();
});

it('si nadie más puede decidirla, el menú no lo ofrece', async () => {
  shown = { ...note, user_id: 'me', created_by_username: 'Marta', can_edit: true };
  members = [member('me', 'Marta', 'owner'), member('leo', 'Leo')];
  await show();
  const items = await offered();
  expect(items).toContain('Eliminar');
  expect(items).not.toContain('Proponer un cambio');
});

it('una nota nueva sin guardar no se puede proponer', async () => {
  await show('/groups?group=g1');
  await press('Nueva nota del grupo');
  await title();
  const editor = within(screen.getByRole('dialog', { name: 'Nueva nota' }));
  expect(editor.queryByRole('button', { name: 'Más acciones' })).toBeNull();
  expect(screen.queryByText('Proponer un cambio')).toBeNull();
});

it('la banda del grupo solo cuenta las suyas', async () => {
  theirs = [
    waiting('1', 'Cena', { id: 'g1', name: 'Familia' }),
    waiting('2', 'Obra', { id: 'g2', name: 'Trabajo' }),
    waiting('3', 'Ideas', null),
  ].map(one => ({ ...one, note: { ...one.note!, title: one.title } }));
  await show('/groups?group=g1');
  const strip = await screen.findByRole('link', { name: /1 propuesta espera/ });
  expect(strip).toHaveTextContent('Cena');
  expect(strip).not.toHaveTextContent(/Obra|Ideas/);
});

it('sin ninguna del grupo no hay banda', async () => {
  theirs = [waiting('2', 'Obra', { id: 'g2', name: 'Trabajo' })];
  await show('/groups?group=g1');
  await waitFor(() => expect(get).toHaveBeenCalledWith('/proposals/mine'));
  expect(screen.queryByText(/propuestas? espera/)).toBeNull();
});

it('al deshacer desde el aviso, el grupo abierto trae su texto de ahora', async () => {
  await show('/groups?group=g1');
  const asked = () => get.mock.calls.filter(([url]) => url === '/user-groups/g1/notes').length;
  await waitFor(() => expect(asked()).toBeGreaterThan(0));
  const before = asked();
  await act(async () => notesRestored());
  expect(asked()).toBe(before + 1);
});
