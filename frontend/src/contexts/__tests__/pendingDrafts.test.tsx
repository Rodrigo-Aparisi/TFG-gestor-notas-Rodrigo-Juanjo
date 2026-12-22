import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthProvider, useAuth } from '../AuthContext';
import { SessionGuard } from '../../App';
import { useNoteDrafts } from '../../hooks/useNoteDrafts';
import { draftStore } from '../../services/draftStore';
import { authEvents, SESSION_EXPIRED_EVENT } from '../../utils/authEvents';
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
  const confirm = vi.spyOn(window, 'confirm');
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
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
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
