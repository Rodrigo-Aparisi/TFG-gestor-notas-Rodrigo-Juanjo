/** Por dónde se llega a las propuestas, y que no estorben a quien no tiene ninguna. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import Navigation from '../../Layout/Navigation';
import { openMenu } from '../../__tests__/openMenu';
import { FoldersProvider } from '../../../contexts/FoldersContext';
import { ProposalsProvider } from '../../../contexts/ProposalsContext';
import Notes from '../../../pages/Notes';
import { noteService } from '../../../services/api';
import { draftStore } from '../../../services/draftStore';
import { MyProposal, Proposal, proposalService } from '../../../services/proposals';

vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u', username: 'ana' }, isAuthenticated: true, logout: vi.fn() }),
}));
vi.mock('../../../services/api', () => ({
  noteService: { getNotes: vi.fn(), getGroups: vi.fn(), getUserSortPreferences: vi.fn() },
  templateService: { list: vi.fn() },
}));
vi.mock('../../../services/proposals', async original => ({
  ...(await original<typeof import('../../../services/proposals')>()),
  proposalService: { list: vi.fn(), mine: vi.fn() },
}));

const note = (id: string, title: string, state: Proposal['state'] = 'waiting') =>
  ({
    id,
    kind: 'note',
    state,
    by: 'assistant',
    name: 'Claude',
    title,
    content: '',
    createdAt: '2026-12-20T10:00:00Z',
  }) as Proposal;
let here = '';
const Here = () => {
  here = useLocation().pathname;
  return null;
};
const show = async (waiting: Proposal[], done: Proposal[] = [], mine: MyProposal[] = []) => {
  vi.mocked(proposalService.mine).mockResolvedValue(mine);
  vi.mocked(proposalService.list).mockResolvedValue({ waiting, done });
  render(
    <MemoryRouter initialEntries={['/notes']}>
      <FoldersProvider account="u">
        <ProposalsProvider account="u">
          <Navigation />
          <Notes />
          <Here />
        </ProposalsProvider>
      </FoldersProvider>
    </MemoryRouter>
  );
  await screen.findByRole('heading', { name: 'Todas las notas' });
  await vi.waitFor(() => expect(proposalService.list).toHaveBeenCalled());
};
const side = () => within(screen.getByRole('navigation', { name: 'Principal' }));

beforeEach(() => {
  draftStore.clear();
  draftStore.activate('u');
  vi.mocked(noteService.getNotes).mockResolvedValue({ notes: [] });
  vi.mocked(noteService.getGroups).mockResolvedValue({ groups: [] });
  vi.mocked(noteService.getUserSortPreferences).mockResolvedValue({
    success: true,
    preferences: { sortType: 'date', sortDirection: 'desc' },
  });
});

it('con propuestas esperando, Notas, la barra y "Más" dicen cuántas y llevan a ellas', async () => {
  await show([note('1', 'Ideas'), note('2', 'Regalos')]);
  const strip = await screen.findByRole('link', { name: /2 propuestas esperan/ });
  expect(strip).toHaveTextContent('Ideas, Regalos');
  expect(strip).toHaveAttribute('href', '/proposals');
  expect(side().getByRole('link', { name: 'Propuestas, 2 esperan' })).toBeInTheDocument();
  await openMenu('Más');
  await userEvent.click(screen.getByRole('menuitem', { name: /Propuestas \(2\)/ }));
  expect(here).toBe('/proposals');
});

it('sin ninguna esperando no hay franja, pero lo hecho hace poco sigue a mano', async () => {
  await show([], [note('1', 'Ideas', 'accepted')]);
  expect(await side().findByRole('link', { name: 'Propuestas' })).toBeInTheDocument();
  expect(screen.queryByText(/propuestas? espera/)).toBeNull();
});

it('quien solo ha propuesto a otros también tiene por dónde ver qué ha sido', async () => {
  await show([], [], [{ id: 'm', state: 'waiting' } as MyProposal]);
  expect(await side().findByRole('link', { name: 'Propuestas' })).toBeInTheDocument();
});

it('quien no tiene ninguna propuesta no ve ninguna entrada', async () => {
  await show([]);
  await openMenu('Más');
  expect(screen.getByRole('menuitem', { name: 'Papelera' })).toBeInTheDocument();
  expect(screen.queryByText(/Propuestas/i)).toBeNull();
});
