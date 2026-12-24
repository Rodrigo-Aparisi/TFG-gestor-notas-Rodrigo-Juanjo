import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ConfirmHost } from '../../components/ConfirmHost';
import api from '../../services/api';
import { closeSession } from '../../services/sessionLifecycle';
import { PhoneDb, destroyDb } from '../../services/offline/db';
import { cached, phone } from '../../services/offline/phone';
import { PhoneStore } from '../../services/offline/store';
import { fakeCaches, share } from '../../services/__tests__/fakeCaches';
import { AuthProvider, useAuth } from '../AuthContext';

type Reply = { status: number; data?: unknown } | 'offline';
let reply: (config: InternalAxiosRequestConfig) => Reply;
vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  actual.default.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const answer = reply(config);
    if (answer === 'offline') throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    const response = { config, statusText: '', headers: {}, data: {}, ...answer } as AxiosResponse;
    if (answer.status < 400) return response;
    throw new AxiosError('No', 'ERR_BAD_REQUEST', config, null, response);
  };
  return actual;
});

const FLAG = 'olympus.phone.u1';
const at = '2026-12-24T10:00:00.000Z';
const note = {
  id: 'n1',
  title: 'Compra',
  content: 'pan',
  version: 1,
  user_id: 'u1',
  created_at: at,
  updated_at: at,
};
function Probe() {
  const { user, loading, logout } = useAuth();
  return (
    <>
      <output data-testid="state">{loading ? 'loading' : (user?.id ?? 'closed')}</output>
      <button onClick={() => void logout()}>Salir</button>
    </>
  );
}
const mount = () => {
  localStorage.setItem('user', JSON.stringify({ id: 'u1', username: 'uno' }));
  return render(
    <AuthProvider>
      <Probe />
      <ConfirmHost />
    </AuthProvider>
  );
};
const shows = () => screen.getByTestId('state').textContent;
const online = (config: InternalAxiosRequestConfig): Reply => {
  if (config.url?.includes('refresh')) return { status: 200, data: { token: 'nuevo' } };
  if (!config.headers.Authorization) return { status: 401 };
  if (config.method === 'get' && config.url === 'notes')
    return { status: 200, data: { notes: [note] } };
  return { status: 200 };
};
/** Lo que queda en el disco, leído como lo haría la app al volver a abrirse. */
const disk = async () => {
  const store = await PhoneStore.open('u1');
  const found = { notes: store.notes().map(n => n.title), pending: store.pending().length };
  store.close();
  return found;
};
const seed = async () => {
  const store = await PhoneStore.open('u1');
  await store.pull(async () => [note as never]);
  store.close();
};

beforeEach(() => {
  localStorage.clear();
  // Vaciarlo cambia la versión de la sesión: se cierra aquí la de la prueba anterior.
  closeSession();
  localStorage.setItem(FLAG, 'on');
  reply = online;
});
afterEach(async () => {
  await act(async () => {
    closeSession();
    await phone.ready();
  });
  await new Promise(resolve => setTimeout(resolve, 20));
  await destroyDb('u1');
});

it('arranca sin conexión con las notas guardadas y la sesión abierta', async () => {
  await seed();
  reply = () => 'offline';
  mount();
  expect(shows()).toBe('u1');
  await act(async () => void (await phone.ready()));
  await waitFor(() => expect(phone.state().sync?.state.reachable).toBe(false));
  expect(phone.state().store?.notes()).toHaveLength(1);
  // El arranque ha intentado renovar la sesión y ha fallado: sigue abierta.
  await waitFor(() => expect(phone.state().sync?.state.running).toBe(false));
  expect(shows()).toBe('u1');
});

it('sin copia en el teléfono, no poder renovar la sesión la cierra como siempre', async () => {
  localStorage.setItem(FLAG, 'off');
  reply = () => 'offline';
  mount();
  await waitFor(() => expect(shows()).toBe('closed'));
});

it('un 502 al renovar no llega a la pantalla como una sesión caducada', async () => {
  reply = config => (config.url?.includes('refresh') ? { status: 502 } : { status: 401 });
  mount();
  await act(async () => void (await phone.ready()));
  const error = await api.get('user').catch((failure: unknown) => failure);
  expect((error as AxiosError).response).toBeUndefined();
  expect(shows()).toBe('u1');
});

it('si el servidor cierra la sesión, se borra la copia y se conserva lo que falta por subir', async () => {
  await seed();
  reply = () => 'offline';
  mount();
  await act(async () => void (await phone.ready()));
  await phone.state().store!.save('n2', { title: 'Escrita sin red' }, { ...note, version: 0 });
  reply = () => ({ status: 401 });
  await act(async () => void (await api.get('user').catch(() => undefined)));
  expect(shows()).toBe('closed');
  await waitFor(async () =>
    expect(await disk()).toEqual({ notes: ['Escrita sin red'], pending: 1 })
  );
  expect(localStorage.getItem(FLAG)).toBe('on');
});

it('al cerrar sesión con cambios por subir dice cuáles, y seguir no borra nada', async () => {
  reply = () => 'offline';
  mount();
  await act(async () => void (await phone.ready()));
  await phone.state().store!.save('n2', { title: 'Escrita sin red' }, { ...note, version: 0 });
  await waitFor(() => expect(phone.state().sync?.state.reachable).toBe(false));
  fireEvent.click(screen.getByText('Salir'));
  await screen.findByText('Queda 1 cambio por subir');
  expect(screen.getByText('Escrita sin red')).toBeInTheDocument();
  await act(async () => void fireEvent.click(screen.getByText('Seguir con la sesión abierta')));
  expect(shows()).toBe('u1');
  expect(phone.state().store?.pending()).toHaveLength(1);

  fireEvent.click(screen.getByText('Salir'));
  await act(async () => void fireEvent.click(await screen.findByText('Cerrar sesión y perderlo')));
  await waitFor(() => expect(shows()).toBe('closed'));
  expect(localStorage.getItem(FLAG)).toBeNull();
  await waitFor(async () => expect(await disk()).toEqual({ notes: [], pending: 0 }));
});

/** Una nota escrita sin red en una sesión anterior. */
const leaveOne = async () => {
  const store = await PhoneStore.open('u1');
  await store.save('n2', { title: 'De ayer' }, { ...note, version: 0 });
  store.close();
};

it('al salir mientras la copia aún se abre, espera y pregunta por lo que falta por subir', async () => {
  await leaveOne();
  reply = () => 'offline';
  mount();
  expect(phone.state().mode).toBe('opening');
  fireEvent.click(screen.getByText('Salir'));
  await screen.findByText('Queda 1 cambio por subir');
  expect(screen.getByText('De ayer')).toBeInTheDocument();
  await act(async () => void fireEvent.click(screen.getByText('Seguir con la sesión abierta')));
  expect(phone.state().store?.pending()).toHaveLength(1);
});

it('si la copia no se abre, no se borra sin preguntar', async () => {
  await leaveOne();
  const broken = vi.spyOn(PhoneStore, 'open').mockRejectedValue(new Error('No abre'));
  try {
    mount();
    await act(async () => void (await phone.ready()));
    expect(phone.state().mode).toBe('failed');
    expect(await phone.disable()).toBe(false);
    fireEvent.click(screen.getByText('Salir'));
    await screen.findByText('No se sabe si queda algo por subir');
    await act(async () => void fireEvent.click(screen.getByText('Seguir con la sesión abierta')));
    expect(shows()).toBe('u1');
  } finally {
    broken.mockRestore();
  }
  expect(await disk()).toEqual({ notes: ['De ayer'], pending: 1 });
});

it('si el servidor cierra la sesión mientras se abre la copia, solo queda lo que falta por subir', async () => {
  await seed();
  await leaveOne();
  reply = () => 'offline';
  mount();
  expect(phone.state().mode).toBe('opening');
  await act(async () => {
    closeSession();
    await phone.ready();
  });
  await waitFor(async () => expect(await disk()).toEqual({ notes: ['De ayer'], pending: 1 }));
});

it('al cerrar sesión también pregunta por lo compartido que aún no se ha guardado', async () => {
  vi.stubGlobal('caches', fakeCaches());
  try {
    await share('s1', { title: 'Receta', accepted: true, account: 'u1' });
    await share('s2', { title: 'De otra persona', accepted: true, account: 'u2' });
    reply = () => 'offline';
    mount();
    await act(async () => void (await phone.ready()));
    fireEvent.click(screen.getByText('Salir'));
    await screen.findByText('Queda 1 cambio por subir');
    expect(screen.getByText('Receta')).toBeInTheDocument();
    await act(async () => void fireEvent.click(screen.getByText('Cerrar sesión y perderlo')));
    await waitFor(() => expect(shows()).toBe('closed'));
  } finally {
    vi.unstubAllGlobals();
  }
});

it('al cerrar sesión con conexión sube antes lo que falta y no pregunta', async () => {
  const sent: string[] = [];
  reply = config => {
    if (config.method === 'post' && config.url === 'notes') {
      const body = JSON.parse(String(config.data)) as { id: string; title: string };
      sent.push(body.title);
      return { status: 201, data: { note: { ...note, ...body } } };
    }
    return online(config);
  };
  mount();
  await act(async () => void (await phone.ready()));
  await phone.state().store!.save('n2', { title: 'Al final' }, { ...note, version: 0 });
  await act(async () => void fireEvent.click(screen.getByText('Salir')));
  await waitFor(() => expect(shows()).toBe('closed'));
  expect(sent).toEqual(['Al final']);
});

it('apagar la copia no borra lo que falta por subir', async () => {
  reply = () => 'offline';
  mount();
  await act(async () => void (await phone.ready()));
  await phone.state().store!.save('n2', { title: 'Escrita sin red' }, { ...note, version: 0 });
  expect(await phone.disable()).toBe(false);
  expect(phone.state().store?.pending()).toHaveLength(1);
});

it('sin conexión, una lectura sale de la última que se guardó', async () => {
  mount();
  await act(async () => void (await phone.ready()));
  expect(await cached('papelera', async () => ['una'])).toEqual(['una']);
  const failing = () => api.get<string[]>('trash').then(response => response.data);
  reply = () => 'offline';
  await waitFor(async () => expect(await cached('papelera', failing)).toEqual(['una']));
  await expect(cached('otra', failing)).rejects.toThrow('Network Error');
  // Un error de la aplicación no se tapa con una lectura vieja.
  reply = () => ({ status: 403 });
  await expect(cached('papelera', failing)).rejects.toMatchObject({ response: { status: 403 } });
});

it('las listas de otras pantallas se guardan sin haberlas abierto', async () => {
  localStorage.setItem(FLAG, 'on');
  const reminder = (id: string, noteId: string | null) => ({ id, noteId, title: id, dateTime: at });
  reply = config => {
    if (config.url?.endsWith('reminders/pending')) {
      const reminders = [reminder('r1', 'n1'), reminder('r2', null)];
      return { status: 200, data: { reminders, more: false } };
    }
    if (config.url?.endsWith('trash')) return { status: 200, data: { notes: [note] } };
    return online(config);
  };
  mount();
  await waitFor(() => expect(shows()).toBe('u1'));
  const { store } = await phone.ready();
  await waitFor(async () => {
    expect(await store!.get('trash')).toMatchObject({ notes: [{ id: 'n1' }] });
    expect(await store!.get('reminders')).toMatchObject({
      reminders: [{ id: 'r1' }, { id: 'r2' }],
    });
  });
  // Los de una nota salen de la lista de todos, que se queda como estaba.
  const failing = () => Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK'));
  const ofNote = await cached<{ id: string }[], { reminders: { id: string; noteId: string }[] }>(
    'reminders',
    failing,
    saved => saved.reminders.filter(one => one.noteId === 'n1')
  );
  expect(ofNote.map(one => one.id)).toEqual(['r1']);
  expect(await store!.get('reminders')).toMatchObject({ reminders: [{ id: 'r1' }, { id: 'r2' }] });
});

it('la cuenta que entra no ve la copia de la anterior', async () => {
  const other = new PhoneDb('u2');
  await other.run(['notes'], 'readwrite', async tx => {
    tx.notes.put({ id: 'x', note: { ...note, id: 'x', title: 'De u2' }, mine: null });
  });
  other.close();
  mount();
  await act(async () => void (await phone.ready()));
  await waitFor(() =>
    expect(
      phone
        .state()
        .store?.notes()
        .map(n => n.title)
    ).toEqual(['Compra'])
  );
  await destroyDb('u2');
});
