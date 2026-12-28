import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosHeaders } from 'axios';
import toast, { Toaster } from 'react-hot-toast';
import { MemoryRouter } from 'react-router-dom';
import { ProposalsProvider } from '../../contexts/ProposalsContext';
import api from '../../services/api';
import type { MyProposal, Proposal } from '../../services/proposals';
import * as confirmDialogs from '../../utils/confirmDialog';
import Proposals from '../Proposals';

const text = (...lines: string[]) => lines.join('\n');
const proposal = (over: Partial<Proposal>): Proposal => ({
  id: 'p1',
  kind: 'change',
  state: 'waiting',
  decidedBy: null,
  by: 'assistant',
  name: 'Claude',
  reason: 'Lo dijiste ayer',
  title: 'Compra',
  content: text('leche entera', 'pan', 'huevos'),
  base: { title: 'Compra', content: text('leche', 'pan'), version: 3, read: true },
  note: { id: 'n1', title: 'Compra', content: text('leche', 'pan'), version: 3, trashed: false },
  folder: null,
  group: null,
  decider: null,
  reminder: null,
  createdAt: '2026-12-25T10:00:00.000Z',
  expiresAt: '2027-01-24T10:00:00.000Z',
  decidedAt: null,
  undoable: false,
  ...over,
});
const aNote = (over: Partial<Proposal> = {}) =>
  proposal({ kind: 'note', title: 'Ideas', content: 'una\ndos', base: null, note: null, ...over });
const aReminder = (dateTime: string, hasTime = true) =>
  proposal({
    kind: 'reminder',
    title: 'Llamar al dentista',
    content: '',
    base: null,
    note: null,
    reminder: { id: null, dateTime, hasTime },
  });

let lists: { waiting: Proposal[]; done: Proposal[]; proposals?: MyProposal[] };
const post = vi.spyOn(api, 'post');
const get = vi.spyOn(api, 'get');
/** Un fallo de la API, como llega de axios. Sin estado, no ha habido respuesta. */
const refusal = (code: string, extra = {}, status = 409) =>
  new AxiosError('x', status ? 'ERR_BAD_REQUEST' : 'ERR_NETWORK', undefined, null, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { error: { code, message: code }, ...extra },
  });
const offline = () => new AxiosError('Network Error', 'ERR_NETWORK');

beforeEach(() => {
  toast.remove();
  lists = { waiting: [], done: [] };
  get.mockReset().mockImplementation(async () => ({ data: structuredClone(lists) }));
  post.mockReset().mockImplementation(async () => ({ data: { proposal: lists.waiting[0] } }));
});

const show = (at = '/proposals') =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <ProposalsProvider account="a">
        <Proposals />
      </ProposalsProvider>
      <Toaster />
    </MemoryRouter>
  );
const open = async (one: Proposal) => {
  lists.waiting = [one];
  show(`/proposals?id=${one.id}`);
  await screen.findByText(/Lo dijiste ayer/);
};
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const sent = () => post.mock.calls[post.mock.calls.length - 1];

it('sin nada que mirar lo dice', async () => {
  show();
  expect(await screen.findByText(/Nada que mirar/)).toBeInTheDocument();
});

it('enseña las que esperan y lo hecho, y de la lista se pasa a cada una', async () => {
  lists = {
    waiting: [proposal({}), aNote({ id: 'p2' })],
    done: [aNote({ id: 'p3', title: 'Apuntada', state: 'accepted', decidedBy: 'level' })],
  };
  show();
  const waiting = await screen.findByRole('list', { name: 'Esperan' });
  expect(within(waiting).getAllByRole('listitem')).toHaveLength(2);
  expect(waiting).toHaveTextContent('Entran 2 líneas, sale 1');
  expect(screen.getByRole('list', { name: 'Hecho hace poco' })).toHaveTextContent('Lo hizo Claude');
  await userEvent.click(within(waiting).getByRole('link', { name: /Ideas/ }));
  expect(await screen.findByRole('heading', { name: 'Ideas' })).toHaveFocus();
  await userEvent.click(screen.getByRole('link', { name: 'Volver a las propuestas' }));
  expect(await screen.findByRole('list', { name: 'Esperan' })).toBeInTheDocument();
});

it('la de otra persona dice quién es, en la lista y al mirarla', async () => {
  lists.waiting = [proposal({ by: 'person', name: 'Marta', reason: null })];
  show();
  const waiting = await screen.findByRole('list', { name: 'Esperan' });
  expect(waiting).toHaveTextContent('Marta propone: Entran 2 líneas');
  await userEvent.click(within(waiting).getByRole('link'));
  expect(await screen.findByText(/^Marta, /)).toBeInTheDocument();
  expect(screen.queryByText(/asistente/)).toBeNull();
});

it('la de un grupo dice cuál es, y lo decidido, quién lo decidió', async () => {
  const group = { id: 'g1', name: 'Familia' };
  const theirs = (over: Partial<Proposal>) =>
    proposal({ by: 'person', name: 'Marta', group, ...over });
  lists = {
    waiting: [theirs({ note: { ...proposal({}).note!, content: 'otra cosa', version: 4 } })],
    done: [
      theirs({ id: 'p2', state: 'accepted', decider: 'Bea' }),
      theirs({ id: 'p3', state: 'accepted' }),
      theirs({ id: 'p4', state: 'undone', decider: 'Cuenta eliminada' }),
    ],
  };
  show();
  const done = within(await screen.findByRole('list', { name: 'Hecho hace poco' }));
  const said = done.getAllByRole('listitem').map(item => item.textContent);
  expect(said[0]).toContain('De Marta, lo aceptó Bea');
  expect(said[1]).toContain('De Marta, lo aceptaste tú');
  expect(said[2]).toContain('Lo deshizo una cuenta eliminada');
  expect(done.getAllByRole('link', { name: 'Abrir la nota Compra' })[0]).toHaveAttribute(
    'href',
    '/groups?group=g1&note=n1'
  );
  const waiting = screen.getByRole('list', { name: 'Esperan' });
  expect(waiting).toHaveTextContent('Cambio en una nota de Familia');
  await userEvent.click(within(waiting).getByRole('link'));
  expect(await screen.findByText(/^Marta, .*, en Familia$/)).toBeInTheDocument();
  expect(screen.getByText('Han cambiado esta nota después')).toBeInTheDocument();
});

it('las mías de un grupo llevan a él y dicen a quién esperan aunque su autor ya no esté', async () => {
  const mine = (id: string, over: Partial<MyProposal>) =>
    ({
      id,
      state: 'waiting',
      owner: null,
      group: { id: 'g1', name: 'Familia' },
      note: { id: 'n1', title: 'Compra', version: 1, content: 'pan' },
      createdAt: '2026-12-25T10:00:00.000Z',
      decidedAt: null,
      ...over,
    }) as MyProposal;
  lists.proposals = [mine('m1', {}), mine('m2', { state: 'accepted', owner: 'Cuenta eliminada' })];
  const confirm = vi.spyOn(confirmDialogs, 'confirmDialog').mockResolvedValue(false);
  show();
  const list = within(await screen.findByRole('list', { name: 'Las tuyas' }));
  const [first, second] = list.getAllByRole('listitem');
  expect(first).toHaveTextContent('Espera a quien administra Familia');
  expect(second).toHaveTextContent('Aceptada por una cuenta eliminada');
  expect(within(first).getByRole('link')).toHaveAttribute('href', '/groups?group=g1&note=n1');
  await userEvent.click(within(first).getByRole('button', { name: /^Retirar/ }));
  expect(confirm.mock.calls[0][0].message).toMatch(/^Quien administra Familia dejará de verla/);
});

it('las que he hecho yo dicen qué ha sido de cada una, y la que espera se retira', async () => {
  const mine = (id: string, over: Partial<MyProposal>) =>
    ({
      id,
      state: 'waiting',
      owner: 'Ana',
      note: { id: 'n1', title: 'Compra', version: 1, content: 'pan' },
      createdAt: '2026-12-25T10:00:00.000Z',
      decidedAt: null,
      ...over,
    }) as MyProposal;
  lists.proposals = [
    mine('m1', {}),
    mine('m2', { state: 'accepted' }),
    mine('m3', { state: 'rejected', note: null }),
  ];
  vi.spyOn(confirmDialogs, 'confirmDialog').mockResolvedValue(true);
  const remove = vi.spyOn(api, 'delete').mockResolvedValue({ data: '' });
  show();
  const cards = within(await screen.findByRole('list', { name: 'Las tuyas' })).getAllByRole(
    'listitem'
  );
  expect(cards[0]).toHaveTextContent('Espera a Ana');
  expect(cards[1]).toHaveTextContent('Aceptada por Ana');
  expect(cards[2]).toHaveTextContent('Una nota que ya no vesNo aceptada por Ana');
  expect(screen.getAllByRole('link', { name: 'Abrir la nota Compra' })[0]).toHaveAttribute(
    'href',
    '/groups?note=n1'
  );
  lists.proposals = [];
  await userEvent.click(button('Retirar la propuesta de Compra'));
  expect(remove).toHaveBeenCalledWith('/proposals/mine/m1');
  await waitFor(() => expect(screen.queryByRole('list', { name: 'Las tuyas' })).toBeNull());
});

it('un cambio se acepta entero con la versión que se tiene delante', async () => {
  await open(proposal({}));
  lists = { waiting: [], done: [] };
  await userEvent.click(button('Aceptar'));
  expect(sent()).toEqual([
    '/proposals/p1/accept',
    { version: 3, title: 'Compra', content: text('leche entera', 'pan', 'huevos') },
  ]);
  expect(await screen.findByText(/Nada que mirar/)).toBeInTheDocument();
  await userEvent.click(button('Deshacer'));
  await waitFor(() => expect(sent()[0]).toBe('/proposals/p1/undo'));
});

it('de un cambio se puede dejar fuera una línea', async () => {
  await open(proposal({}));
  const eggs = button('Entra: huevos');
  expect(eggs).toHaveAttribute('aria-pressed', 'true');
  await userEvent.click(eggs);
  expect(eggs).toHaveAttribute('aria-pressed', 'false');
  await userEvent.click(button('Aceptar lo elegido'));
  expect(sent()[1]).toMatchObject({ content: text('leche entera', 'pan') });
});

it('lo que la persona cambió después se queda', async () => {
  await open(
    proposal({
      note: {
        id: 'n1',
        title: 'La compra',
        content: text('leche', 'pan', 'mío'),
        version: 5,
        trashed: false,
      },
    })
  );
  expect(screen.getByText('Has cambiado esta nota después')).toBeInTheDocument();
  await userEvent.click(button('Aceptar'));
  expect(sent()[1]).toEqual({
    version: 5,
    title: 'La compra',
    content: text('leche entera', 'pan', 'huevos', 'mío'),
  });
});

const newer = {
  note: { id: 'n1', title: 'Compra', content: text('leche', 'pan', 'té'), version: 4 },
};

it('si la nota cambia mientras se mira, el cambio se coloca sobre el texto nuevo', async () => {
  await open(proposal({}));
  await userEvent.click(button('Sale: leche'));
  post.mockRejectedValueOnce(refusal('NOTE_CONFLICT', newer));
  await userEvent.click(button('Aceptar lo elegido'));
  expect(await screen.findByText('Has cambiado esta nota después')).toBeInTheDocument();
  expect(screen.getByText('té')).toBeInTheDocument();
  expect(button('Sale: leche')).toHaveAttribute('aria-pressed', 'false');
  await userEvent.click(button('Aceptar lo elegido'));
  expect(sent()[1]).toMatchObject({
    version: 4,
    content: text('leche', 'leche entera', 'pan', 'huevos', 'té'),
  });
});

it('lo escrito a mano no se pierde con un choque: se enseña al lado del texto de ahora', async () => {
  await open(proposal({}));
  await userEvent.click(button('Escribirlo a mano'));
  const box = screen.getByLabelText('Texto');
  expect(box).toHaveValue(text('leche entera', 'pan', 'huevos'));
  await userEvent.clear(box);
  await userEvent.type(box, 'lo mío');
  post.mockRejectedValueOnce(refusal('NOTE_CONFLICT', newer));
  await userEvent.click(button('Aceptar'));
  const now = await screen.findByRole('region', { name: 'Así está la nota ahora' });
  expect(now).toHaveTextContent('té');
  expect(screen.getByLabelText('Texto')).toHaveValue('lo mío');
  // Ni con la lista recargada ni al salir y volver a entrar.
  await userEvent.click(screen.getByRole('link', { name: 'Volver a las propuestas' }));
  await userEvent.click(await screen.findByRole('link', { name: /Compra/ }));
  expect(await screen.findByLabelText('Texto')).toHaveValue('lo mío');
  expect(screen.getByRole('region', { name: 'Así está la nota ahora' })).toHaveTextContent('té');
  await userEvent.click(button('Guardar mi texto'));
  expect(sent()[1]).toEqual({ version: 4, title: 'Compra', content: 'lo mío' });
});

it('un choque que llega después de salir no pisa lo escrito al volver a entrar', async () => {
  await open(proposal({}));
  await userEvent.click(button('Escribirlo a mano'));
  await userEvent.type(screen.getByLabelText('Texto'), ' uno');
  let fail = (_error: unknown) => {};
  post.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  await userEvent.click(button('Aceptar'));
  const back = () => userEvent.click(screen.getByRole('link', { name: 'Volver a las propuestas' }));
  await back();
  await userEvent.click(await screen.findByRole('link', { name: /Compra/ }));
  await userEvent.type(await screen.findByLabelText('Texto'), ' y dos');
  await back();
  await act(async () => fail(refusal('NOTE_CONFLICT', newer)));
  await userEvent.click(await screen.findByRole('link', { name: /Compra/ }));
  expect(await screen.findByLabelText('Texto')).toHaveValue(
    text('leche entera', 'pan', 'huevos uno y dos')
  );
});

it('sin conexión no se decide nada, se dice y no se pierde lo escrito', async () => {
  await open(aNote());
  await userEvent.click(button('Cambiar'));
  await userEvent.type(screen.getByLabelText('Título'), ' de hoy');
  post.mockRejectedValueOnce(offline());
  await userEvent.click(button('Guardar la nota'));
  expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión');
  expect(screen.getByLabelText('Título')).toHaveValue('Ideas de hoy');
  await userEvent.click(button('Guardar la nota'));
  expect(sent()[1]).toEqual({ title: 'Ideas de hoy', content: 'una\ndos', folderId: null });
});

it('si la carpeta que se ve ya no está, no se guarda y la pantalla se pone al día', async () => {
  await open(aNote({ folder: { id: 7, name: 'Casa' } }));
  post.mockRejectedValueOnce(refusal('PROPOSAL_FOLDER_CHANGED'));
  await userEvent.click(button('Guardar la nota'));
  expect(sent()[1]).toEqual({ folderId: 7 });
  expect(await screen.findByRole('alert')).toHaveTextContent('La carpeta que veías ya no está');
  expect(screen.queryByText('Casa')).toBeNull();
  expect(screen.getByText('Sin carpeta')).toBeInTheDocument();
  await userEvent.click(button('Guardar la nota'));
  expect(sent()[1]).toEqual({ folderId: null });
});

it.each([
  ['un cambio', proposal({}), 'Escribirlo a mano', 'Texto', 'Aceptar'],
  ['una nota', aNote(), 'Cambiar', 'Texto', 'Guardar la nota'],
  ['un recordatorio', aReminder('2030-03-01T09:00:00.000Z'), 'Cambiar', 'Descripción', 'Ponerlo'],
])('mientras se acepta %s no se puede escribir', async (_what, one, edit, label, accept) => {
  await open(one);
  await userEvent.click(button(edit));
  await userEvent.type(screen.getByLabelText(label), ' mío');
  const written = (screen.getByLabelText(label) as HTMLTextAreaElement).value;
  let fail = (_error: unknown) => {};
  post.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
  await userEvent.click(button(accept));
  expect(screen.getByLabelText(label)).toBeDisabled();
  await userEvent.type(screen.getByLabelText(label), ' perdido');
  // El navegador quita el foco de lo que se desactiva; jsdom, no.
  act(() => (document.activeElement as HTMLElement).blur());
  await act(async () => fail(one.kind === 'change' ? refusal('NOTE_CONFLICT', newer) : offline()));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(screen.getByLabelText(label)).toBeEnabled();
  expect(screen.getByLabelText(label)).toHaveValue(written);
  expect(screen.getByRole('button', { name: /^(Aceptar|Guardar|Ponerlo)/ })).toHaveFocus();
});

it('si ya se decidió en otro sitio lo dice y no deja insistir', async () => {
  await open(aNote());
  post.mockRejectedValueOnce(refusal('PROPOSAL_DECIDED'));
  await userEvent.click(button('Rechazar'));
  expect(sent()).toEqual(['/proposals/p1/reject', {}]);
  expect(await screen.findByRole('alert')).toHaveTextContent('ya se había decidido');
  expect(button('Guardar la nota')).toBeDisabled();
});

it('un recordatorio se acepta tal cual o con otro día', async () => {
  await open(aReminder('2030-03-01T09:00:00.000Z'));
  expect(screen.getByText('Viernes 1 de marzo de 2030, a las 10:00')).toBeInTheDocument();
  post.mockRejectedValueOnce(offline());
  await userEvent.click(button('Ponerlo'));
  expect(sent()[1]).toEqual({});
  await screen.findByRole('alert');
  await userEvent.click(button('Cambiar'));
  const day = screen.getByLabelText('Día');
  await userEvent.clear(day);
  await userEvent.type(day, '2030-03-02');
  await userEvent.click(button('Ponerlo'));
  expect(sent()[1]).toEqual({
    title: 'Llamar al dentista',
    content: '',
    dateTime: '2030-03-02T09:00:00.000Z',
    hasTime: true,
  });
});

it('un recordatorio que ya ha pasado pide otra fecha', async () => {
  await open(aReminder('2020-03-01T09:00:00.000Z'));
  expect(screen.getByText(/ya ha pasado/)).toBeInTheDocument();
  expect(screen.getByLabelText('Día')).toHaveValue('2020-03-01');
});

it('lo que hizo solo un asistente se ve y se deshace desde la lista', async () => {
  lists.done = [
    proposal({ state: 'accepted', decidedBy: 'level', undoable: true }),
    proposal({ id: 'p2', title: 'Vieja', state: 'accepted', decidedBy: 'person' }),
  ];
  show();
  const undo = await screen.findAllByRole('button', { name: /^Deshacer/ });
  expect(undo).toHaveLength(1);
  post.mockRejectedValueOnce(refusal('NOTE_CONFLICT', newer));
  await userEvent.click(undo[0]);
  expect(sent()).toEqual(['/proposals/p1/undo', {}]);
  expect(await screen.findByText(/No se ha deshecho/)).toBeInTheDocument();
});

it('una recarga de fondo no toca la que se está mirando', async () => {
  await open(proposal({}));
  await userEvent.click(button('Entra: huevos'));
  lists.waiting = [];
  await act(async () => {
    window.dispatchEvent(new Event('focus'));
  });
  expect(get.mock.calls.filter(([url]) => url === '/proposals')).toHaveLength(2);
  expect(button('Entra: huevos')).toHaveAttribute('aria-pressed', 'false');
});
