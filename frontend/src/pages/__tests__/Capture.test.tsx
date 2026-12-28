import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Toaster, toast } from 'react-hot-toast';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ConfirmHost } from '../../components/ConfirmHost';
import { SharedNotices } from '../../components/Inbox/SharedNotices';
import { FoldersProvider } from '../../contexts/FoldersContext';
import { fakeCaches, share } from '../../services/__tests__/fakeCaches';
import { PhotoError } from '../../services/capture';
import { draftStore } from '../../services/draftStore';
import '../../services/offline/events';
import { destroyDb } from '../../services/offline/db';
import { phone } from '../../services/offline/phone';
import { closeSession } from '../../services/sessionLifecycle';
import { shared } from '../../services/shared';
import { tokenStore } from '../../services/tokenStore';
import Capture from '../Capture';
import Notes from '../Notes';
import Quick from '../Quick';
import { api } from './fakeApi';

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'ana' }, logout: vi.fn() }),
}));
vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  actual.default.defaults.adapter = async config => (await import('./fakeApi')).adapter(config);
  return actual;
});

const ID = '0b0f3c86-6d0c-4a53-9f3e-6a1b5a1f0c11';
const show = async (at: string) => {
  const view = render(
    <MemoryRouter initialEntries={[at]}>
      <FoldersProvider account="ana">
        <SharedNotices />
        <Routes>
          <Route path="/notes" element={<Notes />} />
          <Route path="/capture" element={<Capture />} />
          <Route path="/quick" element={<Quick />} />
        </Routes>
        <ConfirmHost />
        <Toaster toastOptions={{ removeDelay: 0 }} />
      </FoldersProvider>
    </MemoryRouter>
  );
  await act(async () => void (await phone.ready()));
  return view;
};
const press = async (name: string | RegExp) => {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  await act(async () => void fireEvent.click(button));
};
const row = (id = ID) => api.server.rows.get(id);
const inboxShown = () => screen.findByRole('heading', { name: 'Bandeja' });
const only = () => {
  const made = [...api.server.rows.values()].filter(item => !['a', 'b'].includes(item.id));
  expect(made).toHaveLength(1);
  return made[0];
};

beforeEach(() => {
  vi.stubGlobal('caches', fakeCaches());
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
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => {
    closeSession();
    await phone.logout();
  });
  vi.unstubAllGlobals();
  await new Promise(resolve => setTimeout(resolve, 20));
  await destroyDb('ana');
});

describe.each(['on', 'off'] as const)('capturar, con la copia del teléfono en %s', mode => {
  beforeEach(async () => {
    localStorage.setItem('olympus.phone.ana', mode);
    phone.activate('ana');
    await phone.ready();
    await waitFor(() => expect(phone.state().sync?.state.running ?? false).toBe(false));
  });
  const arrive = async () => {
    await share(ID, { title: 'Panadería', text: 'Abren temprano', accepted: true });
    await show(`/capture?id=${ID}`);
    await screen.findByRole('heading', { name: 'Guardado en la bandeja' });
  };

  it('lo compartido está en la bandeja sin tocar nada', async () => {
    await arrive();
    await waitFor(() => expect(row()).toMatchObject({ title: 'Panadería', inbox: true }));
    expect(await shared.list()).toEqual([]);
    await press('Ver la bandeja');
    await inboxShown();
    expect(await screen.findByText('Panadería')).toBeInTheDocument();
  });

  it('guarda la línea antes de llevarlo a su carpeta, y se puede deshacer', async () => {
    await arrive();
    fireEvent.change(screen.getByLabelText('Añade una línea'), {
      target: { value: 'ir el lunes' },
    });
    await press('Casa');
    expect(await screen.findByText('En Casa')).toBeInTheDocument();
    await inboxShown();
    await waitFor(() => expect([row()!.inbox, api.casa]).toEqual([false, [ID]]));
    await waitFor(() => expect(row()!.content).toBe('Abren temprano\nir el lunes'));
    await press('Deshacer');
    await waitFor(() => expect([row()!.inbox, api.casa]).toEqual([true, []]));
  });

  it('se junta con otra nota, con la línea dentro', async () => {
    await arrive();
    fireEvent.change(screen.getByLabelText('Añade una línea'), {
      target: { value: 'ir el lunes' },
    });
    await press('Juntar');
    const dialog = await screen.findByRole('dialog');
    const target = await within(dialog).findByRole('button', { name: /Compra/ });
    await act(async () => void fireEvent.click(target));
    expect(await screen.findByText(/Añadido a/)).toBeInTheDocument();
    await waitFor(() => expect(row('a')!.content).toMatch(/pan de centeno[^]*ir el lunes/));
  });

  it('se tira a la papelera y se va a la bandeja', async () => {
    await arrive();
    await press('Tirar');
    expect(await screen.findByText(/papelera/i)).toBeInTheDocument();
    await inboxShown();
    await waitFor(() => expect(row()!.is_deleted).toBeTruthy());
  });

  it('en una pestaña normal pregunta antes, y tirarlo no guarda nada', async () => {
    await share(ID, { text: 'de otra web' });
    await show(`/capture?id=${ID}`);
    await screen.findByRole('heading', { name: '¿Guardar esto en la bandeja?' });
    expect(screen.getByText('de otra web')).toBeInTheDocument();
    await press('Tirar');
    await inboxShown();
    expect(row()).toBeUndefined();
    expect(await shared.list()).toEqual([]);
  });

  it('dice que no ha llegado cuando el teléfono no pudo recibirlo', async () => {
    await show('/capture?lost=1');
    expect(screen.getByRole('heading', { name: 'No ha llegado' })).toBeInTheDocument();
  });

  it('lo que quedó esperando entra solo al abrir la app', async () => {
    await share(ID, { text: 'pan', accepted: true });
    await show('/notes');
    expect(await screen.findByText('1 captura guardada en la bandeja')).toBeInTheDocument();
    await waitFor(() => expect(row()!.inbox).toBe(true));
    expect(await screen.findByRole('link', { name: /1 cosa en la bandeja/ })).toBeInTheDocument();
  });

  it('lo que se comparte con la app abierta detrás entra al volver a ella', async () => {
    await show('/notes');
    await share(ID, { text: 'pan', accepted: true });
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    expect(await screen.findByText('1 captura guardada en la bandeja')).toBeInTheDocument();
    await waitFor(() => expect(row()!.inbox).toBe(true));
  });

  it('la nota rápida se guarda al salir', async () => {
    await show('/quick');
    const field = screen.getByLabelText('Texto');
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: 'llamar a Marta' } });
    await press('Volver');
    await inboxShown();
    await waitFor(() => expect(only()).toMatchObject({ content: 'llamar a Marta', inbox: true }));
    expect(await screen.findByText('llamar a Marta')).toBeInTheDocument();
    // Nace en ella: marcarla después dejaría un rato en el que cerrarse la app la saca.
    expect(api.server.calls).not.toContain('inbox');
  });

  it('la lista rápida se vuelve casillas', async () => {
    await show('/quick?list=1');
    fireEvent.change(screen.getByLabelText('Texto'), {
      target: { value: 'leche\n\n- [ ] pan\n' },
    });
    await press('Volver');
    await waitFor(() =>
      expect(only()).toMatchObject({
        title: 'Lista rápida',
        content: '- [ ] leche\n- [ ] pan',
        inbox: true,
      })
    );
  });

  it('salir sin escribir no deja una nota vacía', async () => {
    await show('/quick');
    await press('Volver');
    await inboxShown();
    expect(await screen.findByText('Todo ordenado')).toBeInTheDocument();
    expect([...api.server.rows.keys()]).toEqual(['a', 'b']);
  });
});

it('lo que se apunta de la nota rápida al cerrarse la app dice que es de la bandeja', async () => {
  localStorage.setItem('olympus.phone.ana', 'on');
  phone.activate('ana');
  await phone.ready();
  await show('/quick');
  fireEvent.change(screen.getByLabelText('Texto'), { target: { value: 'llamar' } });
  window.dispatchEvent(new Event('pagehide'));
  const kept = Object.keys(localStorage).filter(key => key.startsWith('olympus.phone-last.ana.'));
  expect(kept).toHaveLength(1);
  expect(JSON.parse(localStorage.getItem(kept[0])!)).toMatchObject({
    fields: { content: 'llamar' },
    inbox: true,
  });
});

it('una foto que no se puede guardar dice por qué, en vez de esperar a la conexión', async () => {
  localStorage.setItem('olympus.phone.ana', 'off');
  phone.activate('ana');
  await phone.ready();
  vi.spyOn(shared, 'save').mockRejectedValue(new PhotoError('La foto pesa demasiado'));
  await share(ID, { accepted: true, photos: [new Blob(['f'])] });
  await show(`/capture?id=${ID}`);
  await screen.findByRole('heading', { name: 'No se ha guardado' });
  expect(screen.getByText('La foto pesa demasiado. Sigue en tu galería.')).toBeInTheDocument();
  await press('Tirar');
  expect(await shared.list()).toEqual([]);
});

it('sin copia y sin conexión espera en el teléfono, y entra al volver', async () => {
  localStorage.setItem('olympus.phone.ana', 'off');
  phone.activate('ana');
  await phone.ready();
  await share(ID, { text: 'pan', accepted: true });
  api.server.online = false;
  await show(`/capture?id=${ID}`);
  await screen.findByRole('heading', { name: 'Guardado en este dispositivo' });
  expect(await shared.list()).toHaveLength(1);
  api.server.online = true;
  await act(async () => void window.dispatchEvent(new Event('online')));
  await screen.findByRole('heading', { name: 'Guardado en la bandeja' });
  expect(row()!.inbox).toBe(true);
});
