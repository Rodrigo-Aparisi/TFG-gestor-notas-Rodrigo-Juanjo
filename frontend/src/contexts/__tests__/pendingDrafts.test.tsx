import * as confirmDialogs from '../../utils/confirmDialog';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider, useAuth } from '../AuthContext';
import { SessionGuard } from '../../App';
import { useNoteDrafts } from '../../hooks/useNoteDrafts';
import { draftStore } from '../../services/draftStore';
import { authEvents, SESSION_EXPIRED_EVENT } from '../../utils/authEvents';
import { ConfirmHost } from '../../components/ConfirmHost';
import { tokenStore } from '../../services/tokenStore';
vi.mock('../../services/auth', () => ({
  authService: { revokeSession: vi.fn().mockResolvedValue(undefined), refreshAccessToken: vi.fn() },
}));
function Harness() {
  const auth = useAuth();
  const drafts = useNoteDrafts(vi.fn());
  const note = { id: 'n', title: 'Nota', content: 'Servidor', version: 1 };
  return (
    <>
      <button onClick={() => auth.setUser({ id: 'u' } as Parameters<typeof auth.setUser>[0])}>
        Entrar
      </button>
      <button onClick={() => drafts.setField(note, 'content', 'Privado')}>Escribir</button>
      <button onClick={() => void auth.logout()}>Salir</button>
      <span>{auth.user ? drafts.valueOf(note, 'content') : 'Login'}</span>
    </>
  );
}
beforeEach(() => {
  localStorage.clear();
  draftStore.clear();
});
afterEach(() => vi.restoreAllMocks());
it('la sesión caducada lleva a login sin descartar y recupera el texto al entrar', async () => {
  const confirm = vi.spyOn(confirmDialogs, 'confirmDialog');
  render(
    <MemoryRouter>
      <AuthProvider>
        <SessionGuard>
          <Harness />
        </SessionGuard>
      </AuthProvider>
    </MemoryRouter>
  );
  fireEvent.click(screen.getByText('Entrar'));
  fireEvent.click(screen.getByText('Escribir'));
  await act(async () => {
    authEvents.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  });
  expect(screen.getByText('Login')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Entrar'));
  expect(screen.getByText('Privado')).toBeInTheDocument();
  expect(confirm).not.toHaveBeenCalled();
});
it('salir voluntariamente pregunta, permite cancelar y limpia tras aceptar', async () => {
  const confirm = vi
    .spyOn(confirmDialogs, 'confirmDialog')
    .mockResolvedValueOnce(false)
    .mockResolvedValueOnce(true);
  render(
    <AuthProvider>
      <Harness />
    </AuthProvider>
  );
  fireEvent.click(screen.getByText('Entrar'));
  fireEvent.click(screen.getByText('Escribir'));
  await act(async () => {
    fireEvent.click(screen.getByText('Salir'));
  });
  expect(screen.getByText('Privado')).toBeInTheDocument();
  await act(async () => {
    fireEvent.click(screen.getByText('Salir'));
  });
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(draftStore.hasPending()).toBe(false);
});

let currentAuth: ReturnType<typeof useAuth>;
function SessionProbe() {
  currentAuth = useAuth();
  return <span>{currentAuth.user?.id ?? 'Sin cuenta'}</span>;
}
function pendingLogout() {
  render(
    <AuthProvider>
      <SessionProbe />
      <ConfirmHost />
    </AuthProvider>
  );
  act(() => {
    currentAuth.setUser({ id: 'primera' } as Parameters<typeof currentAuth.setUser>[0]);
    tokenStore.set('sesión de prueba');
    draftStore.set(
      { id: 'n', title: 'Nota', content: 'Servidor' },
      'notes:n',
      'content',
      'Pendiente'
    );
  });
  let pending!: Promise<boolean>;
  act(() => {
    pending = currentAuth.logout();
  });
  return pending;
}

it('cambiar de cuenta cancela la pregunta sin cerrar la cuenta nueva', async () => {
  const pending = pendingLogout();
  expect(screen.getByRole('dialog', { name: 'Cerrar sesión' })).toBeVisible();
  act(() => currentAuth.setUser({ id: 'segunda' } as Parameters<typeof currentAuth.setUser>[0]));
  expect(await pending).toBe(false);
  expect(screen.getByText('segunda')).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('caducar con la pregunta abierta responde no y conserva el borrador', async () => {
  const pending = pendingLogout();
  let closed!: boolean;
  await act(async () => {
    closed = await currentAuth.logout({ preserveDrafts: true });
  });
  expect(closed).toBe(true);
  expect(await pending).toBe(false);
  act(() => draftStore.activate('primera'));
  expect(draftStore.get('notes:n')?.fields.content).toBe('Pendiente');
});

it('aceptar comprueba otra vez los borradores y devuelve true al cerrar', async () => {
  const pending = pendingLogout();
  await act(async () => {
    await draftStore.commit(
      { id: 'n', title: 'Nota', content: 'Servidor' },
      'notes:n',
      async () => ({ id: 'n', title: 'Nota', content: 'Pendiente' })
    );
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Descartar y cerrar sesión' }));
  });
  expect(await pending).toBe(true);
  expect(currentAuth.isAuthenticated).toBe(false);
});

it('cancelar después de terminar el guardado devuelve false', async () => {
  const pending = pendingLogout();
  await act(async () => {
    await draftStore.commit(
      { id: 'n', title: 'Nota', content: 'Servidor' },
      'notes:n',
      async () => ({ id: 'n', title: 'Nota', content: 'Pendiente' })
    );
  });
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(await pending).toBe(false);
  expect(currentAuth.isAuthenticated).toBe(true);
});

it('aceptar no descarta texto que cambió durante la pregunta', async () => {
  const pending = pendingLogout();
  act(() =>
    draftStore.set(
      { id: 'n', title: 'Nota', content: 'Servidor' },
      'notes:n',
      'content',
      'Texto posterior'
    )
  );
  fireEvent.click(screen.getByRole('button', { name: 'Descartar y cerrar sesión' }));
  expect(await pending).toBe(false);
  expect(draftStore.get('notes:n')?.fields.content).toBe('Texto posterior');
  expect(currentAuth.isAuthenticated).toBe(true);
});
