import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from '../contexts/AuthContext';
import { SettingsProvider } from '../contexts/SettingsContext';
import PrivateRoute from '../components/PrivateRoute';
import Login from '../pages/Login';
import Settings from '../pages/settings';
import ResetPassword from '../pages/ResetPassword';
import { authService } from '../services/auth';
import { accountService } from '../services/accountService';
import api from '../services/api';
import { closeSession } from '../services/sessionLifecycle';
import { tokenStore } from '../services/tokenStore';
import { captureResetToken, clearResetToken } from '../services/resetToken';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../services/accountService', () => ({
  accountService: { getUserSettings: vi.fn(), updateUser: vi.fn() },
}));

const message = 'Contraseña actualizada. Inicia sesión de nuevo.';
const storedUser = {
  id: 'user-1',
  username: 'ana',
  email: 'ana@example.test',
  created_at: new Date(0),
  updated_at: new Date(0),
};
const loginSession = vi.fn();
function LoginEntry() {
  const { user, token } = useAuth();
  loginSession({ user, token, storedUser: localStorage.getItem('user'), access: tokenStore.get() });
  return <Login />;
}
function Location() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}

beforeEach(() => {
  localStorage.clear();
  closeSession();
  clearResetToken();
  localStorage.setItem('user', JSON.stringify(storedUser));
  tokenStore.set('access-before-change');
  vi.spyOn(authService, 'refreshAccessToken').mockResolvedValue('access-before-change');
  vi.spyOn(authService, 'revokeSession').mockResolvedValue(undefined);
  vi.mocked(api.get).mockResolvedValue({ data: {} });
  vi.mocked(api.post).mockResolvedValue({ data: { valid: true } });
  vi.mocked(accountService.getUserSettings).mockResolvedValue({
    theme: 'dark',
    defaultPage: 'notes',
    defaultNoteSort: 'date',
    confirmDelete: true,
  });
  vi.mocked(accountService.updateUser).mockResolvedValue({
    user: storedUser,
    reloginRequired: true,
  });
  window.history.replaceState(null, '', '/reset-password#token=sintetico');
  captureResetToken();
});

afterEach(() => vi.restoreAllMocks());

it.each(['/settings', '/reset-password'])(
  '%s cierra la sesión antes de Login y conserva el mensaje',
  async path => {
    render(
      <AuthProvider>
        <SettingsProvider>
          <MemoryRouter initialEntries={['/notes']}>
            <Location />
            <Routes>
              <Route
                path="/notes"
                element={
                  <PrivateRoute>
                    <Link to={path}>Cambiar contraseña</Link>
                  </PrivateRoute>
                }
              />
              <Route
                path="/settings"
                element={
                  <PrivateRoute>
                    <Settings />
                  </PrivateRoute>
                }
              />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/login" element={<LoginEntry />} />
            </Routes>
          </MemoryRouter>
        </SettingsProvider>
      </AuthProvider>
    );
    fireEvent.click(await screen.findByRole('link', { name: 'Cambiar contraseña' }));
    expect(tokenStore.get()).toBe('access-before-change');
    if (path === '/settings') {
      fireEvent.click(await screen.findByRole('button', { name: 'Editar datos' }));
      const form = screen.getByRole('button', { name: 'Guardar cambios' }).closest('form')!;
      for (const [name, value] of Object.entries({
        currentPassword: 'Anterior1A',
        newPassword: 'Nueva123A',
        confirmNewPassword: 'Nueva123A',
      })) {
        fireEvent.change(form.querySelector(`input[name="${name}"]`)!, { target: { value } });
      }
      fireEvent.submit(form);
      await waitFor(() => expect(accountService.updateUser).toHaveBeenCalledOnce());
    } else {
      fireEvent.change(await screen.findByLabelText('Nueva contraseña'), {
        target: { value: 'Nueva123A' },
      });
      fireEvent.change(screen.getByLabelText('Confirmar contraseña'), {
        target: { value: 'Nueva123A' },
      });
      fireEvent.submit(
        screen.getByRole('button', { name: 'Actualizar contraseña' }).closest('form')!
      );
      await waitFor(() =>
        expect(api.post).toHaveBeenCalledWith('/password/reset', {
          token: 'sintetico',
          newPassword: 'Nueva123A',
        })
      );
    }
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/login'));
    expect(localStorage.getItem('user')).toBeNull();
    expect(tokenStore.get()).toBeNull();
    expect(loginSession).toHaveBeenCalled();
    for (const [session] of loginSession.mock.calls) {
      expect(session).toEqual({ user: null, token: null, storedUser: null, access: null });
    }
    expect(authService.revokeSession).not.toHaveBeenCalled();
    expect(await screen.findByText(message)).toBeVisible();
  }
);
