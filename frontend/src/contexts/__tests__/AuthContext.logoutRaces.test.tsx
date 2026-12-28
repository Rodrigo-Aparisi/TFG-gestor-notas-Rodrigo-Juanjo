import { closeSession } from '../../services/sessionLifecycle';
/**
 * Logout frente a refrescos en curso, con los servicios reales (auth.ts, api.ts, tokenStore)
 * y un transporte de axios simulado: sin red, cada petición se registra y se responde a mano.
 *
 * Revisión de Codex: un logout durante el refresh de arranque no llegaba a avisar al backend,
 * un refresh que terminaba después del logout podía reponer el token, y si el de arranque no
 * respondía la app se quedaba cargando tras un nuevo inicio de sesión.
 */

import React from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import { AuthProvider, useAuth } from '../AuthContext';
import PrivateRoute from '../../components/PrivateRoute';
import { useNotes } from '../../hooks/useNotes';
import { SessionGuard } from '../../App';
import Login from '../../pages/Login';
import { tokenStore } from '../../services/tokenStore';
import api from '../../services/api';
import { authEvents, SESSION_EXPIRED_EVENT } from '../../utils/authEvents';

type Transport = (config: InternalAxiosRequestConfig) => Promise<AxiosResponse>;

// react-router-dom simulado, con navigate estable.
const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const { createElement } = await import('react');
  return {
    Navigate: () => createElement('p', null, 'Redirigido a /login'),
    useNavigate: () => mockNavigate,
    useLocation: () => ({ pathname: '/notes', search: '', state: undefined }),
    Link: ({ to, children, ...rest }: { to: string; children?: React.ReactNode }) =>
      createElement('a', { href: to, ...rest }, children),
  };
});

// Todas las instancias (api.ts y auth.ts) se crean con este adaptador.
let mockTransport: Transport;
vi.mock('axios', async () => {
  const actual = await vi.importActual<typeof import('axios')>('axios');
  actual.default.defaults.adapter = (config: InternalAxiosRequestConfig) => mockTransport(config);
  return actual;
});

interface Deferred {
  promise: Promise<AxiosResponse>;
  resolve: (data: unknown) => void;
  reject: () => void;
}

let sent: InternalAxiosRequestConfig[];
let refreshReplies: Deferred[];
let logoutReplies: Deferred[];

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
          setUser({
            id: 'user-1',
            username: 'ana',
            email: 'ana@example.test',
            created_at: new Date(0),
            updated_at: new Date(0),
          });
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
    closeSession();
    sent = [];
    refreshReplies = [];
    logoutReplies = [];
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
    vi.useRealTimers();
  });

  it('revokes at once during the startup refresh, and a refresh after the deadline does not restore the session', async () => {
    vi.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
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
      vi.advanceTimersByTime(5000);
    });
    await act(async () => {
      refreshReplies[0].resolve({ token: 'late-token' });
    });

    expect(tokenStore.get()).toBeNull();
    expect(screen.getByTestId('token')).toHaveTextContent('none');
    expect(requestsTo('/auth/logout')).toHaveLength(1);
  });

  const Private = () => (
    <PrivateRoute>
      <p>Página protegida</p>
    </PrivateRoute>
  );
  const timeOut = () =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });

  it('keeps the session but shows nothing private while the startup refresh gets no answer', async () => {
    vi.useFakeTimers();
    renderWithSession(<Private />);
    await waitFor(() => expect(requestsTo('/auth/refresh')).toHaveLength(1));
    await timeOut();

    // Que tarde no dice que la sesión haya acabado, pero tampoco que siga viva.
    expect(screen.getByTestId('authenticated')).toHaveTextContent('yes');
    expect(localStorage.getItem('user')).not.toBeNull();
    expect(screen.getByText('Cargando...')).toBeInTheDocument();
    expect(screen.queryByText('Página protegida')).toBeNull();

    // Se vuelve a preguntar hasta que el servidor conteste.
    await timeOut();
    expect(requestsTo('/auth/refresh')).toHaveLength(3);
    await act(async () => refreshReplies[2].resolve({ token: 'at-last' }));
    expect(screen.getByText('Página protegida')).toBeInTheDocument();
    expect(tokenStore.get()).toBe('at-last');
  });

  it.each([
    ['comes back when the server renews the session', true],
    ['closes when the server refuses the session', false],
  ])('hides what is private when a refresh in use gets no answer, and %s', async (_end, alive) => {
    vi.useFakeTimers();
    const answer = mockTransport;
    mockTransport = async config => {
      if (config.url !== 'notes') return answer(config);
      sent.push(config);
      throw unauthorized(config);
    };
    const sessionExpired = vi.fn();
    authEvents.addEventListener(SESSION_EXPIRED_EVENT, sessionExpired);
    renderWithSession(<Private />);
    await waitFor(() => expect(refreshReplies).toHaveLength(1));
    await act(async () => refreshReplies[0].resolve({ token: 'boot-token' }));
    expect(screen.getByText('Página protegida')).toBeInTheDocument();

    const failed = api.get('notes').catch(error => error);
    await timeOut();
    expect(((await failed) as AxiosError).code).toBe(AxiosError.ERR_NETWORK);
    expect(localStorage.getItem('user')).not.toBeNull();
    expect(screen.queryByText('Página protegida')).toBeNull();
    expect(screen.getByText('Cargando...')).toBeInTheDocument();

    expect(refreshReplies).toHaveLength(3);
    await act(async () =>
      alive ? refreshReplies[2].resolve({ token: 'renewed' }) : refreshReplies[2].reject()
    );
    if (alive) expect(screen.getByText('Página protegida')).toBeInTheDocument();
    else expect(screen.getByText('Redirigido a /login')).toBeInTheDocument();
    expect(localStorage.getItem('user') !== null).toBe(alive);
    expect(sessionExpired).toHaveBeenCalledTimes(alive ? 0 : 1);
    authEvents.removeEventListener(SESSION_EXPIRED_EVENT, sessionExpired);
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
    const sessionExpired = vi.fn();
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

// Revisión de calidad de Codex (ronda 5): ni la limpieza ni la respuesta de un logout pueden
// afectar a una sesión cuyo login empieza mientras ese logout sigue en curso. (Un logout que
// empiece con las credenciales ya enviadas queda fuera: limitación aceptada.)
describe('a login made while a logout is still in flight', () => {
  const newUser = { id: 'user-2', username: 'bea', email: 'bea@example.test' };

  // La página de Login real: sus campos no tienen <label> asociada, se localizan por name.
  const submitLogin = async (user: ReturnType<typeof userEvent.setup>) => {
    const field = (name: string) => {
      const input = screen.getAllByDisplayValue('').find(el => el.getAttribute('name') === name);
      if (!input) throw new Error(`No se encontró el campo ${name}`);
      return input;
    };
    // El enlace a "Iniciar Sesión" del registro es ahora un <button> (lint, anchor-is-valid): el botón se busca
    // en el formulario de login, tomado antes de escribir (field solo encuentra campos vacíos).
    const email = field('email');
    const form = email.closest('form') as HTMLElement;
    await user.type(email, newUser.email);
    await user.type(field('password'), 'Clave1234');
    await user.click(within(form).getByRole('button', { name: 'Iniciar Sesión' }));
  };

  const app = (page?: React.ReactNode) => (
    <AuthProvider>
      <SessionGuard>
        <Probe />
        {page}
      </SessionGuard>
    </AuthProvider>
  );

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    closeSession();
    sent = [];
    refreshReplies = [];
    logoutReplies = [];
    // La sesión vieja arranca con token; luego su refresh falla (caducada). El logout queda
    // retenido hasta que el test lo suelta; el login responde con la sesión nueva.
    mockTransport = async config => {
      sent.push(config);
      if (config.url === '/auth/refresh') {
        if (requestsTo('/auth/refresh').length === 1) {
          return respond(config, { token: 'old-token' });
        }
        throw unauthorized(config);
      }
      if (config.url === '/auth/logout') {
        const reply = deferredReply(config);
        logoutReplies.push(reply);
        return reply.promise;
      }
      if (config.url === '/auth/login') {
        return respond(config, { token: 'login-token', user: newUser });
      }
      throw unauthorized(config);
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const expectNewSession = () => {
    expect(tokenStore.get()).toBe('login-token');
    expect(JSON.parse(localStorage.getItem('user') as string)).toMatchObject({ id: 'user-2' });
    expect(screen.getByTestId('authenticated')).toHaveTextContent('yes');
  };

  it.each([['the held logout response arrives'], ['the logout deadline passes']])(
    'session expired in Notes, new login, then %s: the new session survives',
    async ending => {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      localStorage.setItem(
        'user',
        JSON.stringify({ id: 'user-1', username: 'ana', email: 'ana@example.test' })
      );
      const { rerender } = render(app());
      await waitFor(() => expect(screen.getByTestId('token')).toHaveTextContent('old-token'));

      // Notas da 401 y el refresh falla: session-expired, SessionGuard llama a logout (POST
      // retenido) y lleva a /login; el interceptor ya borró el usuario guardado.
      rerender(app(<NotesProbe />));
      await waitFor(() => expect(logoutReplies).toHaveLength(1));
      expect(localStorage.getItem('user')).toBeNull();

      rerender(app(<Login />));
      await submitLogin(user);
      const loginsWhileLogoutPending = requestsTo('/auth/login').length;

      await act(async () => {
        if (ending === 'the held logout response arrives') {
          logoutReplies[0].resolve({ success: true });
        } else {
          vi.advanceTimersByTime(3000);
        }
      });
      await waitFor(() => expect(screen.getByTestId('token')).toHaveTextContent('login-token'));
      await act(async () => {
        vi.advanceTimersByTime(5000);
      });

      expectNewSession();
      // El login no envía credenciales mientras el logout sigue en curso.
      expect(loginsWhileLogoutPending).toBe(0);
    }
  );

  // Revisión de Codex (ronda 6): el login esperaba solo al logout pendiente al empezar; uno
  // registrado mientras esperaba no se esperaba y su limpieza borraba la sesión nueva.
  it('also waits for a second logout that starts while the login is already waiting', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    localStorage.setItem(
      'user',
      JSON.stringify({ id: 'user-1', username: 'ana', email: 'ana@example.test' })
    );
    const { rerender } = render(app());
    await waitFor(() => expect(screen.getByTestId('token')).toHaveTextContent('old-token'));

    // Logout A: Notas da 401, el refresh falla, SessionGuard cierra sesión (POST retenido).
    rerender(
      app(
        <>
          <NotesProbe />
          <Login />
        </>
      )
    );
    await waitFor(() => expect(logoutReplies).toHaveLength(1));

    await submitLogin(user); // espera al logout A

    // Logout B: otro 401 retrasado (Papelera) con refresh fallido, ya con el login esperando.
    await user.click(screen.getByRole('button', { name: 'Papelera' }));
    await waitFor(() => expect(logoutReplies).toHaveLength(2));

    await act(async () => {
      logoutReplies[0].resolve({ success: true });
    });
    const loginsWhileLogoutBPending = requestsTo('/auth/login').length;

    await act(async () => {
      logoutReplies[1].resolve({ success: true });
    });
    await waitFor(() => expect(screen.getByTestId('token')).toHaveTextContent('login-token'));
    await act(async () => {
      vi.advanceTimersByTime(5000);
    });

    expectNewSession();
    expect(loginsWhileLogoutBPending).toBe(0);
  });

  it('aborts a logout request that outlives the deadline, so its late response cannot reach a new login', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    localStorage.setItem(
      'user',
      JSON.stringify({ id: 'user-1', username: 'ana', email: 'ana@example.test' })
    );
    const { rerender } = render(app());
    await waitFor(() => expect(screen.getByTestId('token')).toHaveTextContent('old-token'));

    await user.click(screen.getByRole('button', { name: 'Salir' }));
    await act(async () => {
      vi.advanceTimersByTime(3000);
    });
    expect(screen.getByTestId('authenticated')).toHaveTextContent('no');
    const [oldLogout] = requestsTo('/auth/logout');
    // Cancelada de verdad: una respuesta posterior (con su Set-Cookie que borra la cookie del
    // refresh token) ya no llegaría a aplicarse.
    expect(oldLogout.signal?.aborted).toBe(true);

    rerender(app(<Login />));
    await submitLogin(user);
    await waitFor(() => expect(screen.getByTestId('token')).toHaveTextContent('login-token'));

    await act(async () => {
      logoutReplies[0].resolve({ success: true });
    });
    expectNewSession();
  });
});
