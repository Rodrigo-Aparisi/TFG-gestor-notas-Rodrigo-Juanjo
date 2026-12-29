import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { Toaster, toast } from 'react-hot-toast';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { noteText, noteValue, writeNote } from '../../__tests__/noteText';
import { ConfirmHost } from '../../components/ConfirmHost';
import Navigation from '../../components/Layout/Navigation';
import { PhoneNotices } from '../../components/Phone/PhoneNotices';
import { FoldersProvider } from '../../contexts/FoldersContext';
import { TemplatesProvider } from '../../contexts/TemplatesContext';
import { draftStore } from '../../services/draftStore';
import '../../services/offline/events';
import { FakeServer } from '../../services/offline/__tests__/fakeServer';
import { destroyDb } from '../../services/offline/db';
import { phone } from '../../services/offline/phone';
import { closeSession } from '../../services/sessionLifecycle';
import { tokenStore } from '../../services/tokenStore';
import Notes from '../Notes';
import Phone from '../Phone';
import Groups from '../Groups';
import Reminders from '../Reminders';
import Trash from '../Trash';

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'ana' }, logout: vi.fn() }),
}));

let server: FakeServer;
const casa: string[] = [];

/** Las rutas de la API, sobre el servidor de mentira. */
async function route(config: InternalAxiosRequestConfig): Promise<unknown> {
  const url = config.url!.replace(/^\//, '');
  const body = config.data ? JSON.parse(String(config.data)) : {};
  const id = url.split('/')[1];
  switch (
    `${config.method} ${url.replace(/[0-9a-f-]{36}|\/[ab]\b/, match => (match[0] === '/' ? '/ID' : 'ID'))}`
  ) {
    case 'get notes':
      return { notes: await server.list() };
    case 'post notes':
      return server.create(body);
    case 'put notes/ID':
      return { note: await server.update(id, body) };
    case 'post notes/trash':
      return server.trash(body.noteIds[0], body.confirmShared);
    case 'post notes/trash/ID/restore':
      return { note: await server.restore(url.split('/')[2]) };
    case 'patch notes/ID/pin': {
      if (!server.online) throw new Error('Network Error');
      const row = server.rows.get(id)!;
      row.is_pinned = !row.is_pinned;
      return { note: { ...row, attachments: undefined } };
    }
    case 'post groups/add-note':
      await server.addToFolder(body.groupId, body.noteId);
      casa.push(body.noteId);
      return {};
  }
  if (!server.online) throw new Error('Network Error');
  if (url === 'groups')
    return { groups: [{ id: '1', name: 'Casa', color: '#336699', note_ids: [...casa] }] };
  if (url === 'user-groups')
    return { groups: [{ id: 'g', name: 'Familia', is_owner: true, members: [] }] };
  if (url === 'notes/shared-notes')
    return {
      sharedNotes: [{ id: 's', title: 'Receta', content: 'Harina', version: 1, images: [] }],
    };
  if (url === 'user-groups/invitations') return { invitations: [] };
  if (url.startsWith('reminders')) return { reminders: [] };
  if (url === 'push') return { publicKey: null, settings: null, devices: [] };
  if (url === 'notes/trash')
    return { notes: Array.from(server.rows.values()).filter(row => row.is_deleted) };
  return {};
}
let handle = route;
vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  actual.default.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const base = { config, statusText: '', headers: {} };
    try {
      return { ...base, status: 200, data: (await handle(config)) ?? {} } as AxiosResponse;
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
const show = async (at = '/notes') => {
  const view = render(
    <MemoryRouter initialEntries={[at]}>
      <TemplatesProvider account="ana">
        <FoldersProvider account="ana">
          <Navigation />
          <Routes>
            <Route path="/notes" element={<Notes />} />
            <Route path="/trash" element={<Trash />} />
            <Route path="/phone" element={<Phone />} />
            <Route path="/groups" element={<Groups />} />
            <Route path="/reminders" element={<Reminders />} />
          </Routes>
          <Where />
          <PhoneNotices />
          <ConfirmHost />
          <Toaster />
        </FoldersProvider>
      </TemplatesProvider>
    </MemoryRouter>
  );
  await act(async () => void (await phone.ready()));
  return view;
};
const card = (title: string) => screen.findByRole('button', { name: title });
const write = async (text: string) => {
  writeNote(text);
  await act(async () => void fireEvent.blur(noteText()));
};
const settled = () => waitFor(() => expect(phone.state().sync!.state.running).toBe(false));
/** La red se corta, y la app ya se ha dado cuenta. */
const cut = async () => {
  server.online = false;
  await act(async () => void (await phone.state().sync!.request({ pull: true })));
  expect(phone.state().sync!.state.reachable).toBe(false);
};
const back = async () => {
  server.online = true;
  await act(async () => void (await phone.state().sync!.request()));
  expect(phone.state().store!.pending()).toHaveLength(0);
};
const newNote = () =>
  fireEvent.click(
    within(screen.getByRole('navigation', { name: 'Principal' })).getByRole('button', {
      name: 'Nueva nota',
    })
  );
const trashFromCard = async (container: HTMLElement, id: string) => {
  const tile = within(container.querySelector<HTMLElement>(`.note-card[data-note-id="${id}"]`)!);
  fireEvent.click(tile.getByRole('button', { name: 'Más acciones' }));
  await act(
    async () => void fireEvent.click(screen.getByRole('menuitem', { name: 'Mover a la papelera' }))
  );
};

beforeEach(async () => {
  toast.remove();
  localStorage.clear();
  closeSession();
  draftStore.clear();
  draftStore.activate('ana');
  tokenStore.set('token');
  casa.length = 0;
  handle = route;
  server = new FakeServer();
  server.put('a', 'Compra', 'pan');
  server.put('b', 'Viaje', 'maleta');
  localStorage.setItem('olympus.phone.ana', 'on');
  phone.activate('ana');
  await phone.ready();
  await settled();
});
afterEach(async () => {
  await act(async () => {
    closeSession();
    await phone.logout();
  });
  await new Promise(resolve => setTimeout(resolve, 20));
  await destroyDb('ana');
});

it('sin conexión se abre, se lee y se edita, y al volver sube', async () => {
  await cut();
  const { unmount } = await show();
  fireEvent.click(await card('Compra'));
  expect(noteValue()).toBe('pan');
  await write('pan y leche');
  await waitFor(() => expect(phone.state().store!.note('a')!.content).toBe('pan y leche'));
  expect(server.text('a')).toBe('Compra|pan');
  // Salir y volver a entrar sin conexión enseña lo escrito.
  unmount();
  await show();
  fireEvent.click(await card('Compra'));
  expect(noteValue()).toBe('pan y leche');
  await back();
  expect(server.text('a')).toBe('Compra|pan y leche');
});

it('una nota nueva sin conexión se queda abierta con su id, y sube una sola vez a su carpeta', async () => {
  await show('/notes?group=1');
  await cut();
  newNote();
  await write('Llamar al fontanero');
  await waitFor(() => expect(phone.state().store!.pending()).toHaveLength(1));
  const [{ id }] = phone.state().store!.pending();
  await waitFor(() => expect(screen.getByTestId('where').textContent).toContain(`note=${id}`));
  expect(noteValue()).toBe('Llamar al fontanero');
  await write('Llamar al fontanero hoy');
  await back();
  expect(server.text(id)).toBe('|Llamar al fontanero hoy');
  expect(server.rows.size).toBe(3);
  expect(casa).toEqual([id]);
  // Sigue en la vista de la carpeta aunque ya no esté en la cola.
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar nota' }));
  await waitFor(() => expect(document.querySelector(`[data-note-id="${id}"]`)).not.toBeNull());
});

it('tirar y deshacer sin conexión no deja nada por hacer en el servidor', async () => {
  await cut();
  const { container } = await show();
  await card('Compra');
  await trashFromCard(container, 'a');
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Compra' })).toBeNull());
  await act(async () => void fireEvent.click(await screen.findByText('Deshacer')));
  await card('Compra');
  await back();
  expect(server.titles()).toEqual(['Compra', 'Viaje']);
});

it('lo tirado sin conexión se ve en la papelera y se puede restaurar desde allí', async () => {
  await cut();
  await phone.state().store!.trash(['a']);
  await show('/trash');
  await screen.findByRole('heading', { name: 'Compra' });
  await act(async () => void fireEvent.click(screen.getByText('Restaurar')));
  await screen.findByText('Nota recuperada');
  expect(
    phone
      .state()
      .store!.notes()
      .map(note => note.id)
  ).toContain('a');
});

it('si al subir resulta que estaba compartida, vuelve y se pregunta antes de tirarla', async () => {
  server.shared.add('a');
  const { container } = await show();
  await card('Compra');
  await trashFromCard(container, 'a');
  await screen.findByText(/Esta nota está compartida/);
  await card('Compra');
  expect(server.titles()).toContain('Compra');
  await act(
    async () => void fireEvent.click(screen.getByRole('button', { name: 'Mover a la papelera' }))
  );
  await waitFor(() => expect(server.titles()).toEqual(['Viaje']));
});

it('fijar una nota que se está editando no pierde el texto que falta por subir', async () => {
  await show();
  await card('Compra');
  await cut();
  await act(
    async () =>
      void (await phone.state().store!.save(
        'a',
        { content: 'pan y leche' },
        {
          title: 'Compra',
          content: 'pan',
          version: 1,
        }
      ))
  );
  const pin = () => screen.getAllByRole('button', { name: /^Fijar/ })[0];
  await act(async () => void fireEvent.click(pin()));
  expect(phone.state().store!.note('a')!.is_pinned).toBe(false);
  await back();
  expect(server.text('a')).toBe('Compra|pan y leche');
});

/** La nota `a` cambia aquí sin conexión y, a la vez, en otro sitio. */
const clash = async () => {
  await cut();
  await act(
    async () =>
      void (await phone
        .state()
        .store!.save(
          'a',
          { content: 'pan\nleche' },
          { title: 'Compra', content: 'pan', version: 1 }
        ))
  );
  server.online = true;
  server.put('a', 'Compra', 'pan\nhuevos');
  await act(async () => void (await phone.state().sync!.request()));
};

it('la franja y la cola dicen lo que falta por subir, y al volver avisa una vez', async () => {
  await show();
  await card('Compra');
  await cut();
  expect(await screen.findByText(/Tus notas, como estaban/)).toBeInTheDocument();
  fireEvent.click(await card('Compra'));
  await write('pan y leche');
  await screen.findByText('en este dispositivo');
  expect(screen.getByText(/Para añadir recordatorios hace falta conexión/)).toBeInTheDocument();
  expect(screen.queryByText(/No se pudieron cargar los recordatorios/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Cerrar nota' }));
  await screen.findByText('Por subir');
  fireEvent.click(screen.getByRole('button', { name: /Sin conexión.*1 cambio por subir/ }));
  const queue = within(screen.getByRole('dialog', { name: 'Por subir' }));
  expect(queue.getByText('Compra')).toBeInTheDocument();
  await back();
  await screen.findByText('1 cambio subido. Todo al día');
  expect(screen.queryByText('Sin conexión')).toBeNull();
});

it('al cerrarse la app se apunta lo escrito aunque no dé tiempo a guardarlo', async () => {
  await show();
  await cut();
  newNote();
  writeNote('a medias');
  window.dispatchEvent(new Event('pagehide'));
  // Aún no ha corrido nada más: es lo que queda si la app muere aquí.
  const kept = Object.keys(localStorage).filter(key => key.startsWith('olympus.phone-last.ana.'));
  expect(kept).toHaveLength(1);
  expect(JSON.parse(localStorage.getItem(kept[0])!).fields.content).toBe('a medias');
  await waitFor(() => expect(localStorage.getItem(kept[0])).toBeNull());
  expect(phone.state().store!.pending()).toMatchObject([{ content: 'a medias', create: true }]);
});

it('si la sesión se cierra sola a media frase, lo escrito espera a que la cuenta vuelva a entrar', async () => {
  const { unmount } = await show();
  await cut();
  newNote();
  writeNote('a medias');
  // Otra petición descubre que la sesión ha caducado antes de que dé tiempo a guardar.
  act(() => closeSession());
  const kept = Object.keys(localStorage).filter(key => key.startsWith('olympus.phone-last.ana.'));
  expect(kept).toHaveLength(1);
  expect(JSON.parse(localStorage.getItem(kept[0])!).fields.content).toBe('a medias');
  // La app muere en la página de entrada: de lo escrito solo queda lo apuntado.
  unmount();
  draftStore.clear();
  await new Promise(resolve => setTimeout(resolve, 20));
  draftStore.activate('ana');
  tokenStore.set('token');
  phone.activate('ana');
  await phone.ready();
  expect(phone.state().store!.pending()).toMatchObject([{ content: 'a medias', create: true }]);
  expect(localStorage.getItem(kept[0])).toBeNull();
});

it('si la sesión se cierra sola con una nota recién subida y más texto a medias, ese texto también sube', async () => {
  const { unmount } = await show();
  await cut();
  newNote();
  await write('primera');
  const made = () => Array.from(server.rows.values()).find(row => row.content?.startsWith('prim'));
  // Sigue escribiendo mientras la nota sube, y la sesión caduca antes de que dé tiempo a guardarlo.
  writeNote('primera y más');
  await back();
  expect(made()?.content).toBe('primera');
  act(() => closeSession());
  // La app muere en la página de entrada y la cuenta vuelve a entrar.
  unmount();
  draftStore.clear();
  await new Promise(resolve => setTimeout(resolve, 20));
  draftStore.activate('ana');
  tokenStore.set('token');
  phone.activate('ana');
  await phone.ready();
  await act(async () => void (await phone.state().sync!.request()));
  await settled();
  expect(phone.state().store!.pending()).toHaveLength(0);
  expect(made()?.content).toBe('primera y más');
});

it('al volver a entrar sin cerrar la app, lo que ya se guardó no sigue diciendo que no se ha guardado', async () => {
  const { unmount } = await show('/notes?note=a');
  await waitFor(() => expect(noteValue()).toBe('pan'));
  writeNote('pan y vino');
  // La sesión caduca antes de que dé tiempo a guardar: sale la página de entrada.
  act(() => {
    closeSession();
    draftStore.suspend();
  });
  unmount();
  await new Promise(resolve => setTimeout(resolve, 20));
  draftStore.activate('ana');
  tokenStore.set('token');
  phone.activate('ana');
  await show('/notes?note=a');
  await waitFor(() => expect(noteValue()).toBe('pan y vino'));
  await waitFor(() => expect(server.text('a')).toBe('Compra|pan y vino'));
  expect(screen.queryByText(/No se ha guardado/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
});

it('lo apuntado al ocultarse la app no reaparece si después se descarta', async () => {
  const kept = () => Object.keys(localStorage).filter(key => key.startsWith('olympus.phone-last.'));
  await show();
  await cut();
  newNote();
  writeNote('mejor no');
  window.dispatchEvent(new Event('pagehide'));
  expect(kept()).toHaveLength(1);
  act(() => draftStore.discard(`notes:${draftStore.unsaved('notes')[0].base.id}`));
  window.dispatchEvent(new Event('pagehide'));
  expect(kept()).toEqual([]);
});

it('una nota cambiada en dos sitios enseña las dos y guarda las dos en su carpeta', async () => {
  casa.push('a');
  await show();
  await card('Compra');
  await clash();
  fireEvent.click(
    await screen.findByRole('button', { name: /^Una nota cambió en dos sitios.*Elige/ })
  );
  const mine = await screen.findByText('leche');
  expect(within(mine).getByText('Solo aquí')).toBeInTheDocument();
  expect(within(screen.getByText('pan')).queryByText('Solo aquí')).toBeNull();
  expect(screen.queryByText('huevos')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /^Otro dispositivo/ }));
  expect(within(screen.getByText('huevos')).getByText('Solo aquí')).toBeInTheDocument();
  await act(
    async () => void fireEvent.click(screen.getByRole('button', { name: 'Guardar las dos' }))
  );
  await screen.findByText('Guardadas las dos, una al lado de la otra');
  await waitFor(() => expect(phone.state().store!.pending()).toHaveLength(0));
  await settled();
  expect(server.text('a')).toBe('Compra|pan\nhuevos');
  const copy = Array.from(server.rows.values()).find(row => row.content === 'pan\nleche')!;
  expect(copy.title).toBe('Compra');
  expect(casa).toEqual(['a', copy.id]);
});

it('quedarse con la de este teléfono la sube y vuelve al editor', async () => {
  await show('/notes?note=a');
  await waitFor(() => expect(noteValue()).toBe('pan'));
  await clash();
  await act(
    async () =>
      void fireEvent.click(
        await screen.findByRole('button', { name: 'Usar la de este dispositivo' })
      )
  );
  await waitFor(() => expect(noteValue()).toBe('pan\nleche'));
  await waitFor(() => expect(server.text('a')).toBe('Compra|pan\nleche'));
});

it('con algo por subir no se deja borrar la copia, y sin nada se borra al confirmarlo', async () => {
  await show('/phone');
  await cut();
  await act(async () => void (await phone.state().store!.trash(['b'])));
  const copy = () => screen.getByRole('switch', { name: /Guardar mis notas aquí/ });
  fireEvent.click(copy());
  fireEvent.click(
    within(await screen.findByRole('dialog', { name: 'Por subir' })).getAllByRole('button', {
      name: 'Cerrar',
    })[0]
  );
  expect(phone.state().mode).toBe('on');
  await back();
  fireEvent.click(copy());
  fireEvent.click(await screen.findByRole('button', { name: 'Seguir guardándolas' }));
  expect(copy()).toHaveAttribute('aria-checked', 'true');
  fireEvent.click(copy());
  await act(
    async () => void fireEvent.click(await screen.findByRole('button', { name: 'Borrar la copia' }))
  );
  await waitFor(() => expect(copy()).toHaveAttribute('aria-checked', 'false'));
  expect(phone.state().mode).toBe('off');
});

it('sin conexión, Compartido solo lo dice, y al volver se carga solo', async () => {
  await show();
  await card('Compra');
  await cut();
  cleanup();
  await show('/groups');
  expect(await screen.findByText('Compartido necesita conexión')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Crear grupo' })).toBeNull();
  await back();
  expect(await screen.findByRole('link', { name: /Familia/ })).toBeVisible();
  expect(await screen.findByRole('button', { name: /Receta/ })).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('sin conexión, Recordatorios no deja añadir, y al volver sí', async () => {
  await show('/reminders');
  const add = () => screen.queryByRole('textbox', { name: 'Nuevo recordatorio' });
  await waitFor(() => expect(add()).toBeVisible());
  await cut();
  expect(add()).toBeNull();
  await back();
  expect(add()).toBeVisible();
});
