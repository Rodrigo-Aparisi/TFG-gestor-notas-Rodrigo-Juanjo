import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { Toaster, toast } from 'react-hot-toast';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ConfirmHost } from '../../components/ConfirmHost';
import { moments } from '../../components/Inbox/InboxActions';
import { PhoneNotices } from '../../components/Phone/PhoneNotices';
import { FoldersProvider } from '../../contexts/FoldersContext';
import { draftStore } from '../../services/draftStore';
import '../../services/offline/events';
import { FakeServer } from '../../services/offline/__tests__/fakeServer';
import { destroyDb } from '../../services/offline/db';
import { phone } from '../../services/offline/phone';
import { closeSession } from '../../services/sessionLifecycle';
import { tokenStore } from '../../services/tokenStore';
import Notes from '../Notes';

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'ana' }, logout: vi.fn() }),
}));

let server: FakeServer;
let casa: string[] = [];
let reminders: { id: string; title: string; dateTime: string; noteId: string }[] = [];
/** La petición que debe fallar, por su método y su ruta. */
let broken = '';

/** Las rutas de la API, sobre el servidor de mentira. */
async function route({ method, url: path, data }: InternalAxiosRequestConfig): Promise<unknown> {
  const url = path!.replace(/^\//, '').split('?')[0];
  const [area, id, , last] = url.split('/');
  if (broken && `${method} ${url}`.startsWith(broken))
    throw { response: { status: 500, data: {} } };
  if (url === 'notes/upload-image') {
    const attachment = await server.uploadPhoto('a', data as Blob);
    return {
      attachment: {
        id: attachment,
        url: `/api/media/pending/${crypto.randomUUID()}/attachments/${attachment}`,
        type: 'image/png',
        width: 1,
        height: 1,
        size: 4,
      },
    };
  }
  const body = data ? JSON.parse(String(data)) : {};
  if (url === 'notes' && method === 'get') return { notes: await server.list() };
  if (url === 'notes') return server.create(body);
  if (url === 'notes/trash' && method === 'post')
    return server.trash(body.noteIds[0], body.confirmShared);
  if (area === 'notes' && url.endsWith('/restore'))
    return { note: await server.restore(url.split('/')[2]) };
  if (area === 'notes' && url.endsWith('/inbox'))
    return { note: await server.inbox(id, body.inbox) };
  if (area === 'notes' && url.endsWith('/attachments'))
    return { items: await server.attachPhoto(id, body.attachmentId) };
  if (area === 'notes' && url.includes('/attachments/')) {
    const row = server.rows.get(id)!;
    row.attachments = row.attachments!.filter(item => item.id !== last);
    row.images = row.attachments.map(item => item.url!);
    return {};
  }
  if (area === 'notes' && method === 'put') {
    // Como el de verdad: lo que no se manda se queda como estaba.
    const { title, content } = server.rows.get(id)!;
    return { note: await server.update(id, { title, content, ...body }) };
  }
  if (!server.online) throw new Error('Network Error');
  if (url === 'groups/add-note') {
    casa.push(body.noteId);
    return {};
  }
  if (area === 'groups' && method === 'delete') {
    casa = casa.filter(note => note !== last);
    return {};
  }
  if (url === 'groups')
    return { groups: [{ id: '1', name: 'Casa', color: '#336699', note_ids: [...casa] }] };
  if (url === 'reminders' && method === 'post') {
    const reminder = { ...body, id: 'r', createdAt: body.dateTime, updatedAt: body.dateTime };
    reminders.push(reminder);
    return { reminder };
  }
  if (area === 'reminders' && method === 'delete') {
    reminders = [];
    return { emailSent: false };
  }
  if (area === 'reminders') return { reminders: [] };
  return {};
}
vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  actual.default.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const base = { config, statusText: '', headers: {} };
    try {
      return { ...base, status: 200, data: (await route(config)) ?? {} } as AxiosResponse;
    } catch (error) {
      const failed = error as { response?: { status: number; data: object }; note?: unknown };
      if (!failed.response) throw new AxiosError('Network Error', 'ERR_NETWORK', config);
      const response = {
        ...base,
        ...failed.response,
        data: { ...failed.response.data, note: failed.note },
      } as AxiosResponse;
      throw new AxiosError('No', 'ERR_BAD_REQUEST', config, null, response);
    }
  };
  return actual;
});

const Where = () => <output data-testid="where">{useLocation().search}</output>;
const show = async (at = '/notes?group=inbox') => {
  const view = render(
    <MemoryRouter initialEntries={[at]}>
      <FoldersProvider account="ana">
        <Routes>
          <Route path="/notes" element={<Notes />} />
        </Routes>
        <Where />
        <PhoneNotices />
        <ConfirmHost />
        {/* Sin espera al cerrar: si no, el aviso de una prueba borra el de la siguiente. */}
        <Toaster toastOptions={{ removeDelay: 0 }} />
      </FoldersProvider>
    </MemoryRouter>
  );
  await act(async () => void (await phone.ready()));
  return view;
};
const press = async (name: string | RegExp, inside: HTMLElement = document.body) => {
  const button = await within(inside).findByRole('button', { name });
  await act(async () => void fireEvent.click(button));
};
const pick = async (name: string | RegExp) => press(name, await screen.findByRole('dialog'));
const cards = () =>
  Array.from(document.querySelectorAll('[data-note-id]'), tile =>
    tile.getAttribute('data-note-id')
  );
const isIn = (id: string) => server.rows.get(id)!.inbox;
const capture = (id: string, title: string, content = '') =>
  Object.assign(server.put(id, title, content), { inbox: true });
const cut = async () => {
  server.online = false;
  await act(async () => void (await phone.state().sync!.request({ pull: true })));
};
const back = async () => {
  server.online = true;
  await act(async () => void (await phone.state().sync!.request()));
};

const start = async (mode: 'on' | 'off') => {
  localStorage.setItem('olympus.phone.ana', mode);
  phone.activate('ana');
  await phone.ready();
  await waitFor(() => expect(phone.state().sync?.state.running ?? false).toBe(false));
};
beforeEach(() => {
  // La base de mentira devuelve las fotos como objetos sueltos, y pintarlas fallaría.
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:foto');
  toast.remove();
  localStorage.clear();
  closeSession();
  draftStore.clear();
  draftStore.activate('ana');
  tokenStore.set('token');
  casa = [];
  reminders = [];
  broken = '';
  server = new FakeServer();
  server.put('a', 'Compra', 'pan de centeno');
  server.put('b', 'Viaje', 'maleta');
  capture('x', 'Panadería', 'Abren temprano, tienen centeno');
});
afterEach(async () => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'clipboard');
  await act(async () => {
    closeSession();
    await phone.logout();
  });
  await new Promise(resolve => setTimeout(resolve, 20));
  await destroyDb('ana');
});

describe.each(['on', 'off'] as const)('la bandeja, con la copia del teléfono en %s', mode => {
  beforeEach(() => start(mode));

  it('no se mezcla con Todas, pero avisa y la búsqueda la encuentra', async () => {
    await show('/notes');
    const strip = await screen.findByRole('link', { name: /1 cosa en la bandeja/ });
    expect(cards().sort()).toEqual(['a', 'b']);
    fireEvent.change(screen.getByLabelText('Buscar en notas'), { target: { value: 'temprano' } });
    const found = await screen.findByRole('region', { name: 'En la bandeja' });
    expect(within(found).getByRole('button', { name: 'Panadería' })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Buscar en notas'), { target: { value: '' } });
    fireEvent.click(strip);
    expect(await screen.findByRole('heading', { name: 'Bandeja' })).toBeInTheDocument();
    expect(cards()).toEqual(['x']);
    expect(screen.getByTestId('where').textContent).toBe('?group=inbox');
  });

  it('va a una carpeta, y deshacer la devuelve a la bandeja y la saca de la carpeta', async () => {
    await show();
    await press('Carpeta: Panadería');
    await pick('Casa');
    expect(await screen.findByText('En Casa')).toBeInTheDocument();
    expect(await screen.findByText('Todo ordenado')).toBeInTheDocument();
    await waitFor(() => expect([isIn('x'), casa]).toEqual([false, ['x']]));
    await press('Deshacer');
    await waitFor(() => expect([isIn('x'), casa]).toEqual([true, []]));
    await waitFor(() => expect(cards()).toEqual(['x']));
  });

  it('sin carpeta sale de la bandeja y queda en Todas', async () => {
    await show();
    await press('Carpeta: Panadería');
    await pick(/Sin carpeta/);
    expect(await screen.findByText('En Todas las notas')).toBeInTheDocument();
    await waitFor(() => expect([isIn('x'), casa]).toEqual([false, []]));
  });

  it('un recordatorio no la saca de la bandeja, y se puede deshacer', async () => {
    await show();
    await press('Recordar: Panadería');
    await pick('Mañana, 10:00');
    expect(await screen.findByText('Te lo recuerdo: mañana, 10:00')).toBeInTheDocument();
    expect(reminders).toMatchObject([{ title: 'Panadería', noteId: 'x' }]);
    expect(cards()).toEqual(['x']);
    await press('Deshacer');
    await waitFor(() => expect(reminders).toEqual([]));
  });

  it('se junta con la nota que habla de lo mismo, y deshacer deja las dos como estaban', async () => {
    await show();
    await press('Juntar: Panadería');
    const options = within(await screen.findByRole('list', { name: 'Notas' })).getAllByRole(
      'button'
    );
    expect(options[0]).toHaveTextContent('También habla de: centeno');
    expect(options[1]).toHaveTextContent('Sin carpeta');
    await act(async () => void fireEvent.click(options[0]));
    expect(await screen.findByText('Añadido a Compra')).toBeInTheDocument();
    await waitFor(() => expect(server.rows.get('x')!.is_deleted).toBe(true));
    expect(server.text('a')).toMatch(/^Compra\|pan de centeno\n[^]*Panadería[^]*temprano/);
    await press('Deshacer');
    await waitFor(() => expect(server.rows.get('x')!.is_deleted).toBe(false));
    await waitFor(() => expect(server.text('a')).toBe('Compra|pan de centeno'));
    await waitFor(() => expect(cards()).toEqual(['x']));
  });

  it('tirar la manda a la papelera', async () => {
    await show();
    await press('Tirar: Panadería');
    await waitFor(() => expect(server.rows.get('x')!.is_deleted).toBe(true));
    expect(await screen.findByRole('button', { name: 'Deshacer' })).toBeInTheDocument();
  });

  it('pega lo copiado, y dice si no hay nada', async () => {
    const readText = vi.fn().mockResolvedValue('');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText } });
    await show();
    await press('Pegar');
    expect(await screen.findByRole('dialog', { name: 'Nada que pegar' })).toBeInTheDocument();
    await press('Entendido');
    readText.mockResolvedValue('Llamar al taller');
    await press('Pegar');
    expect(await screen.findByText('Pegado en la bandeja')).toBeInTheDocument();
    await waitFor(() => expect(cards()).toHaveLength(2));
    await waitFor(() => expect(server.rows.size).toBe(4));
    expect(Array.from(server.rows.values()).filter(row => row.inbox)).toHaveLength(2);
  });
});

it('si la papelera falla al juntar, la captura no se pierde y lo dice', async () => {
  await start('off');
  await show();
  broken = 'post notes/trash';
  await press('Juntar: Panadería');
  await pick(/Compra/);
  expect(
    await screen.findByText('La nota se ha juntado, pero la captura sigue en la bandeja')
  ).toBeInTheDocument();
  expect(server.rows.get('x')!.is_deleted).toBe(false);
});

it('si el texto no se guarda, la foto ya añadida se quita y la captura sigue ahí', async () => {
  await start('off');
  const photo = await server.uploadPhoto('x', new Blob(['foto']));
  await server.attachPhoto('x', photo);
  vi.spyOn(phone, 'image').mockResolvedValue(new Blob(['foto'], { type: 'image/png' }));
  await show();
  broken = 'put notes/a';
  await press('Juntar: Panadería');
  await pick(/Compra/);
  await waitFor(() => expect(server.calls).toContain('upload'));
  await waitFor(() => expect(server.rows.get('a')!.images).toEqual([]));
  expect(server.text('a')).toBe('Compra|pan de centeno');
  expect(server.rows.get('x')!.is_deleted).toBe(false);
  expect(screen.queryByText('Añadido a Compra')).not.toBeInTheDocument();
});

it('sin conexión se ordena igual: se ve en su carpeta, no deja recordar y sube al volver', async () => {
  await start('on');
  const { unmount } = await show();
  await screen.findByRole('button', { name: 'Panadería' });
  await cut();
  expect(screen.getByRole('button', { name: 'Recordar: Panadería' })).toBeDisabled();
  await press('Carpeta: Panadería');
  await pick('Casa');
  expect(await screen.findByText('Todo ordenado')).toBeInTheDocument();
  expect(isIn('x')).toBe(true);
  unmount();
  await show('/notes?group=1');
  await waitFor(() => expect(cards()).toEqual(['x']));
  await back();
  expect([isIn('x'), casa]).toEqual([false, ['x']]);
});

it('una foto capturada sin conexión se junta con otra nota y llega con ella', async () => {
  await start('on');
  await show();
  await screen.findByRole('button', { name: 'Panadería' });
  await cut();
  const blob = new Blob(['foto'], { type: 'image/png' });
  await act(
    async () =>
      void (await phone
        .state()
        .store!.capture('f', { title: 'Foto del 24 de diciembre', content: '' }, [
          { id: crypto.randomUUID(), blob },
        ]))
  );
  await press('Juntar: Foto del 24 de diciembre');
  await pick(/Compra/);
  expect(await screen.findByText('Añadido a Compra')).toBeInTheDocument();
  await back();
  await waitFor(() => expect(server.rows.get('a')!.images).toHaveLength(1));
  expect(server.rows.get('f')?.is_deleted ?? true).toBe(true);
});

it('dice cuántas capturas han subido', async () => {
  await start('on');
  await show();
  await cut();
  await act(
    async () => void (await phone.state().store!.capture('n', { title: 'Taller', content: '' }))
  );
  await back();
  expect(await screen.findByText('1 captura subida. Todo al día')).toBeInTheDocument();
});

it('propone solo momentos que no han pasado', () => {
  const at = (when: string) => moments(new Date(when)).map(({ label }) => label);
  expect(at('2026-12-24T12:00')).toEqual(['Hoy, 17:00', 'Mañana, 10:00', 'Lunes 28, 9:00']);
  expect(at('2026-12-24T18:00')[0]).toBe('Hoy, 21:00');
  expect(at('2026-12-24T22:00')).toEqual(['Mañana, 10:00', 'Lunes 28, 9:00']);
});
