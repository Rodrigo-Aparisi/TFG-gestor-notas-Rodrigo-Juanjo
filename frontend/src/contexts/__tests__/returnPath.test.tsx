import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from '../AuthContext';
import { SessionGuard } from '../../App';
import PrivateRoute from '../../components/PrivateRoute';
import Login from '../../pages/Login';
import { authService } from '../../services/auth';
import { draftStore } from '../../services/draftStore';
import { phone } from '../../services/offline/phone';
import { phoneSession } from '../../services/offline/phoneSession';
import { returnPath } from '../../services/returnPath';
import { closeSession } from '../../services/sessionLifecycle';
import { authEvents, SESSION_EXPIRED_EVENT } from '../../utils/authEvents';
vi.mock('../../services/auth', () => ({
  authService: {
    revokeSession: vi.fn().mockResolvedValue(undefined),
    refreshAccessToken: vi.fn(),
    isAuthenticated: () => false,
    login: vi.fn(),
  },
}));
const Where = () => {
  const { pathname, search } = useLocation();
  const { logout } = useAuth();
  return (
    <>
      <output>{pathname + search}</output>
      <button onClick={() => void logout()}>Salir</button>
    </>
  );
};
const start = (entry: string) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthProvider>
        <SessionGuard>
          <Where />
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="*" element={<PrivateRoute>Privado</PrivateRoute>} />
          </Routes>
        </SessionGuard>
      </AuthProvider>
    </MemoryRouter>
  );
const enter = async (id: string) => {
  vi.mocked(authService.login).mockResolvedValue({
    token: `t-${id}`,
    user: { id, username: id, email: `${id}@example.test` },
  } as Awaited<ReturnType<typeof authService.login>>);
  await act(async () => {
    fireEvent.submit(document.querySelector('.form-box.login form')!);
  });
};
const expire = () =>
  act(async () => {
    authEvents.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    authEvents.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  });
const at = (path: string) => expect(document.querySelector('output')!.textContent).toBe(path);

beforeEach(() => {
  // La copia del teléfono de la prueba anterior no sigue a la siguiente.
  closeSession();
  localStorage.clear();
  draftStore.clear();
  returnPath.take('');
});

it('un enlace a una nota sin sesión lleva a esa nota después de entrar', async () => {
  start('/notes?note=n1');
  at('/login');
  await enter('a');
  at('/notes?note=n1');
});

it('la sesión caducada devuelve a la misma nota a la misma cuenta', async () => {
  start('/notes?note=n1');
  await enter('a');
  await expire();
  at('/login');
  await enter('a');
  at('/notes?note=n1');
});

it('la sesión caducada no lleva a otra cuenta a la nota de la anterior', async () => {
  start('/notes?note=n1');
  await enter('a');
  await expire();
  await enter('b');
  at('/notes');
});

it.each([
  ['la misma cuenta vuelve a la nota', 'a', '/notes?note=n1'],
  ['otra cuenta no', 'b', '/notes'],
])('recargar con la sesión ya caducada: %s', async (_name, id, path) => {
  localStorage.setItem('user', JSON.stringify({ id: 'a', username: 'a', email: 'a@example.test' }));
  vi.mocked(authService.refreshAccessToken).mockRejectedValue(new Error('caducada'));
  await act(async () => {
    start('/notes?note=n1');
  });
  at('/login');
  await enter(id);
  at(path);
});

const NOTICE = 'Tu sesión se ha cerrado.';

it('la sesión cerrada sin pedirlo se explica en la página de entrada, y salir a propósito no', async () => {
  start('/notes?note=n1');
  expect(screen.queryByText(NOTICE)).toBeNull();
  await enter('a');
  await expire();
  expect(screen.getByText(NOTICE)).toBeInTheDocument();
  await enter('a');
  expect(screen.queryByText(NOTICE)).toBeNull();
  await act(async () => {
    fireEvent.click(screen.getByText('Salir'));
  });
  at('/login');
  expect(screen.queryByText(NOTICE)).toBeNull();
});

it('al abrir con una cuenta guardada cuya sesión ya no vale, la página de entrada lo dice', async () => {
  localStorage.setItem('user', JSON.stringify({ id: 'a', username: 'a', email: 'a@example.test' }));
  vi.mocked(authService.refreshAccessToken).mockRejectedValue(new Error('caducada'));
  await act(async () => {
    start('/notes?note=n1');
  });
  at('/login');
  expect(screen.getByText(NOTICE)).toBeInTheDocument();
});

it('con copia en el teléfono, abrir con la sesión ya cerrada por el servidor también lo dice', async () => {
  localStorage.setItem('user', JSON.stringify({ id: 'a', username: 'a', email: 'a@example.test' }));
  // La copia de verdad, encendida para esta cuenta: al cerrarse la sesión deja de estar activa.
  localStorage.setItem('olympus.phone.a', 'on');
  let withCopy = false;
  vi.mocked(authService.refreshAccessToken).mockImplementation(async () => {
    withCopy = phoneSession.active;
    throw Object.assign(new Error('caducada'), { response: { status: 401 } });
  });
  await act(async () => {
    start('/notes?note=n1');
  });
  expect(withCopy).toBe(true);
  expect(phoneSession.active).toBe(false);
  at('/login');
  expect(screen.getByText(NOTICE)).toBeInTheDocument();
  await enter('a');
  at('/notes?note=n1');
});

it('y también si la copia falla al abrirse antes de que el servidor conteste', async () => {
  localStorage.setItem('user', JSON.stringify({ id: 'a', username: 'a', email: 'a@example.test' }));
  localStorage.setItem('olympus.phone.a', 'on');
  let withCopy: boolean | undefined;
  vi.mocked(authService.refreshAccessToken).mockImplementation(async () => {
    // Aquí no hay dónde guardar la copia: se enseña la página y luego la copia falla.
    await phone.ready();
    withCopy = phoneSession.active;
    throw Object.assign(new Error('caducada'), { response: { status: 401 } });
  });
  await act(async () => {
    start('/notes?note=n1');
  });
  expect(withCopy).toBe(false);
  at('/login');
  expect(screen.getByText(NOTICE)).toBeInTheDocument();
  await enter('a');
  at('/notes?note=n1');
});

it('cerrar sesión a propósito no recuerda la página', async () => {
  start('/notes?note=n1');
  await enter('a');
  await act(async () => {
    fireEvent.click(screen.getByText('Salir'));
  });
  at('/login');
  await enter('a');
  at('/notes');
});

it('solo recuerda páginas propias que necesitan sesión', () => {
  for (const path of ['/', '/login?mode=register', '/reset-password?token=x', '//otra.test/a']) {
    returnPath.save(path);
    expect(returnPath.take('a')).toBe('/notes');
  }
});
