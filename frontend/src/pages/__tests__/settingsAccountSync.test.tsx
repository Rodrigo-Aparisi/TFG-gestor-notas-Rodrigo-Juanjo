/**
 * Settings + AuthContext: el nombre guardado en Ajustes debe llegar a la sesión.
 *
 * Visto en navegador: guardar un nombre nuevo devolvía 200 y lo cambiaba en la BD, pero el
 * usuario de AuthContext (y su copia en localStorage) seguía con el antiguo. Tras recargar,
 * cabecera y formulario mostraban el nombre viejo, y el siguiente guardado lo devolvía a la BD.
 * Usa el AuthProvider real; desmontar y volver a montar equivale a recargar la página.
 */

import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Settings from '../settings';
import Header from '../../components/Layout/Header';
import { AuthProvider } from '../../contexts/AuthContext';
import { SettingsProvider } from '../../contexts/SettingsContext';
import { accountService } from '../../services/accountService';
import { authService } from '../../services/auth';
import api from '../../services/api';

// Jest 27 (react-scripts) no resuelve react-router-dom 7: mock virtual, con navigate estable.
const mockNavigate = jest.fn();
jest.mock(
  'react-router-dom',
  () => ({
    useNavigate: () => mockNavigate,
    Link: ({ to, children, ...rest }: { to: string; children?: unknown }) =>
      require('react').createElement('a', { href: to, ...rest }, children),
  }),
  { virtual: true }
);

// Sin red: el silent refresh de arranque y las peticiones de la API se simulan.
jest.mock('../../services/auth', () => ({
  authService: { refreshAccessToken: jest.fn() },
}));
jest.mock('../../services/api', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
}));
jest.mock('../../services/accountService', () => ({
  accountService: {
    getUserSettings: jest.fn(),
    updateUser: jest.fn(),
  },
}));

const mockRefresh = authService.refreshAccessToken as jest.Mock;
const mockGetUserSettings = accountService.getUserSettings as jest.Mock;
const mockUpdateUser = accountService.updateUser as jest.Mock;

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
        <Header />
        <Settings />
      </SettingsProvider>
    </AuthProvider>
  );

const headerUserName = () => within(screen.getByRole('button', { name: 'Menú de usuario' }));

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
    // Sesión previa, como tras iniciar sesión y recargar.
    localStorage.setItem('user', JSON.stringify(storedUser));
    // react-scripts usa resetMocks: las implementaciones se fijan en cada test.
    (api.get as jest.Mock).mockResolvedValue({ data: {} });
    (api.post as jest.Mock).mockResolvedValue({ data: {} });
    mockRefresh.mockResolvedValue('access-token');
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

  it('keeps a new username after a reload, and the next save does not revert it', async () => {
    const user = userEvent.setup();
    const { unmount } = renderApp();

    await user.click(await screen.findByRole('button', { name: 'Editar datos' }));
    const usernameField = screen.getByDisplayValue('ana_prueba');
    await user.clear(usernameField);
    await user.type(usernameField, 'ana_editada');
    await user.type(passwordField('currentPassword'), 'Actual123');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(headerUserName().getByText('ana_editada')).toBeInTheDocument());
    expect(JSON.parse(localStorage.getItem('user') as string)).toMatchObject({
      id: 'user-1',
      username: 'ana_editada',
      created_at: storedUser.created_at,
    });

    // Recarga
    unmount();
    renderApp();

    expect(await screen.findByDisplayValue('ana_editada')).toBeInTheDocument();
    expect(headerUserName().getByText('ana_editada')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Editar datos' }));
    await user.type(passwordField('currentPassword'), 'Actual123');
    await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledTimes(2));
    expect(mockUpdateUser.mock.calls[1][0]).toMatchObject({ username: 'ana_editada' });
  });
});
