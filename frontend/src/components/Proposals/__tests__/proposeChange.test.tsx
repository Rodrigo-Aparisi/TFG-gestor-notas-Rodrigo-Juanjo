/** Proponer un cambio en una nota que otra persona solo deja leer. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosHeaders } from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { ProposalsProvider } from '../../../contexts/ProposalsContext';
import { useNoteDrafts } from '../../../hooks/useNoteDrafts';
import * as phones from '../../../hooks/usePhone';
import api from '../../../services/api';
import { draftStore } from '../../../services/draftStore';
import type { MyProposal } from '../../../services/proposals';
import type { SharedNote } from '../../../types';
import * as confirmDialogs from '../../../utils/confirmDialog';
import SharedEditor from '../../Notes/SharedEditor';

const note: SharedNote = {
  id: 'n1',
  version: 3,
  title: 'Compra',
  content: 'pan',
  color: null,
  images: [],
  shared_by: 'Ana',
  can_edit: false,
  include_images: true,
  created_at: '2026-12-01',
};
const waiting: MyProposal = {
  id: 'm1',
  state: 'waiting',
  owner: 'Ana',
  group: null,
  reason: 'Falta',
  title: 'Compra',
  content: 'pan y leche',
  base: { title: 'Compra', content: 'pan', version: 2 },
  note: { id: 'n1', title: 'Compra', version: 3, content: 'pan' },
  createdAt: '2026-12-25T10:00:00Z',
  expiresAt: '2027-01-24T10:00:00Z',
  decidedAt: null,
};
let mine: MyProposal[];
const get = vi.spyOn(api, 'get');
const post = vi.spyOn(api, 'post');
const confirm = vi.spyOn(confirmDialogs, 'confirmDialog');
const offline = vi.spyOn(phones, 'useOffline');
const saveEdit = vi.fn();
const onClose = vi.fn();

const Editor = ({ shown }: { shown: SharedNote }) => (
  <SharedEditor
    note={shown}
    drafts={useNoteDrafts<SharedNote>(saveEdit, 'shared')}
    onClose={onClose}
    onLeave={vi.fn()}
    onExport={vi.fn()}
  />
);
const page = (shown?: SharedNote) => (
  <MemoryRouter>
    <ProposalsProvider account="yo">{shown && <Editor shown={shown} />}</ProposalsProvider>
  </MemoryRouter>
);
const button = (name: string) => screen.getByRole('button', { name });
const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }));
const field = (name: string) => screen.getByRole('textbox', { name });

beforeEach(() => {
  draftStore.clear();
  draftStore.activate('yo');
  mine = [];
  get.mockReset().mockImplementation(async url => ({
    data: url === '/proposals/mine' ? { proposals: mine } : { waiting: [], done: [] },
  }));
  post.mockReset().mockImplementation(async () => {
    mine = [waiting];
    return { data: { proposal: waiting } };
  });
  confirm.mockReset().mockResolvedValue(false);
  offline.mockReset().mockReturnValue(false);
  onClose.mockReset();
});

it('se escribe aparte, se envía a su dueño y la nota dice que espera', async () => {
  render(page(note));
  await press('Proponer un cambio');
  expect(screen.getByRole('heading', { name: 'Proponer un cambio' })).toHaveFocus();
  expect(button('Enviar a Ana')).toBeDisabled();
  await userEvent.type(field('Texto'), ' y leche');
  await userEvent.type(field('Por qué (opcional)'), ' Falta ');
  await press('Enviar a Ana');
  expect(post).toHaveBeenCalledWith('/proposals/shared/n1', {
    version: 3,
    title: 'Compra',
    content: 'pan y leche',
    reason: 'Falta',
  });
  expect(await screen.findByText('Tu propuesta espera a Ana')).toBeInTheDocument();
  expect(button('Verla o cambiarla')).toHaveFocus();
  expect(saveEdit).not.toHaveBeenCalled();
});

it('la que espera se abre con lo que decía y la versión de la que partió', async () => {
  mine = [waiting];
  render(page(note));
  await press('Verla o cambiarla');
  expect(field('Texto')).toHaveValue('pan y leche');
  expect(field('Por qué (opcional)')).toHaveValue('Falta');
  await userEvent.type(field('Texto'), ' y té');
  await press('Enviar a Ana');
  expect(post.mock.calls[0][1]).toMatchObject({ version: 2, content: 'pan y leche y té' });
});

it('salir con algo escrito pregunta; sin nada escrito, no', async () => {
  render(page(note));
  await press('Proponer un cambio');
  await press('Cancelar');
  expect(confirm).not.toHaveBeenCalled();
  await press('Proponer un cambio');
  await userEvent.type(field('Texto'), '!');
  await userEvent.keyboard('{Escape}');
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  expect(field('Texto')).toHaveValue('pan!');
  confirm.mockResolvedValue(true);
  await userEvent.keyboard('{Escape}');
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});

it('lo escrito sigue ahí si la nota se cierra con "atrás" y se vuelve', async () => {
  const { rerender } = render(page(note));
  await press('Proponer un cambio');
  await userEvent.type(field('Texto'), '!');
  rerender(page());
  rerender(page(note));
  await press('Seguir con lo que escribías');
  expect(field('Texto')).toHaveValue('pan!');
});

it('abierta sin escribir nada, al volver parte de la nota de ahora', async () => {
  const { rerender } = render(page(note));
  await press('Proponer un cambio');
  rerender(page());
  rerender(page({ ...note, content: 'pan integral', version: 4 }));
  await press('Proponer un cambio');
  expect(field('Texto')).toHaveValue('pan integral');
  await userEvent.type(field('Texto'), '!');
  await press('Enviar a Ana');
  expect(post.mock.calls[0][1]).toMatchObject({ version: 4, content: 'pan integral!' });
});

it('mientras se envía no se puede escribir: se perdería al llegar la respuesta', async () => {
  let fail = (_: unknown) => {};
  post.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  render(page(note));
  await press('Proponer un cambio');
  await userEvent.type(field('Texto'), '!');
  await press('Enviar a Ana');
  for (const name of ['Título', 'Texto', 'Por qué (opcional)']) expect(field(name)).toBeDisabled();
  fail(new Error('red'));
  await waitFor(() => expect(field('Texto')).toBeEnabled());
  expect(field('Texto')).toHaveValue('pan!');
});

it('si la nota ha cambiado conserva lo escrito, la enseña y se envía sobre la de ahora', async () => {
  const now = { id: 'n1', title: 'Compra', content: 'pan integral', version: 4 };
  post.mockRejectedValueOnce(
    new AxiosError('x', 'ERR_BAD_REQUEST', undefined, null, {
      status: 409,
      statusText: '',
      headers: {},
      config: { headers: new AxiosHeaders() },
      data: { error: { code: 'NOTE_CONFLICT', message: 'x' }, note: now },
    })
  );
  render(page(note));
  await press('Proponer un cambio');
  await userEvent.type(field('Texto'), ' y leche');
  await press('Enviar a Ana');
  expect(await screen.findByRole('alert')).toHaveTextContent('La nota ha cambiado');
  expect(field('Texto')).toHaveValue('pan y leche');
  expect(screen.getByRole('region', { name: 'Así está la nota ahora' })).toHaveTextContent(
    'pan integral'
  );
  await press('Enviar a Ana');
  expect(post.mock.calls[1][1]).toMatchObject({ version: 4, content: 'pan y leche' });
});

it('sin conexión no se envía y se dice', async () => {
  const { rerender } = render(page(note));
  await press('Proponer un cambio');
  await userEvent.type(field('Texto'), '!');
  offline.mockReturnValue(true);
  rerender(page({ ...note }));
  expect(screen.getByRole('status')).toHaveTextContent('Sin conexión no se puede enviar');
  expect(button('Enviar a Ana')).toBeDisabled();
});

it('quien puede editar no propone', async () => {
  render(page({ ...note, can_edit: true }));
  await waitFor(() => expect(get).toHaveBeenCalledWith('/proposals/mine'));
  expect(screen.queryByRole('button', { name: 'Proponer un cambio' })).toBeNull();
});
