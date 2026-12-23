import * as confirmDialogs from '../../utils/confirmDialog';
/**
 * Settings + AuthContext: el nombre guardado en Ajustes debe llegar a la sesión.
 *
 * Visto en navegador: guardar un nombre nuevo devolvía 200 y lo cambiaba en la BD, pero el
 * usuario de AuthContext (y su copia en localStorage) seguía con el antiguo. Tras recargar,
 * la barra y el formulario mostraban el nombre viejo, y el siguiente guardado lo devolvía a la BD.
 * Usa el AuthProvider real; desmontar y volver a montar equivale a recargar la página.
 */

import React from 'react';
import { act, render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Settings from '../settings';
import Navigation from '../../components/Layout/Navigation';
import { AuthProvider } from '../../contexts/AuthContext';
import { FoldersProvider } from '../../contexts/FoldersContext';
import { SettingsProvider } from '../../contexts/SettingsContext';
import { accountService } from '../../services/accountService';
import { authService } from '../../services/auth';
import api from '../../services/api';
import { tokenStore } from '../../services/tokenStore';
import { draftStore } from '../../services/draftStore';
import type { Mock } from 'vitest';

// react-router-dom simulado, con navigate estable.
const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const { createElement } = await import('react');
  return {
    useNavigate: () => mockNavigate,
    useLocation: () => ({ pathname: '/settings' }),
    Link: ({ to, children, ...rest }: { to: string; children?: React.ReactNode }) =>
      createElement('a', { href: to, ...rest }, children),
  };
});

// Sin red: el silent refresh de arranque y las peticiones de la API se simulan.
vi.mock('../../services/auth', () => ({
  authService: { refreshAccessToken: vi.fn(), revokeSession: vi.fn() },
}));
vi.mock('../../services/api', () => ({
  __esModule: true,
  default: { get: vi.fn(), post: vi.fn() },
}));
vi.mock('../../services/accountService', () => ({
  accountService: {
    getUserSettings: vi.fn(),
    updateUser: vi.fn(),
    previewDeletion: vi.fn(),
    deleteUserAccount: vi.fn(),
  },
}));

const mockRefresh = authService.refreshAccessToken as Mock;
const mockGetUserSettings = accountService.getUserSettings as Mock;
const mockUpdateUser = accountService.updateUser as Mock;

const storedUser = {
  id: 'user-1',
  username: 'ana_prueba',
  email: 'ana@example.test',
  profile_image: null,
  created_at: '2026-01-01T00:00:00.000Z',
};

const renderApp = () =>
  render(
    <AuthProvider>
      <SettingsProvider>
        <FoldersProvider account={null}>
          <Navigation />
          <Settings />
        </FoldersProvider>
      </SettingsProvider>
    </AuthProvider>
  );

const barUserName = () => within(screen.getByRole('link', { name: 'Mi cuenta' }));

// Los campos de contraseña no tienen rol ni <label> asociada: se localizan por su name.
const passwordField = (name: string) => {
  const field = screen
    .getAllByDisplayValue('')
    .find(el => el.getAttribute('name') === name && !el.hasAttribute('disabled'));
  if (!field) throw new Error(`No se encontró el campo ${name}`);
  return field;
};

describe('Settings account save and the auth session', () => {
  beforeEach(() => {
    localStorage.clear();
    draftStore.clear();
    vi.mocked(authService.revokeSession).mockResolvedValue(undefined);
    vi.mocked(accountService.previewDeletion).mockResolvedValue({ pendingGroups: [] });
    vi.mocked(accountService.deleteUserAccount).mockResolvedValue({ message: 'Cuenta eliminada' });
    // Sesión previa, como tras iniciar sesión y recargar.
    localStorage.setItem('user', JSON.stringify(storedUser));
    // react-scripts usa resetMocks: las implementaciones se fijan en cada test.
    (api.get as Mock).mockResolvedValue({ data: {} });
    (api.post as Mock).mockResolvedValue({ data: {} });
    mockRefresh.mockImplementation(async () => {
      tokenStore.set('access-token');
      return 'access-token';
    });
    mockGetUserSettings.mockResolvedValue({
      theme: 'dark',
      defaultPage: 'notes',
      defaultNoteSort: 'date',
      confirmDelete: true,
    });
    // Respuesta real de PUT /api/account/update: el usuario actualizado.
    mockUpdateUser.mockImplementation(async (data: { username: string; email: string }) => ({
      message: 'Usuario actualizado exitosamente',
      user: { id: 'user-1', username: data.username, email: data.email, profile_image: null },
    }));
  });

  afterEach(() => vi.restoreAllMocks());
  const writeDraft = () =>
    act(() => {
      draftStore.set(
        { id: 'n', title: 'Nota', content: 'Servidor' },
        'notes:n',
        'content',
        'Pendiente'
      );
    });
  it.each(['email', 'password'])(
    'F3 cambiar %s cierra sin preguntar y conserva borradores',
    async field => {
      const confirm = vi.spyOn(confirmDialogs, 'confirmDialog').mockResolvedValue(false);
      const { container } = renderApp();
      await waitFor(() => expect(tokenStore.get()).toBe('access-token'));
      writeDraft();
      fireEvent.click(screen.getByRole('button', { name: 'Editar datos' }));
      fireEvent.change(passwordField('currentPassword'), { target: { value: 'Actual123' } });
      if (field === 'email')
        fireEvent.change(container.querySelector('input[name=email]')!, {
          target: { value: 'otra@example.test' },
        });
      else
        for (const name of ['newPassword', 'confirmNewPassword'])
          fireEvent.change(passwordField(name), { target: { value: 'Nueva1234' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledOnce());
      await waitFor(() => expect(tokenStore.get()).toBeNull());
      expect(confirm).not.toHaveBeenCalled();
      expect(localStorage.getItem('user')).toBeNull();
      act(() => {
        draftStore.activate('user-1');
      });
      expect(draftStore.get('notes:n')?.fields.content).toBe('Pendiente');
    }
  );
  it('F3 la baja cierra sin preguntar y descarta borradores', async () => {
    const confirm = vi.spyOn(confirmDialogs, 'confirmDialog').mockResolvedValue(false);
    renderApp();
    await waitFor(() => expect(tokenStore.get()).toBe('access-token'));
    writeDraft();
    fireEvent.change(screen.getByLabelText('Contraseña actual para la baja'), {
      target: { value: 'Actual123' },
    });
    fireEvent.click(screen.getByText('Revisar baja de cuenta'));
    fireEvent.change(await screen.findByLabelText('Escribe ELIMINAR'), {
      target: { value: 'ELIMINAR' },
    });
    fireEvent.click(screen.getByText('Confirmar baja de cuenta'));
    await waitFor(() => expect(accountService.deleteUserAccount).toHaveBeenCalledOnce());
    await waitFor(() => expect(tokenStore.get()).toBeNull());
    expect(confirm).not.toHaveBeenCalled();
    expect(draftStore.hasPending()).toBe(false);
  });

  it.each([false, true])('obedece reloginRequired=%s de la respuesta', async required => {
    mockUpdateUser.mockResolvedValue({ user: storedUser, reloginRequired: required });
    const user = userEvent.setup();
    renderApp();
    await user.click(await screen.findByRole('button', { name: 'Editar datos' }));
    await user.type(passwordField('currentPassword'), 'Actual123');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledTimes(1));
    if (required) {
      await waitFor(() =>
        expect(mockNavigate).toHaveBeenCalledWith('/login', {
          replace: true,
          state: { message: 'Contraseña actualizada. Inicia sesión de nuevo.' },
        })
      );
      expect(tokenStore.get()).toBeNull();
      expect(localStorage.getItem('user')).toBeNull();
    } else {
      expect(tokenStore.get()).toBe('access-token');
      expect(mockNavigate).not.toHaveBeenCalledWith('/login', expect.anything());
    }
    expect((api.post as Mock).mock.calls.filter(([url]) => url === '/auth/logout')).toHaveLength(0);
  });

  it('keeps a new username after a reload, and the next save does not revert it', async () => {
    const user = userEvent.setup();
    const { unmount } = renderApp();

    await user.click(await screen.findByRole('button', { name: 'Editar datos' }));
    const usernameField = screen.getByDisplayValue('ana_prueba');
    await user.clear(usernameField);
    await user.type(usernameField, 'ana_editada');
    await user.type(passwordField('currentPassword'), 'Actual123');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(barUserName().getByText('ana_editada')).toBeInTheDocument());
    expect(JSON.parse(localStorage.getItem('user') as string)).toMatchObject({
      id: 'user-1',
      username: 'ana_editada',
      created_at: storedUser.created_at,
    });

    // Recarga
    unmount();
    renderApp();

    expect(await screen.findByDisplayValue('ana_editada')).toBeInTheDocument();
    expect(barUserName().getByText('ana_editada')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Editar datos' }));
    await user.type(passwordField('currentPassword'), 'Actual123');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledTimes(2));
    expect(mockUpdateUser.mock.calls[1][0]).toMatchObject({ username: 'ana_editada' });
  });
  it.each(['', 'Nueva1234'])(
    'un guardado tardío (%s) no revive ni cierra otra cuenta',
    async newPassword => {
      let deliver!: (value: unknown) => void;
      mockUpdateUser.mockReturnValue(
        new Promise(resolve => {
          deliver = resolve;
        })
      );
      const user = userEvent.setup();
      renderApp();
      await user.click(await screen.findByRole('button', { name: 'Editar datos' }));
      await user.type(passwordField('currentPassword'), 'Actual123');
      if (newPassword) {
        await user.type(passwordField('newPassword'), newPassword);
        await user.type(passwordField('confirmNewPassword'), newPassword);
      }
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledTimes(1));
      act(() => {
        tokenStore.clear();
        tokenStore.set('otra-cuenta');
        localStorage.setItem('user', '{"id":"otra"}');
      });
      await act(async () => {
        deliver({ user: { ...storedUser, username: 'tardío' } });
      });
      expect(tokenStore.get()).toBe('otra-cuenta');
      expect(localStorage.getItem('user')).toBe('{"id":"otra"}');
    }
  );
});
