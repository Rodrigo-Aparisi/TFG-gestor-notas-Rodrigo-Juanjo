/**
 * Logout frente a refrescos en curso, con los servicios reales (auth.ts, api.ts, tokenStore)
 * y un transporte de axios simulado: sin red, cada petición se registra y se responde a mano.
 *
 * Revisión de Codex: un logout durante el refresh de arranque no llegaba a avisar al backend,
 * un refresh que terminaba después del logout podía reponer el token, y si el de arranque no
 * respondía la app se quedaba cargando tras un nuevo inicio de sesión.
 */

import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { AuthProvider, useAuth } from '../AuthContext';
import PrivateRoute from '../../components/PrivateRoute';
import { useNotes } from '../../hooks/useNotes';
import { tokenStore } from '../../services/tokenStore';
import api from '../../services/api';
import { authEvents, SESSION_EXPIRED_EVENT } from '../../utils/authEvents';

type Transport = (config: InternalAxiosRequestConfig) => Promise<AxiosResponse>;

// Jest 27 (react-scripts) no resuelve react-router-dom 7: mock virtual, con navigate estable.
const mockNavigate = jest.fn();
jest.mock(
  'react-router-dom',
  () => ({
    Navigate: () => require('react').createElement('p', null, 'Redirigido a /login'),
    useNavigate: () => mockNavigate,
  }),
  { virtual: true }
);

// Todas las instancias (api.ts y auth.ts) se crean con este adaptador.
let mockTransport: Transport;
jest.mock('axios', () => {
  const axios = jest.requireActual('axios');
  axios.defaults.adapter = (config: InternalAxiosRequestConfig) => mockTransport(config);
  return axios;
});

interface Deferred {
  promise: Promise<AxiosResponse>;
  resolve: (data: unknown) => void;
  reject: () => void;
}

let sent: InternalAxiosRequestConfig[];
let refreshReplies: Deferred[];

const respond = (config: InternalAxiosRequestConfig, data: unknown = {}): AxiosResponse => ({
  data,
  status: 200,
  statusText: 'OK',
  headers: {},
  config,
});

const unauthorized = (config: InternalAxiosRequestConfig) =>
  new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', config, null, {
    ...respond(config),
    status: 401,
    statusText: 'Unauthorized',
  });

const deferredReply = (config: InternalAxiosRequestConfig): Deferred => {
  let resolve: (data: unknown) => void = () => undefined;
  let reject: () => void = () => undefined;
  const promise = new Promise<AxiosResponse>((done, fail) => {
    resolve = data => done(respond(config, data));
    reject = () => fail(unauthorized(config));
  });
  return { promise, resolve, reject };
};

const requestsTo = (url: string) => sent.filter(config => config.url === url);

const Probe: React.FC = () => {
  const { isAuthenticated, token, logout, setUser, setToken } = useAuth();
  return (
    <div>
      <span data-testid="authenticated">{isAuthenticated ? 'yes' : 'no'}</span>
      <span data-testid="token">{token || 'none'}</span>
      <button onClick={() => logout()}>Salir</button>
      <button
        onClick={() => {
          // Lo que hace Login.tsx tras un POST /auth/login correcto.
          setToken('login-token');
          setUser({ id: 'user-1', username: 'ana', email: 'ana@example.test' });
        }}
      >
        Entrar
      </button>
    </div>
  );
};

// Notas y Papelera: useNotes carga las notas al montar; la papelera, con el botón.
const NotesProbe: React.FC = () => {
  const { loadTrashNotes } = useNotes();
  return <button onClick={() => loadTrashNotes()}>Papelera</button>;
};

const renderWithSession = (children?: React.ReactNode) => {
  // Sesión previa: tras recargar, el marcador user existe y el access token aún no.
  localStorage.setItem(
    'user',
    JSON.stringify({ id: 'user-1', username: 'ana', email: 'ana@example.test' })
  );
  return render(
    <AuthProvider>
      <Probe />
      {children}
    </AuthProvider>
  );
};

describe('logout while a token refresh is in flight', () => {
  beforeEach(() => {
    localStorage.clear();
    tokenStore.clear();
    sent = [];
    refreshReplies = [];
    // Cada /auth/refresh queda pendiente hasta que el test lo resuelve; logout responde 200.
    mockTransport = async config => {
      sent.push(config);
      if (config.url === '/auth/refresh') {
        const reply = deferredReply(config);
        refreshReplies.push(reply);
        return reply.promise;
      }
      return respond(config, { success: true });
    };
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('revokes at once during the startup refresh, and a refresh after the deadline does not restore the session', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    renderWithSession();
    await waitFor(() => expect(requestsTo('/auth/refresh')).toHaveLength(1));

    await user.click(screen.getByRole('button', { name: 'Salir' }));

    // El POST sale ya, con la cookie (withCredentials) y la cabecera CSRF, sin access token.
    const logouts = requestsTo('/auth/logout');
    expect(logouts).toHaveLength(1);
    expect(logouts[0].method).toBe('post');
    expect(logouts[0].withCredentials).toBe(true);
    expect(logouts[0].headers['X-Requested-With']).toBe('XMLHttpRequest');
    expect(logouts[0].headers.Authorization).toBeUndefined();
    await waitFor(() => expect(screen.getByTestId('authenticated')).toHaveTextContent('no'));

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    await act(async () => {
      refreshReplies[0].resolve({ token: 'late-token' });
    });

    expect(tokenStore.get()).toBeNull();
    expect(screen.getByTestId('token')).toHaveTextContent('none');
    expect(requestsTo('/auth/logout')).toHaveLength(1);
  });

  it('sends the access token it has, and a 401 on logout does not start a refresh', async () => {
    mockTransport = async config => {
      sent.push(config);
      if (config.url === '/auth/refresh') return respond(config, { token: 'boot-token' });
      throw unauthorized(config);
    };
    const user = userEvent.setup();
    renderWithSession();
    await waitFor(() => expect(screen.getByTestId('token')).toHaveTextContent('boot-token'));

    await user.click(screen.getByRole('button', { name: 'Salir' }));

    await waitFor(() => expect(screen.getByTestId('authenticated')).toHaveTextContent('no'));
    const logouts = requestsTo('/auth/logout');
    expect(logouts).toHaveLength(1);
    expect(logouts[0].headers.Authorization).toBe('Bearer boot-token');
    expect(requestsTo('/auth/refresh')).toHaveLength(1); // solo el de arranque
  });

  it('a refresh started by the 401 interceptor that finishes after logout leaves no token', async () => {
    mockTransport = async config => {
      sent.push(config);
      if (config.url === '/auth/refresh') {
        // El de arranque responde ya; el del interceptor queda pendiente.
        if (requestsTo('/auth/refresh').length === 1) {
          return respond(config, { token: 'boot-token' });
        }
        const reply = deferredReply(config);
        refreshReplies.push(reply);
        return reply.promise;
      }
      if (config.url === 'notes') throw unauthorized(config);
      return respond(config, { success: true });
    };
    const sessionExpired = jest.fn();
    authEvents.addEventListener(SESSION_EXPIRED_EVENT, sessionExpired);
    const user = userEvent.setup();
    renderWithSession();
    await waitFor(() => expect(screen.getByTestId('token')).toHaveTextContent('boot-token'));

    const notes = api.get('notes').catch(error => error);
    await waitFor(() => expect(refreshReplies).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Salir' }));
    await waitFor(() => expect(screen.getByTestId('authenticated')).toHaveTextContent('no'));

    await act(async () => {
      refreshReplies[0].resolve({ token: 'interceptor-token' });
      await notes;
    });

    expect(tokenStore.get()).toBeNull();
    expect(screen.getByTestId('token')).toHaveTextContent('none');
    expect(requestsTo('notes')).toHaveLength(1); // no se reintenta con la sesión cerrada
    expect(sessionExpired).not.toHaveBeenCalled(); // ni se avisa de una sesión caducada
    authEvents.removeEventListener(SESSION_EXPIRED_EVENT, sessionExpired);
  });

  it('after a startup refresh that never answers, logout and a new login reach the protected page', async () => {
    const user = userEvent.setup();
    renderWithSession(
      <PrivateRoute>
        <p>Página protegida</p>
      </PrivateRoute>
    );
    await waitFor(() => expect(refreshReplies).toHaveLength(1));
    expect(screen.getByText('Cargando...')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Salir' }));
    expect(await screen.findByText('Redirigido a /login')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(screen.getByText('Página protegida')).toBeInTheDocument();

    // Si el refresh viejo falla ahora, no cierra la sesión nueva.
    await act(async () => {
      refreshReplies[0].reject();
    });
    expect(screen.getByText('Página protegida')).toBeInTheDocument();
    expect(tokenStore.get()).toBe('login-token');
    expect(localStorage.getItem('user')).not.toBeNull();
  });

  // Revisión de Codex (ronda 4): el interceptor rechazaba con el 401 original y los cargadores
  // de useNotes lo tomaban por sesión caducada: borraban la sesión NUEVA y llevaban a /login.
  it.each([
    ['Notes', 'notes'],
    ['Trash', 'notes/trash'],
  ])(
    'the %s loader keeps a new login when an interceptor refresh of the old session finishes',
    async (_loader, failingUrl) => {
      mockTransport = async config => {
        sent.push(config);
        if (config.url === '/auth/refresh') {
          // El de arranque responde ya; el del interceptor queda pendiente.
          if (requestsTo('/auth/refresh').length === 1) {
            return respond(config, { token: 'old-token' });
          }
          const reply = deferredReply(config);
          refreshReplies.push(reply);
          return reply.promise;
        }
        if (config.url === failingUrl) throw unauthorized(config);
        if (config.url === 'notes') return respond(config, { notes: [] });
        return respond(config, { success: true });
      };
      const user = userEvent.setup();
      const { rerender } = renderWithSession();
      await waitFor(() => expect(screen.getByTestId('token')).toHaveTextContent('old-token'));

      // La sesión vieja carga notas o papelera: 401 y refresh del interceptor en curso.
      rerender(
        <AuthProvider>
          <Probe />
          <NotesProbe />
        </AuthProvider>
      );
      if (failingUrl === 'notes/trash') {
        await user.click(screen.getByRole('button', { name: 'Papelera' }));
      }
      await waitFor(() => expect(refreshReplies).toHaveLength(1));

      await user.click(screen.getByRole('button', { name: 'Salir' }));
      await waitFor(() => expect(screen.getByTestId('authenticated')).toHaveTextContent('no'));
      await user.click(screen.getByRole('button', { name: 'Entrar' }));
      expect(tokenStore.get()).toBe('login-token');

      // El refresh viejo termina bien, ya con la sesión nueva.
      await act(async () => {
        refreshReplies[0].resolve({ token: 'stale-token' });
        await new Promise(resolve => setTimeout(resolve, 0));
      });

      expect(tokenStore.get()).toBe('login-token');
      expect(localStorage.getItem('user')).not.toBeNull();
      expect(screen.getByTestId('authenticated')).toHaveTextContent('yes');
      expect(mockNavigate).not.toHaveBeenCalled();
    }
  );
});
