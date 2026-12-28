import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../../contexts/AuthContext';
import api from '../../../services/api';
import { destroyDb } from '../../../services/offline/db';
import { phone } from '../../../services/offline/phone';
import { PhoneStore } from '../../../services/offline/store';
import { closeSession } from '../../../services/sessionLifecycle';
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

const open = async () => {
  render(
    <MemoryRouter>
      <AuthProvider>
        <PhoneStrip />
        <OfflineStrip title="Compartido necesita conexión" detail="Ahí escriben más personas." />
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
    'Está guardado en este dispositivo. Desbloquea el iPhone y vuelve a abrir la app para que suba.'
  );
  expect(document.body).not.toHaveTextContent(/conexión/i);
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
