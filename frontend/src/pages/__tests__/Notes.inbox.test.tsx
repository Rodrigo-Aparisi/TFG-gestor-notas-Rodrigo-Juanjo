import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Toaster, toast } from 'react-hot-toast';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ConfirmHost } from '../../components/ConfirmHost';
import { moments } from '../../components/Inbox/InboxActions';
import { PhoneNotices } from '../../components/Phone/PhoneNotices';
import { FoldersProvider } from '../../contexts/FoldersContext';
import { draftStore } from '../../services/draftStore';
import '../../services/offline/events';
import { destroyDb } from '../../services/offline/db';
import { phone } from '../../services/offline/phone';
import { closeSession } from '../../services/sessionLifecycle';
import { tokenStore } from '../../services/tokenStore';
import Notes from '../Notes';
import { api } from './fakeApi';

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'ana' }, logout: vi.fn() }),
}));

vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  actual.default.defaults.adapter = async config => (await import('./fakeApi')).adapter(config);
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
const isIn = (id: string) => api.server.rows.get(id)!.inbox;
const capture = (id: string, title: string, content = '') =>
  Object.assign(api.server.put(id, title, content), { inbox: true });
const cut = async () => {
  api.server.online = false;
  await act(async () => void (await phone.state().sync!.request({ pull: true })));
};
const back = async () => {
  api.server.online = true;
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
  api.reset();
  api.server.put('a', 'Compra', 'pan de centeno');
  api.server.put('b', 'Viaje', 'maleta');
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
    const notice = () => screen.queryByRole('link', { name: /1 cosa en la bandeja/ });
    await waitFor(() => expect(notice()).toBeInTheDocument());
    expect(cards().sort()).toEqual(['a', 'b']);
    fireEvent.change(screen.getByLabelText('Buscar en notas'), { target: { value: 'temprano' } });
    const found = await screen.findByRole('region', { name: 'En la bandeja' });
    expect(within(found).getByRole('button', { name: 'Panadería' })).toBeInTheDocument();
    // Mientras se busca, el aviso no se pone delante de lo encontrado; al borrar vuelve.
    expect(notice()).toBeNull();
    fireEvent.change(screen.getByLabelText('Buscar en notas'), { target: { value: '' } });
    fireEvent.click(notice()!);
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
    await waitFor(() => expect([isIn('x'), api.casa]).toEqual([false, ['x']]));
    await press('Deshacer');
    await waitFor(() => expect([isIn('x'), api.casa]).toEqual([true, []]));
    await waitFor(() => expect(cards()).toEqual(['x']));
  });

  it('sin carpeta sale de la bandeja y queda en Todas', async () => {
    await show();
    await press('Carpeta: Panadería');
    await pick(/Sin carpeta/);
    expect(await screen.findByText('En Todas las notas')).toBeInTheDocument();
    await waitFor(() => expect([isIn('x'), api.casa]).toEqual([false, []]));
  });

  it('un recordatorio no la saca de la bandeja, y se puede deshacer', async () => {
    await show();
    await press('Recordar: Panadería');
    await pick('Mañana, 10:00');
    expect(await screen.findByText('Te lo recuerdo: mañana, 10:00')).toBeInTheDocument();
    expect(api.reminders).toMatchObject([{ title: 'Panadería', noteId: 'x' }]);
    expect(cards()).toEqual(['x']);
    await press('Deshacer');
    await waitFor(() => expect(api.reminders).toEqual([]));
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
    await waitFor(() => expect(api.server.rows.get('x')!.is_deleted).toBe(true));
    expect(api.server.text('a')).toMatch(/^Compra\|pan de centeno\n[^]*Panadería[^]*temprano/);
    await press('Deshacer');
    await waitFor(() => expect(api.server.rows.get('x')!.is_deleted).toBe(false));
    await waitFor(() => expect(api.server.text('a')).toBe('Compra|pan de centeno'));
    await waitFor(() => expect(cards()).toEqual(['x']));
  });

  it('tirar la manda a la papelera', async () => {
    await show();
    await press('Tirar: Panadería');
    await waitFor(() => expect(api.server.rows.get('x')!.is_deleted).toBe(true));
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
    await waitFor(() => expect(api.server.rows.size).toBe(4));
    expect(Array.from(api.server.rows.values()).filter(row => row.inbox)).toHaveLength(2);
  });
});

it('si la papelera falla al juntar, la captura no se pierde y lo dice', async () => {
  await start('off');
  await show();
  api.broken = 'post notes/trash';
  await press('Juntar: Panadería');
  await pick(/Compra/);
  expect(
    await screen.findByText('La nota se ha juntado, pero la captura sigue en la bandeja')
  ).toBeInTheDocument();
  expect(api.server.rows.get('x')!.is_deleted).toBe(false);
});

/** Una captura con foto. Con otro id, la app no se fiaría de la dirección de la foto. */
const PHOTO = '0b7e1c52-6f0a-4c1e-9a55-3d2f8b1c7e10';
const capturePhoto = async () => {
  capture(PHOTO, 'Cartel');
  await api.server.attachPhoto(PHOTO, await api.server.uploadPhoto(PHOTO, new Blob(['foto'])));
  api.server.calls = [];
};

it('si el texto no se guarda, la foto ya añadida se quita y la captura sigue ahí', async () => {
  await start('off');
  await capturePhoto();
  vi.spyOn(phone, 'image').mockResolvedValue(new Blob(['foto'], { type: 'image/png' }));
  await show();
  api.broken = 'put notes/a';
  await press('Juntar: Cartel');
  await pick(/Compra/);
  await waitFor(() => expect(api.server.calls).toContain('attach'));
  await waitFor(() => expect(api.server.rows.get('a')!.images).toEqual([]));
  expect(api.server.text('a')).toBe('Compra|pan de centeno');
  expect(api.server.rows.get(PHOTO)!.is_deleted).toBe(false);
  expect(screen.queryByText('Añadido a Compra')).not.toBeInTheDocument();
});

it('si al traer la foto ya ha entrado otra cuenta, no se sube en ella', async () => {
  await start('off');
  await capturePhoto();
  let arrive!: (photo: Blob) => void;
  const image = vi
    .spyOn(phone, 'image')
    .mockReturnValue(new Promise(resolve => (arrive = resolve)));
  await show();
  await press('Juntar: Cartel');
  image.mockClear();
  await pick(/Compra/);
  await waitFor(() => expect(image).toHaveBeenCalled());
  const before = api.server.calls.length;
  await act(async () => {
    closeSession();
    tokenStore.set('de otra cuenta');
    arrive(new Blob(['foto'], { type: 'image/png' }));
    await new Promise(resolve => setTimeout(resolve, 20));
  });
  expect(api.server.calls.slice(before)).not.toContain('upload');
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
  expect([isIn('x'), api.casa]).toEqual([false, ['x']]);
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
  await waitFor(() => expect(api.server.rows.get('a')!.images).toHaveLength(1));
  expect(api.server.rows.get('f')?.is_deleted ?? true).toBe(true);
});

it('juntada sin conexión, la captura no se tira hasta que la otra nota ha subido', async () => {
  await start('on');
  await show();
  await screen.findByRole('button', { name: 'Panadería' });
  await cut();
  await press('Juntar: Panadería');
  await pick(/Compra/);
  await screen.findByText('Añadido a Compra');
  api.broken = 'put notes/a';
  await back();
  expect(api.server.text('a')).toBe('Compra|pan de centeno');
  expect(api.server.rows.get('x')!.is_deleted).toBe(false);
  api.broken = '';
  await back();
  await waitFor(() => expect(api.server.rows.get('x')!.is_deleted).toBe(true));
  expect(api.server.text('a')).toContain('temprano');
});

it('si la app se cierra al juntar, no quedan el texto juntado y la captura a la vez', async () => {
  await start('on');
  await show();
  await screen.findByRole('button', { name: 'Panadería' });
  await cut();
  const store = phone.state().store!;
  vi.spyOn(store, 'trash').mockRejectedValue(new Error('cerrada'));
  await press('Juntar: Panadería');
  await pick(/Compra/);
  await waitFor(() => expect(store.note('a')!.content).toContain('temprano'));
  await act(async () => new Promise(resolve => setTimeout(resolve, 20)));
  expect(store.note('x')).toBeUndefined();
});

it('pegar otra vez lo que no se supo si llegó no lo duplica', async () => {
  await start('off');
  const readText = vi.fn().mockResolvedValue('Llamar al taller');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText } });
  await show();
  await screen.findByRole('button', { name: 'Panadería' });
  api.server.faults = ['after'];
  await press('Pegar');
  await waitFor(() => expect(api.server.rows.size).toBe(4));
  expect(screen.queryByText('Pegado en la bandeja')).toBeNull();
  await press('Pegar');
  expect(await screen.findByText('Pegado en la bandeja')).toBeInTheDocument();
  expect(api.server.rows.size).toBe(4);
  // Ya se sabe que llegó: pegar lo mismo a propósito sí lo repite.
  await press('Pegar');
  await waitFor(() => expect(api.server.rows.size).toBe(5));
});

it('si lo que se pega de nuevo tampoco se supo si llegó, no sale otra vez', async () => {
  await start('off');
  const readText = vi.fn().mockResolvedValue('Llamar al taller');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText } });
  await show();
  await screen.findByRole('button', { name: 'Panadería' });
  const known = [...api.server.rows.keys()];
  api.server.faults = ['after'];
  await press('Pegar');
  await waitFor(() => expect(api.server.rows.size).toBe(4));
  const first = [...api.server.rows.keys()].find(id => !known.includes(id))!;
  api.server.rows.get(first)!.is_deleted = true;
  api.server.faults = [undefined, 'after'];
  await press('Pegar');
  await waitFor(() => expect(api.server.rows.size).toBe(5));
  await press('Pegar');
  expect(await screen.findByText('Pegado en la bandeja')).toBeInTheDocument();
  expect(api.server.rows.size).toBe(5);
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
