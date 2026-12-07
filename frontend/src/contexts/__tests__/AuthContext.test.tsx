/**
 * AuthContext Tests
 *
 * Tests for the authentication context provider and useAuth hook.
 * El access token vive en memoria (tokenStore), no en localStorage; al montar,
 * el provider hace un silent refresh contra la cookie si hay marcador `user`.
 */

import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AuthProvider, useAuth } from '../AuthContext';
import { tokenStore } from '../../services/tokenStore';
import api from '../../services/api';

// El bootstrap del provider llama a authService.refreshAccessToken(); lo mockeamos
// para no hacer llamadas reales y controlar el resultado del silent refresh.
jest.mock('../../services/auth', () => ({
  authService: {
    refreshAccessToken: jest.fn(),
  },
}));
import { authService } from '../../services/auth';
const mockRefresh = authService.refreshAccessToken as jest.Mock;

// logout llama a POST /auth/logout con el cliente de la API (Bearer + cookie).
jest.mock('../../services/api', () => ({
  __esModule: true,
  default: { post: jest.fn() },
}));
const mockPost = api.post as jest.Mock;

// Test component that uses the auth context
const TestComponent: React.FC = () => {
  const { user, token, isAuthenticated, setUser, setToken, logout, updateUserProfile } = useAuth();

  return (
    <div>
      <span data-testid="authenticated">{isAuthenticated ? 'yes' : 'no'}</span>
      <span data-testid="user">{user ? user.username : 'none'}</span>
      <span data-testid="token">{token || 'none'}</span>
      <button
        data-testid="login-btn"
        onClick={() => {
          setUser({ id: 'user-1', username: 'testuser', email: 'test@example.com' });
          setToken('test-token-123');
        }}
      >
        Login
      </button>
      <button data-testid="logout-btn" onClick={logout}>
        Logout
      </button>
      <button
        data-testid="update-profile-btn"
        onClick={() => updateUserProfile({ username: 'updated-user' })}
      >
        Update Profile
      </button>
    </div>
  );
};

describe('AuthContext', () => {
  beforeEach(() => {
    localStorage.clear();
    tokenStore.clear();
    mockRefresh.mockReset();
    // Por defecto, sin sesión válida en el servidor.
    mockRefresh.mockRejectedValue(new Error('no session'));
    mockPost.mockReset();
    mockPost.mockResolvedValue({ data: { success: true } });
  });

  it('should provide default values when not authenticated', () => {
    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    expect(screen.getByTestId('authenticated')).toHaveTextContent('no');
    expect(screen.getByTestId('user')).toHaveTextContent('none');
    expect(screen.getByTestId('token')).toHaveTextContent('none');
    // Sin marcador de sesión, no se intenta refrescar.
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it('should update user and token when setUser and setToken are called', async () => {
    const user = userEvent.setup();

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await user.click(screen.getByTestId('login-btn'));

    expect(screen.getByTestId('authenticated')).toHaveTextContent('yes');
    expect(screen.getByTestId('user')).toHaveTextContent('testuser');
    expect(screen.getByTestId('token')).toHaveTextContent('test-token-123');
  });

  it('should keep the access token in memory (tokenStore), not localStorage', async () => {
    const user = userEvent.setup();

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await user.click(screen.getByTestId('login-btn'));

    expect(tokenStore.get()).toBe('test-token-123');
    expect(localStorage.getItem('token')).toBeNull();
    expect(JSON.parse(localStorage.getItem('user') || '{}')).toMatchObject({
      username: 'testuser',
    });
  });

  it('should clear user and token on logout', async () => {
    const user = userEvent.setup();

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await user.click(screen.getByTestId('login-btn'));
    expect(screen.getByTestId('authenticated')).toHaveTextContent('yes');

    await user.click(screen.getByTestId('logout-btn'));

    expect(screen.getByTestId('authenticated')).toHaveTextContent('no');
    expect(screen.getByTestId('user')).toHaveTextContent('none');
    expect(screen.getByTestId('token')).toHaveTextContent('none');
    expect(tokenStore.get()).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();
  });

  // L-06: cerrar sesión no avisaba al backend y el refresh token seguía valiendo 7 días.
  it('asks the server to revoke the session before clearing the access token', async () => {
    let tokenWhenCalled: string | null = 'not called';
    mockPost.mockImplementation(async () => {
      tokenWhenCalled = tokenStore.get();
      return { data: { success: true } };
    });
    const user = userEvent.setup();

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await user.click(screen.getByTestId('login-btn'));
    await user.click(screen.getByTestId('logout-btn'));

    await waitFor(() => expect(screen.getByTestId('authenticated')).toHaveTextContent('no'));
    expect(mockPost).toHaveBeenCalledWith('/auth/logout');
    expect(tokenWhenCalled).toBe('test-token-123');
    expect(tokenStore.get()).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();
  });

  it('clears the local session even when the logout request fails', async () => {
    mockPost.mockRejectedValue(new Error('Network Error'));
    const user = userEvent.setup();

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await user.click(screen.getByTestId('login-btn'));
    await user.click(screen.getByTestId('logout-btn'));

    await waitFor(() => expect(screen.getByTestId('authenticated')).toHaveTextContent('no'));
    expect(tokenStore.get()).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();
  });

  // Cuando el interceptor de api.ts da la sesión por caducada ya ha borrado el token y emite
  // session-expired, que llama a logout: llamar al servidor daría otro 401, otro refresh
  // fallido y otro session-expired, en bucle.
  it('does not call the server when no access token is left in memory', async () => {
    const user = userEvent.setup();

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await user.click(screen.getByTestId('login-btn'));
    tokenStore.clear();
    await user.click(screen.getByTestId('logout-btn'));

    await waitFor(() => expect(screen.getByTestId('authenticated')).toHaveTextContent('no'));
    expect(mockPost).not.toHaveBeenCalled();
  });

  // Al recargar, el marcador user existe pero el access token no vuelve a memoria hasta que
  // termina el silent refresh de arranque. Un logout en ese intervalo debe esperar al refresh,
  // revocar la sesión con el token obtenido y no dejar que el refresh la restaure después.
  describe('logout while the startup refresh is pending', () => {
    const startPendingRefresh = () => {
      let settle: { resolve: (token: string) => void; reject: (error: Error) => void } = {
        resolve: () => {},
        reject: () => {},
      };
      // Como authService.refreshAccessToken real: guarda el token en tokenStore y lo devuelve.
      mockRefresh.mockImplementation(
        () =>
          new Promise<string>((resolve, reject) => {
            settle = {
              resolve: token => {
                tokenStore.set(token);
                resolve(token);
              },
              reject,
            };
          })
      );
      localStorage.setItem(
        'user',
        JSON.stringify({ id: 'user-2', username: 'saveduser', email: 'saved@example.com' })
      );
      return () => settle;
    };

    it('waits for the refresh and revokes the session with the refreshed token', async () => {
      const refresh = startPendingRefresh();
      let tokenWhenCalled: string | null = 'not called';
      mockPost.mockImplementation(async () => {
        tokenWhenCalled = tokenStore.get();
        return { data: { success: true } };
      });
      const user = userEvent.setup();

      render(
        <AuthProvider>
          <TestComponent />
        </AuthProvider>
      );

      await user.click(screen.getByTestId('logout-btn'));
      expect(mockPost).not.toHaveBeenCalled();

      await act(async () => {
        refresh().resolve('refreshed-token');
      });

      await waitFor(() => expect(screen.getByTestId('authenticated')).toHaveTextContent('no'));
      expect(mockPost).toHaveBeenCalledWith('/auth/logout');
      expect(tokenWhenCalled).toBe('refreshed-token');
      expect(screen.getByTestId('token')).toHaveTextContent('none');
      expect(tokenStore.get()).toBeNull();
      expect(localStorage.getItem('user')).toBeNull();
    });

    it('only clears local state when that refresh fails (no session left to revoke)', async () => {
      const refresh = startPendingRefresh();
      const user = userEvent.setup();

      render(
        <AuthProvider>
          <TestComponent />
        </AuthProvider>
      );

      await user.click(screen.getByTestId('logout-btn'));
      await act(async () => {
        refresh().reject(new Error('expired'));
      });

      await waitFor(() => expect(screen.getByTestId('authenticated')).toHaveTextContent('no'));
      expect(mockPost).not.toHaveBeenCalled();
      expect(tokenStore.get()).toBeNull();
      expect(localStorage.getItem('user')).toBeNull();
    });

    // Revisión de calidad de Codex: una petición que no responde no puede impedir el logout local.
    it('clears the session after the deadline and ignores a refresh that answers later', async () => {
      jest.useFakeTimers();
      try {
        const refresh = startPendingRefresh();
        const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

        render(
          <AuthProvider>
            <TestComponent />
          </AuthProvider>
        );

        await user.click(screen.getByTestId('logout-btn'));
        await act(async () => {
          jest.advanceTimersByTime(5000);
        });

        expect(screen.getByTestId('authenticated')).toHaveTextContent('no');
        expect(localStorage.getItem('user')).toBeNull();

        await act(async () => {
          refresh().resolve('late-token');
        });

        expect(screen.getByTestId('token')).toHaveTextContent('none');
        expect(tokenStore.get()).toBeNull();
      } finally {
        jest.useRealTimers();
      }
    });
  });

  it('clears the local session after the deadline when the logout request never settles', async () => {
    jest.useFakeTimers();
    try {
      mockPost.mockReturnValue(new Promise(() => {}));
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

      render(
        <AuthProvider>
          <TestComponent />
        </AuthProvider>
      );

      await user.click(screen.getByTestId('login-btn'));
      await user.click(screen.getByTestId('logout-btn'));
      expect(mockPost).toHaveBeenCalledWith('/auth/logout');

      await act(async () => {
        jest.advanceTimersByTime(5000);
      });

      expect(screen.getByTestId('authenticated')).toHaveTextContent('no');
      expect(screen.getByTestId('token')).toHaveTextContent('none');
      expect(tokenStore.get()).toBeNull();
      expect(localStorage.getItem('user')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it('should update user profile', async () => {
    const user = userEvent.setup();

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    await user.click(screen.getByTestId('login-btn'));
    expect(screen.getByTestId('user')).toHaveTextContent('testuser');

    await user.click(screen.getByTestId('update-profile-btn'));

    expect(screen.getByTestId('user')).toHaveTextContent('updated-user');
    expect(JSON.parse(localStorage.getItem('user') || '{}')).toMatchObject({
      username: 'updated-user',
    });
  });

  it('repopulates the access token via silent refresh when a user marker exists', async () => {
    localStorage.setItem(
      'user',
      JSON.stringify({ id: 'user-2', username: 'saveduser', email: 'saved@example.com' })
    );
    mockRefresh.mockResolvedValue('refreshed-token');

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    // El marcador `user` mantiene la sesión autenticada de inmediato.
    expect(screen.getByTestId('authenticated')).toHaveTextContent('yes');
    expect(screen.getByTestId('user')).toHaveTextContent('saveduser');

    // Tras el bootstrap, el token queda repoblado en memoria.
    expect(await screen.findByText('refreshed-token')).toBeInTheDocument();
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('clears the session when the silent refresh fails', async () => {
    localStorage.setItem(
      'user',
      JSON.stringify({ id: 'user-3', username: 'staleuser', email: 'stale@example.com' })
    );
    mockRefresh.mockRejectedValue(new Error('expired'));

    render(
      <AuthProvider>
        <TestComponent />
      </AuthProvider>
    );

    // Tras fallar el refresh, la sesión se limpia.
    await waitFor(() => expect(screen.getByTestId('authenticated')).toHaveTextContent('no'));
    expect(screen.getByTestId('user')).toHaveTextContent('none');
    expect(localStorage.getItem('user')).toBeNull();
    expect(tokenStore.get()).toBeNull();
  });

  it('should throw error when useAuth is used outside provider', () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => {
      render(<TestComponent />);
    }).toThrow('useAuth must be used within an AuthProvider');

    consoleSpy.mockRestore();
  });
});
