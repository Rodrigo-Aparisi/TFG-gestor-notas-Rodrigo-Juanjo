/**
 * Settings page tests
 *
 * Regresión L-01: abrir Ajustes pedía /account/settings en bucle (miles de peticiones)
 * y agotaba el rate limit de toda la API.
 */

import React from 'react';
import { render } from '@testing-library/react';
import Settings from '../settings';
import { SettingsProvider } from '../../contexts/SettingsContext';
import { accountService } from '../../services/accountService';
import { User } from '../../types';

// Jest 27 (react-scripts) no resuelve react-router-dom 7: ignora "exports" y su "main"
// (dist/main.js) no existe. Se sustituye por un mock virtual con un navigate estable.
const mockNavigate = jest.fn();
jest.mock(
  'react-router-dom',
  () => ({
    useNavigate: () => mockNavigate,
  }),
  { virtual: true }
);

const baseUser: User = {
  id: 'user-1',
  username: 'ana_prueba',
  email: 'ana@example.test',
  created_at: new Date('2026-01-01T00:00:00Z'),
  updated_at: new Date('2026-01-01T00:00:00Z'),
};

// El usuario es estado de AuthContext: misma referencia entre renders hasta que cambia.
let mockUser: User = baseUser;
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isAuthenticated: true,
    loading: false,
    logout: jest.fn(),
    updateUserProfile: jest.fn(),
  }),
}));

// SettingsProvider carga los ajustes con el cliente de la API; sin red en los tests.
jest.mock('../../services/api', () => ({
  __esModule: true,
  default: { get: jest.fn().mockResolvedValue({ data: {} }) },
}));

jest.mock('../../services/accountService', () => ({
  accountService: {
    getUserSettings: jest.fn(),
    updateUser: jest.fn(),
  },
}));

const mockGetUserSettings = accountService.getUserSettings as jest.Mock;

const renderSettings = () =>
  render(
    <SettingsProvider>
      <Settings />
    </SettingsProvider>
  );

// Deja correr efectos y promesas pendientes durante un intervalo fijo. Fuera de act() a
// propósito: con el bucle, act() no termina nunca y el test acabaría por timeout en vez de
// fallar en la aserción del número de llamadas.
const settle = () => new Promise(resolve => setTimeout(resolve, 200));

describe('Settings page', () => {
  beforeEach(() => {
    localStorage.clear();
    mockUser = baseUser;
    mockGetUserSettings.mockReset();
    mockGetUserSettings.mockResolvedValue({
      theme: 'dark',
      defaultPage: 'notes',
      defaultNoteSort: 'date',
      confirmDelete: true,
    });
  });

  it('loads the user settings a bounded number of times and then stops', async () => {
    renderSettings();
    await settle();

    const callsAfterLoad = mockGetUserSettings.mock.calls.length;
    expect(callsAfterLoad).toBeGreaterThan(0);
    expect(callsAfterLoad).toBeLessThanOrEqual(2);

    await settle();
    expect(mockGetUserSettings).toHaveBeenCalledTimes(callsAfterLoad);
  });

  it('does not reload the settings when the user object changes but the id does not', async () => {
    const { rerender } = renderSettings();
    await settle();
    const callsAfterLoad = mockGetUserSettings.mock.calls.length;

    // Lo que hace updateUserProfile al subir una imagen de perfil: objeto nuevo, mismo id.
    mockUser = { ...baseUser, profile_image: '/uploads/profile-images/nueva.png' };
    rerender(
      <SettingsProvider>
        <Settings />
      </SettingsProvider>
    );
    await settle();

    expect(mockGetUserSettings).toHaveBeenCalledTimes(callsAfterLoad);
  });
});
