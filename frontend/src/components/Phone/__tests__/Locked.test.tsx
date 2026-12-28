import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../../contexts/AuthContext';
import { FoldersProvider } from '../../../contexts/FoldersContext';
import { TemplatesProvider } from '../../../contexts/TemplatesContext';
import Templates from '../../../pages/Templates';
import api from '../../../services/api';
import { destroyDb } from '../../../services/offline/db';
import { cached, onServer, phone } from '../../../services/offline/phone';
import { PhoneStore } from '../../../services/offline/store';
import { closeSession } from '../../../services/sessionLifecycle';
import { NoteReminders } from '../../Notes/NoteReminders';
import { ProposeChange } from '../../Proposals/ProposeChange';
import { SaveAsTemplate } from '../../Templates/SaveAsTemplate';
import { OfflineStrip } from '../OfflineStrip';
import { PhoneStrip } from '../PhoneStrip';

// El servidor contesta, pero pide la sesión: quien no puede darla es el llavero del iPhone.
vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  actual.default.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const response = { config, statusText: '', headers: {}, data: {}, status: 401 };
    throw new AxiosError('No', 'ERR_BAD_REQUEST', config, null, response as AxiosResponse);
  };
  return actual;
});

const TITLE = 'El iPhone no deja usar tu sesión';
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
let code: string;

beforeEach(async () => {
  localStorage.clear();
  closeSession();
  code = 'KEYCHAIN';
  vi.stubGlobal('Capacitor', {
    isNativePlatform: () => true,
    nativePromise: () => Promise.reject(Object.assign(new Error('No'), { code })),
  });
  const store = await PhoneStore.open('u1');
  await store.pull(async () => [note as never]);
  await store.save('n1', { title: 'Compra de hoy' }, note);
  await store.set('templates', { templates: [] });
  store.close();
  localStorage.setItem('olympus.phone.u1', 'on');
  localStorage.setItem('user', JSON.stringify({ id: 'u1', username: 'uno' }));
});
afterEach(async () => {
  await act(async () => {
    closeSession();
    await phone.ready();
  });
  await new Promise(resolve => setTimeout(resolve, 20));
  await destroyDb('u1');
  vi.unstubAllGlobals();
});

const open = async (screens?: ReactNode) => {
  render(
    <MemoryRouter>
      <AuthProvider>
        <PhoneStrip />
        <OfflineStrip title="Compartido necesita conexión" detail="Ahí escriben más personas." />
        <TemplatesProvider account="u1">
          <FoldersProvider account="u1">{screens}</FoldersProvider>
        </TemplatesProvider>
      </AuthProvider>
    </MemoryRouter>
  );
  await act(async () => void (await phone.ready()));
  await waitFor(() => expect(phone.state().sync?.state.reachable).toBe(false));
};

it('con el llavero cerrado los avisos hablan de la sesión, no de la conexión', async () => {
  await open();
  const strip = await screen.findByRole('button', { name: new RegExp(TITLE) });
  expect(strip).toHaveTextContent('1 cambio por subir');
  expect(screen.getAllByText(TITLE)).toHaveLength(2);
  fireEvent.click(strip);
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'Está guardado en este dispositivo. Subirá cuando el iPhone deje usar tu sesión. Si sigue así, copia lo que tengas sin guardar, cierra la app y vuelve a abrirla.'
  );
  // Quien lo lee ya lo ha desbloqueado: pedírselo no le sirve.
  expect(document.body).not.toHaveTextContent(/conexión|desbloqu/i);
});

const reminders = { reminders: [], loading: false, failed: false, reload: () => undefined };
it.each([
  ['las plantillas', <Templates />],
  ['guardar como plantilla', <SaveAsTemplate note={note} onClose={() => undefined} />],
  [
    'los recordatorios de una nota',
    <NoteReminders
      noteId="n1"
      data={reminders as never}
      onOpen={() => undefined}
      onNew={() => undefined}
    />,
  ],
])('en %s tampoco se le echa la culpa a la conexión', async (_, screens) => {
  await open(screens);
  expect(await screen.findByText(/no deja usar ahora tu sesión guardada/)).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(/conexión/i);
});

it('una propuesta a medias solo está en memoria: antes de cerrar la app manda copiarla', async () => {
  const from = { title: 'Compra', content: 'pan', reason: '' };
  const draft = { ...from, content: 'pan y leche', version: 1, from };
  const nothing = () => undefined;
  await open(
    <ProposeChange
      place="shared"
      noteId="n1"
      owner="Ana"
      draft={draft}
      proposing={{ change: nothing, close: nothing, leave: nothing } as never}
    />
  );
  expect(await screen.findByText(/Lo escrito sigue aquí/)).toHaveTextContent(
    'Lo escrito sigue aquí. Este iPhone no deja usar ahora tu sesión guardada. Si sigue así, copia lo que tengas sin guardar, cierra la app y vuelve a abrirla.'
  );
  // Tampoco la franja de arriba, que se ve en todas las pantallas.
  for (const advice of screen.getAllByText(/cierra la app/i))
    expect(advice).toHaveTextContent(/copia lo que tengas sin guardar, cierra la app/);
});

it('lo que solo se puede hacer en el servidor falla con esa causa', async () => {
  await open();
  await expect(onServer('n1')).resolves.toBeUndefined();
  const store = phone.state().store!;
  await store.save('n2', { title: 'Nueva' }, { title: '', content: '', version: 0 });
  await expect(onServer('n2')).rejects.toMatchObject({ code: 'KEYCHAIN' });
});

it('una lectura lenta no borra la causa; una sin red, sí', async () => {
  await open();
  const { store, sync } = phone.state();
  await store!.set('cosa', 'guardada');
  await act(async () => void (await sync!.request()));
  expect(sync!.state.locked).toBe(true);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const slow = cached('cosa', () => new Promise<string>(() => undefined));
    await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0));
    await act(async () => void (await vi.advanceTimersByTimeAsync(6000)));
    await expect(slow).resolves.toBe('guardada');
  } finally {
    vi.useRealTimers();
  }
  expect(sync!.state).toMatchObject({ reachable: false, locked: true });
  await act(
    async () => void (await cached('cosa', () => Promise.reject(new Error('Network Error'))))
  );
  expect(sync!.state).toMatchObject({ reachable: false, locked: false });
});

it('la petición sale con esa causa, y la sesión sigue abierta', async () => {
  await open();
  const error = await api.get('user').catch((failure: unknown) => failure);
  expect(error).toMatchObject({ code: 'KEYCHAIN', config: { url: 'user' } });
  expect((error as AxiosError).response).toBeUndefined();
  expect(localStorage.getItem('user')).not.toBeNull();
});

it('si lo que falta es la red, lo sigue diciendo', async () => {
  code = 'OFFLINE';
  await open();
  expect(await screen.findByRole('button', { name: /Sin conexión/ })).toBeInTheDocument();
  expect(screen.queryByText(TITLE)).toBeNull();
});
