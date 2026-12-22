/**
 * Settings page tests
 *
 * Regresión L-01: abrir Ajustes pedía /account/settings en bucle (miles de peticiones)
 * y agotaba el rate limit de toda la API.
 */

import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import toast from 'react-hot-toast';
import Settings from '../settings';
import { SettingsProvider } from '../../contexts/SettingsContext';
import { accountService } from '../../services/accountService';
import { FieldsError } from '../../utils/errorMessages';
import { User } from '../../types';
import type { Mock } from 'vitest';

// react-router-dom simulado, con navigate estable.
const mockNavigate = vi.fn();
vi.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

const baseUser: User = {
  id: 'user-1',
  username: 'ana_prueba',
  email: 'ana@example.test',
  created_at: new Date('2026-01-01T00:00:00Z'),
  updated_at: new Date('2026-01-01T00:00:00Z'),
};

// El usuario es estado de AuthContext: misma referencia entre renders hasta que cambia.
let mockUser: User = baseUser;
const mockLogout = vi.fn();
vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: mockUser,
    isAuthenticated: true,
    loading: false,
    logout: mockLogout,
    updateUserProfile: vi.fn(),
  }),
}));

// SettingsProvider carga los ajustes con el cliente de la API; sin red en los tests.
vi.mock('../../services/api', () => ({
  __esModule: true,
  default: { get: vi.fn().mockResolvedValue({ data: {} }) },
}));

vi.mock('../../services/accountService', () => ({
  accountService: {
    getUserSettings: vi.fn(),
    updateUser: vi.fn(),
    deleteUserAccount: vi.fn(),
    previewDeletion: vi.fn(),
  },
}));

const mockGetUserSettings = accountService.getUserSettings as Mock;
const mockUpdateUser = accountService.updateUser as Mock;
const mockDeleteUserAccount = accountService.deleteUserAccount as Mock;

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

// El habilitado: al eliminar la cuenta hay dos currentPassword y el del formulario está deshabilitado.
const passwordField = (name: string) => {
  const field = screen
    .getAllByDisplayValue('')
    .find(el => el.getAttribute('name') === name && !el.hasAttribute('disabled'));
  if (!field) throw new Error(`No se encontró el campo ${name}`);
  return field;
};

// A diferencia de passwordField, sirve también cuando el campo ya tiene texto.
const accountField = (name: string) => document.getElementById(`account-${name}`)!;

describe('Settings page', () => {
  it('las etiquetas identifican los campos de los datos de cuenta', async () => {
    renderSettings();
    await waitFor(() => expect(mockGetUserSettings).toHaveBeenCalled());
    expect(screen.getByLabelText('Nombre de usuario')).toHaveValue(baseUser.username);
    expect(screen.getByLabelText('Email', { exact: true })).toHaveValue(baseUser.email);
    expect(screen.getByLabelText('Contraseña actual', { exact: true })).toHaveAttribute(
      'name',
      'currentPassword'
    );
    expect(screen.getByLabelText('Nueva contraseña (opcional)')).toHaveAttribute(
      'name',
      'newPassword'
    );
    expect(screen.getByLabelText('Confirmar nueva contraseña')).toHaveAttribute(
      'name',
      'confirmNewPassword'
    );
  });
  it('V5 aviso sin menciones a IA conserva seguridad y almacenamiento', async () => {
    const { container } = renderSettings();
    await waitFor(() => expect(mockGetUserSettings).toHaveBeenCalled());
    const notice = container.querySelector('.privacy-text')!;
    expect(notice.textContent).not.toMatch(
      /inteligencia artificial|Ollama|Tesseract|funcionalidades de IA/
    );
    expect(notice.textContent).toContain('Seguridad de la cuenta:');
    expect(notice.textContent).toContain('Almacenamiento de datos:');
  });

  beforeEach(() => {
    localStorage.clear();
    mockUser = baseUser;
    vi.mocked(accountService.previewDeletion).mockResolvedValue({
      pendingGroups: [],
    });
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
    mockUser = {
      ...baseUser,
      profile_image: '/uploads/profile-images/nueva.png',
    };
    rerender(
      <SettingsProvider>
        <Settings />
      </SettingsProvider>
    );
    await settle();

    expect(mockGetUserSettings).toHaveBeenCalledTimes(callsAfterLoad);
  });

  // L-03: el formulario enviaba newPassword vacío y confirmNewPassword, que el esquema
  // .strict() del backend rechaza.
  describe('saving the account', () => {
    beforeEach(() => {
      mockUpdateUser.mockReset();
      mockUpdateUser.mockResolvedValue({ user: baseUser });
    });

    it('sends username, email and currentPassword when no new password is typed', async () => {
      const user = userEvent.setup();
      renderSettings();

      await user.click(screen.getByRole('button', { name: 'Editar datos' }));
      await user.type(passwordField('currentPassword'), 'Actual123');
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledTimes(1));
      expect(mockUpdateUser.mock.calls[0][0]).toStrictEqual({
        username: 'ana_prueba',
        email: 'ana@example.test',
        currentPassword: 'Actual123',
      });
    });

    it('adds newPassword but never confirmNewPassword when changing the password', async () => {
      const user = userEvent.setup();
      renderSettings();

      await user.click(screen.getByRole('button', { name: 'Editar datos' }));
      await user.type(passwordField('currentPassword'), 'Actual123');
      await user.type(passwordField('newPassword'), 'Nueva1234');
      await user.type(passwordField('confirmNewPassword'), 'Nueva1234');
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledTimes(1));
      expect(mockUpdateUser.mock.calls[0][0]).toStrictEqual({
        username: 'ana_prueba',
        email: 'ana@example.test',
        currentPassword: 'Actual123',
        newPassword: 'Nueva1234',
      });
    });

    it('enseña las reglas de la contraseña nueva mientras se escribe', async () => {
      const user = userEvent.setup();
      renderSettings();

      await user.click(screen.getByRole('button', { name: 'Editar datos' }));
      expect(screen.queryByText('Mínimo 8 caracteres')).not.toBeInTheDocument();
      await user.type(passwordField('newPassword'), 'a');
      expect(screen.getByText('Mínimo 8 caracteres')).toBeInTheDocument();
    });

    it('señala el campo que falta, lleva a él y lo limpia al escribir', async () => {
      const user = userEvent.setup();
      renderSettings();

      await user.click(screen.getByRole('button', { name: 'Editar datos' }));
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      const field = passwordField('currentPassword');
      await waitFor(() => expect(field).toHaveFocus());
      expect(field).toBeInvalid();
      expect(field).toHaveAccessibleDescription(
        'Debes introducir tu contraseña actual para realizar cambios'
      );
      await user.type(field, 'A');
      expect(field).toBeValid();
    });

    it('un error sin campo propio se avisa aparte', async () => {
      const error = vi.spyOn(toast, 'error').mockClear();
      mockUpdateUser.mockRejectedValueOnce(new Error('Sin conexión'));
      const user = userEvent.setup();
      renderSettings();
      await user.click(screen.getByRole('button', { name: 'Editar datos' }));
      await user.type(passwordField('currentPassword'), 'Actual123');
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await waitFor(() => expect(error).toHaveBeenCalledWith('Sin conexión'));
    });

    it('"Editar datos" está en la cabecera, lleva al primer campo y recupera el foco al cancelar', async () => {
      const user = userEvent.setup();
      renderSettings();
      const edit = screen.getByRole('button', { name: 'Editar datos' });
      expect(edit.parentElement).toContainElement(screen.getByRole('heading', { name: 'Cuenta' }));
      await user.click(edit);
      expect(screen.getByLabelText('Nombre de usuario')).toHaveFocus();
      expect(screen.queryByRole('button', { name: 'Editar datos' })).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Cancelar' }));
      expect(screen.getByRole('button', { name: 'Editar datos' })).toHaveFocus();
    });

    it('señala el campo que rechaza el servidor', async () => {
      const error = vi.spyOn(toast, 'error').mockClear();
      mockUpdateUser.mockRejectedValueOnce(
        new FieldsError('Contraseña actual incorrecta', {
          currentPassword: 'Contraseña actual incorrecta',
        })
      );
      const user = userEvent.setup();
      renderSettings();

      await user.click(screen.getByRole('button', { name: 'Editar datos' }));
      const field = passwordField('currentPassword');
      await user.type(field, 'Mala1234');
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      await waitFor(() => expect(field).toBeInvalid());
      expect(field).toHaveAccessibleDescription('Contraseña actual incorrecta');
      expect(field).toHaveFocus();
      expect(error).not.toHaveBeenCalled();
    });

    it.each(['corregir', 'cancelar y volver a editar', 'salir y volver a entrar'])(
      'una respuesta tardía no marca errores ni mueve el foco tras %s',
      async change => {
        const error = vi.spyOn(toast, 'error').mockClear();
        let reject!: (reason: Error) => void;
        mockUpdateUser.mockReturnValueOnce(new Promise((_, no) => (reject = no)));
        const user = userEvent.setup();
        const { unmount } = renderSettings();
        await user.click(screen.getByRole('button', { name: 'Editar datos' }));
        await user.type(accountField('currentPassword'), 'Mala1234');
        await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

        if (change === 'cancelar y volver a editar') {
          await user.click(screen.getByRole('button', { name: 'Cancelar' }));
        } else if (change === 'salir y volver a entrar') {
          unmount();
          renderSettings();
        }
        if (change !== 'corregir') {
          await user.click(screen.getByRole('button', { name: 'Editar datos' }));
        }
        const field = accountField('currentPassword');
        if (change === 'corregir') await user.type(field, '5');
        const username = screen.getByLabelText('Nombre de usuario');
        await user.click(username);
        await act(async () =>
          reject(new FieldsError('Contraseña incorrecta', { currentPassword: 'Incorrecta' }))
        );

        await waitFor(() => expect(error).toHaveBeenCalledWith('Contraseña incorrecta'));
        expect(field).toHaveAttribute('aria-invalid', 'false');
        expect(username).toHaveFocus();
      }
    );

    it.each(['corregir', 'cancelar y volver a editar'])(
      'guardar tarde no cierra ni borra lo escrito tras %s',
      async change => {
        const success = vi.spyOn(toast, 'success').mockClear();
        let resolve!: (value: unknown) => void;
        mockUpdateUser.mockReturnValueOnce(new Promise(yes => (resolve = yes)));
        const user = userEvent.setup();
        renderSettings();
        await user.click(screen.getByRole('button', { name: 'Editar datos' }));
        await user.type(accountField('currentPassword'), 'Actual12');
        await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
        if (change === 'cancelar y volver a editar') {
          await user.click(screen.getByRole('button', { name: 'Cancelar' }));
          await user.click(screen.getByRole('button', { name: 'Editar datos' }));
        }
        await user.type(accountField('currentPassword'), '3');
        const typed = (accountField('currentPassword') as HTMLInputElement).value;
        await act(async () => resolve({ user: { ...baseUser } }));

        await waitFor(() =>
          expect(success).toHaveBeenCalledWith('Datos actualizados correctamente')
        );
        expect(accountField('currentPassword')).toHaveValue(typed);
        expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
      }
    );

    it('guardar tarde tras cancelar enseña los datos guardados', async () => {
      let resolve!: (value: unknown) => void;
      mockUpdateUser.mockReturnValueOnce(new Promise(yes => (resolve = yes)));
      const user = userEvent.setup();
      renderSettings();
      await user.click(screen.getByRole('button', { name: 'Editar datos' }));
      await user.type(screen.getByLabelText('Nombre de usuario'), '2');
      await user.type(accountField('currentPassword'), 'Actual123');
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await user.click(screen.getByRole('button', { name: 'Cancelar' }));
      const username = `${baseUser.username}2`;
      await act(async () => resolve({ user: { ...baseUser, username } }));
      await waitFor(() => expect(screen.getByLabelText('Nombre de usuario')).toHaveValue(username));
    });

    it('volver a escribir el nombre antiguo mientras se guarda lo conserva', async () => {
      const success = vi.spyOn(toast, 'success').mockClear();
      let resolve!: (value: unknown) => void;
      mockUpdateUser.mockReturnValueOnce(new Promise(yes => (resolve = yes)));
      const user = userEvent.setup();
      renderSettings();
      await user.click(screen.getByRole('button', { name: 'Editar datos' }));
      const field = screen.getByLabelText('Nombre de usuario');
      await user.type(field, '2');
      await user.type(accountField('currentPassword'), 'Actual123');
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await user.type(field, '{Backspace}');
      const username = `${baseUser.username}2`;
      await act(async () => resolve({ user: { ...baseUser, username } }));
      await waitFor(() => expect(success).toHaveBeenCalled());
      expect(field).toHaveValue(baseUser.username);
    });

    it('corregir la contraseña nueva quita el aviso de que no coinciden', async () => {
      const user = userEvent.setup();
      renderSettings();
      await user.click(screen.getByRole('button', { name: 'Editar datos' }));
      await user.type(accountField('currentPassword'), 'Actual123');
      await user.type(accountField('newPassword'), 'Nueva123');
      await user.type(accountField('confirmNewPassword'), 'Nueva1234');
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await waitFor(() => expect(accountField('confirmNewPassword')).toBeInvalid());

      await user.type(accountField('newPassword'), '4');
      expect(accountField('confirmNewPassword')).toBeValid();
    });

    it('avisa si solo se rellena la confirmación, y no guarda nada', async () => {
      const error = vi.spyOn(toast, 'error').mockClear();
      const user = userEvent.setup();
      renderSettings();

      await user.click(screen.getByRole('button', { name: 'Editar datos' }));
      await user.type(passwordField('currentPassword'), 'Actual123');
      await user.type(passwordField('confirmNewPassword'), 'Nueva1234');
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      await waitFor(() =>
        expect(accountField('newPassword')).toHaveAccessibleDescription(
          'Escribe también la nueva contraseña'
        )
      );
      expect(error).not.toHaveBeenCalled();
      expect(mockUpdateUser).not.toHaveBeenCalled();
    });

    // El aviso nativo del navegador también salía al pasar el ratón, sin guardar nada.
    it('pide la contraseña actual con el aviso de la web, no con el del navegador', async () => {
      const error = vi.spyOn(toast, 'error').mockClear();
      const user = userEvent.setup();
      renderSettings();

      await user.click(screen.getByRole('button', { name: 'Editar datos' }));
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      await waitFor(() =>
        expect(accountField('currentPassword')).toHaveAccessibleDescription(
          'Debes introducir tu contraseña actual para realizar cambios'
        )
      );
      expect(error).not.toHaveBeenCalled();
      expect(mockUpdateUser).not.toHaveBeenCalled();
    });

    it.each([
      ['username', 'Escribe tu nombre de usuario'],
      ['email', 'Escribe tu email'],
    ])('avisa si %s queda vacío', async (name, message) => {
      const error = vi.spyOn(toast, 'error').mockClear();
      const user = userEvent.setup();
      const { container } = renderSettings();

      await user.click(screen.getByRole('button', { name: 'Editar datos' }));
      await user.clear(container.querySelector<HTMLInputElement>(`input[name="${name}"]`)!);
      await user.type(passwordField('currentPassword'), 'Actual123');
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      const field = container.querySelector(`input[name="${name}"]`)!;
      await waitFor(() => expect(field).toHaveAccessibleDescription(message));
      expect(error).not.toHaveBeenCalled();
      expect(mockUpdateUser).not.toHaveBeenCalled();
    });
  });

  // Revisión de Codex (fix 7): el logout avisa al backend y puede tardar; si el temporizador
  // de 2 s navega antes de que termine, Login aún ve la sesión y redirige a /notes.
  describe('redirect to login after logout', () => {
    let finishLogout: () => void;

    beforeEach(() => {
      vi.useFakeTimers();
      finishLogout = () => {};
      mockLogout.mockReturnValue(
        new Promise<void>(resolve => {
          finishLogout = resolve;
        })
      );
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    const expectRedirectOnlyAfterLogout = async (options: object = { replace: true }) => {
      await waitFor(() => expect(mockLogout).toHaveBeenCalledTimes(1));
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(mockNavigate).not.toHaveBeenCalledWith('/login', expect.anything());

      await act(async () => {
        finishLogout();
      });
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(mockNavigate).toHaveBeenCalledWith('/login', options);
    };

    it('waits for logout after changing the password', async () => {
      mockUpdateUser.mockResolvedValue({ user: baseUser });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderSettings();

      await user.click(screen.getByRole('button', { name: 'Editar datos' }));
      await user.type(passwordField('currentPassword'), 'Actual123');
      await user.type(passwordField('newPassword'), 'Nueva1234');
      await user.type(passwordField('confirmNewPassword'), 'Nueva1234');
      await user.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      await expectRedirectOnlyAfterLogout();
    });

    it('waits for logout after deleting the account', async () => {
      mockDeleteUserAccount.mockResolvedValue({ message: 'Cuenta eliminada' });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderSettings();

      await user.type(screen.getByLabelText('Contraseña actual para la baja'), 'Actual123');
      await user.click(screen.getByRole('button', { name: 'Revisar baja de cuenta' }));
      await user.type(await screen.findByLabelText('Escribe ELIMINAR'), 'ELIMINAR');
      await user.click(screen.getByRole('button', { name: 'Confirmar baja de cuenta' }));

      await expectRedirectOnlyAfterLogout({
        replace: true,
        state: { message: 'Tu cuenta se ha eliminado.' },
      });
    });
  });
});
