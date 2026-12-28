import React from 'react';
import { render, fireEvent, act, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import Login from '../Login';
import { authService } from '../../services/auth';
import { EntryError } from '../../services/entryError';
import { canUsePasskeys, passkeysOn } from '../../services/passkeySupport';
import { beginSession } from '../../services/sessionLifecycle';
const session = vi.hoisted(() => ({ setToken: vi.fn(), setUser: vi.fn() }));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => session }));
vi.mock('../../services/auth', () => ({
  authService: {
    isAuthenticated: () => false,
    login: vi.fn(),
    register: vi.fn(),
    enterWithPasskey: vi.fn(),
    finishSecondStep: vi.fn(),
  },
}));
vi.mock('../../services/passkeySupport', () => ({
  canUsePasskeys: vi.fn(() => false),
  passkeysOn: vi.fn(async () => true),
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(authService.login).mockReturnValue(new Promise(() => {}));
});
it('L1 bloquea el acceso mientras envía incluso ante doble submit', () => {
  const { container } = render(
    <MemoryRouter>
      <Login />
    </MemoryRouter>
  );
  const form = container.querySelector('.form-box.login form')!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(authService.login).toHaveBeenCalledOnce();
  expect(form.querySelector('button[type=submit]')).toBeDisabled();
});
it('H1 el enlace de registro selecciona el formulario', () => {
  const { container } = render(
    <MemoryRouter initialEntries={['/login?mode=register']}>
      <Login />
    </MemoryRouter>
  );
  expect(container.querySelector('.wrapper')).toHaveClass('active');
});
it('L1 registro bloqueado y correo conservado si después no se puede entrar', async () => {
  vi.mocked(authService.login).mockRejectedValue(new Error('Sin conexión'));
  let finish!: (v: Awaited<ReturnType<typeof authService.register>>) => void;
  vi.mocked(authService.register).mockImplementation(
    () =>
      new Promise(resolve => {
        finish = resolve;
      })
  );
  const { container } = render(
    <MemoryRouter>
      <Login />
    </MemoryRouter>
  );
  const form = container.querySelector('.form-box.register form')!;
  for (const [name, value] of Object.entries({
    username: 'Ana',
    email: 'ana@example.test',
    password: 'Clave1234',
  }))
    fireEvent.change(form.querySelector(`[name=${name}]`)!, { target: { value } });
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(authService.register).toHaveBeenCalledOnce();
  expect(form.querySelector('button[type=submit]')).toBeDisabled();
  await act(async () => {
    finish({ token: 't', user: { id: 'u', username: 'Ana', email: 'ana@example.test' } } as Awaited<
      ReturnType<typeof authService.register>
    >);
  });
  expect(container.querySelector('.form-box.login input[name=email]')).toHaveValue(
    'ana@example.test'
  );
  expect(screen.getByRole('status')).toHaveTextContent('Registro exitoso');
  expect(screen.queryByRole('alert')).toBeNull();
});

describe('entrar justo después de registrarse', () => {
  const ana = {
    token: 't',
    user: { id: 'u', username: 'Ana', email: 'ana@example.test' },
  } as Awaited<ReturnType<typeof authService.login>>;

  const register = () => {
    let created!: () => void;
    vi.mocked(authService.register).mockReturnValue(
      new Promise(resolve => {
        created = () => resolve(ana);
      })
    );
    const view = render(
      <MemoryRouter initialEntries={['/login?mode=register']}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/notes" element={<h1>Mis notas</h1>} />
        </Routes>
      </MemoryRouter>
    );
    const form = view.container.querySelector('.form-box.register form')!;
    for (const [name, value] of Object.entries({
      username: 'Ana',
      email: 'ana@example.test',
      password: 'Clave1234',
    }))
      fireEvent.change(form.querySelector(`[name=${name}]`)!, { target: { value } });
    fireEvent.submit(form);
    return { ...view, created: () => act(async () => created()) };
  };

  it('entra con los mismos datos, sin volver a pedirlos', async () => {
    vi.mocked(authService.login).mockResolvedValue(ana);
    const { created } = register();
    await created();
    expect(authService.login).toHaveBeenCalledExactlyOnceWith(
      { email: 'ana@example.test', password: 'Clave1234' },
      expect.any(AbortSignal)
    );
    expect(session.setToken).toHaveBeenCalledWith('t');
    expect(session.setUser).toHaveBeenCalledWith(ana.user);
    expect(screen.getByRole('heading', { name: 'Mis notas' })).toBeInTheDocument();
  });

  it('no entra si la persona ya se ha ido de la pantalla', async () => {
    const { created, unmount } = register();
    unmount();
    await created();
    expect(authService.login).not.toHaveBeenCalled();
  });

  it('irse durante la entrada automática la cancela', async () => {
    let entered!: () => void;
    vi.mocked(authService.login).mockReturnValue(
      new Promise(resolve => {
        entered = () => resolve(ana);
      })
    );
    vi.mocked(session.setToken).mockClear();
    vi.mocked(session.setUser).mockClear();
    const { created, unmount } = register();
    await created();
    const signal = vi.mocked(authService.login).mock.lastCall?.[1];
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => entered());
    expect(session.setToken).not.toHaveBeenCalled();
    expect(session.setUser).not.toHaveBeenCalled();
  });

  it('no pisa la sesión iniciada mientras tanto en otra pestaña', async () => {
    const { created } = register();
    beginSession();
    await created();
    expect(authService.login).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('Registro exitoso');
  });
});
it('anuncia el mensaje con el que se llega desde otra página', () => {
  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/login',
          state: { message: 'Contraseña actualizada. Inicia sesión de nuevo.' },
        },
      ]}
    >
      <Login />
    </MemoryRouter>
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    'Contraseña actualizada. Inicia sesión de nuevo.'
  );
});
it('anuncia el mensaje que llega cuando el acceso ya está en pantalla', () => {
  const LateMessage = () => {
    const navigate = useNavigate();
    const state = { message: 'Tu cuenta se ha eliminado.' };
    return <button onClick={() => navigate('/login', { replace: true, state })}>avisar</button>;
  };
  render(
    <MemoryRouter initialEntries={['/login']}>
      <Login />
      <LateMessage />
    </MemoryRouter>
  );
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.click(screen.getByText('avisar'));
  expect(screen.getByRole('status')).toHaveTextContent('Tu cuenta se ha eliminado.');
});

it('un fallo al entrar se dice una sola vez, dentro del formulario', async () => {
  vi.mocked(authService.login).mockRejectedValue(new Error('Email o contraseña incorrectos'));
  const { container } = render(
    <MemoryRouter>
      <Login />
    </MemoryRouter>
  );
  fireEvent.submit(container.querySelector('.form-box.login form')!);
  expect(await screen.findByRole('alert')).toHaveTextContent('Email o contraseña incorrectos');
  expect(toast.error).not.toHaveBeenCalled();
});
it.each([
  ['corta', 'corta'],
  ['que solo llega a 8 contando dobles los emojis', 'Ab1😀😀😀'],
])('una contraseña %s se avisa en el formulario y no se envía', (_name, password) => {
  const { container } = render(
    <MemoryRouter initialEntries={['/login?mode=register']}>
      <Login />
    </MemoryRouter>
  );
  fireEvent.change(screen.getByLabelText('Contraseña', { selector: '.register input' }), {
    target: { value: password },
  });
  fireEvent.submit(container.querySelector('.form-box.register form')!);
  expect(screen.getByRole('alert')).toHaveTextContent('La contraseña no cumple los requisitos');
  expect(authService.register).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
});
it('solo hay un formulario a la vista y sus campos tienen nombre', () => {
  render(
    <MemoryRouter>
      <Login />
    </MemoryRouter>
  );
  expect(screen.getByRole('textbox', { name: 'Email' })).toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: 'Usuario' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Regístrate' }));
  expect(screen.getByRole('textbox', { name: 'Usuario' })).toBeInTheDocument();
  expect(screen.getAllByRole('textbox', { name: 'Email' })).toHaveLength(1);
});

describe('entrar con passkey', () => {
  const ana = {
    token: 't',
    user: { id: 'u', username: 'Ana', email: 'ana@example.test' },
  } as Awaited<ReturnType<typeof authService.login>>;
  const label = { name: 'Entrar con passkey' };
  const show = () =>
    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/notes" element={<p>Notas</p>} />
        </Routes>
      </MemoryRouter>
    );
  beforeEach(() => {
    vi.mocked(canUsePasskeys).mockReturnValue(true);
    vi.mocked(passkeysOn).mockResolvedValue(true);
  });

  it('no aparece, ni se pregunta al servidor, donde no se puede usar', async () => {
    vi.mocked(canUsePasskeys).mockReturnValue(false);
    show();
    await act(async () => {});
    expect(screen.queryByRole('button', label)).toBeNull();
    expect(passkeysOn).not.toHaveBeenCalled();
  });

  it('no aparece si el servidor las tiene apagadas', async () => {
    vi.mocked(passkeysOn).mockResolvedValue(false);
    show();
    await act(async () => {});
    expect(screen.queryByRole('button', label)).toBeNull();
  });

  it('entra sin correo ni contraseña', async () => {
    vi.mocked(authService.enterWithPasskey).mockResolvedValue(ana);
    show();
    fireEvent.click(await screen.findByRole('button', label));
    expect(await screen.findByText('Notas')).toBeInTheDocument();
    expect(session.setToken).toHaveBeenCalledWith('t');
    expect(session.setUser).toHaveBeenCalledWith(ana.user);
    expect(authService.login).not.toHaveBeenCalled();
  });

  it('cancelarla no es un error, y un fallo sí se dice', async () => {
    vi.mocked(authService.enterWithPasskey)
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('No se ha podido entrar con la passkey'));
    show();
    const button = await screen.findByRole('button', label);
    fireEvent.click(button);
    expect(button).toBeDisabled();
    await act(async () => {});
    expect(button).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se ha podido entrar con la passkey'
    );
  });
});

describe('con el segundo paso encendido', () => {
  const ana = {
    token: 't',
    user: { id: 'u', username: 'Ana', email: 'ana@example.test' },
  } as Awaited<ReturnType<typeof authService.login>>;
  const askCode = async () => {
    vi.mocked(authService.login).mockRejectedValue(
      new EntryError('Hace falta el código', 'SECOND_STEP_REQUIRED', 'vale')
    );
    const { container } = render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );
    const form = container.querySelector('.form-box.login form')!;
    fireEvent.change(form.querySelector('[name=email]')!, {
      target: { value: 'ana@example.test' },
    });
    fireEvent.change(form.querySelector('[name=password]')!, { target: { value: 'Clave1234' } });
    fireEvent.submit(form);
    expect(await screen.findByRole('heading', { name: 'Segundo paso' })).toBeInTheDocument();
    return container;
  };
  const send = (label: string, code: string) => {
    fireEvent.change(screen.getByLabelText(label), { target: { value: code } });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
  };

  it('pide el código sin dar sesión, y con él entra', async () => {
    await askCode();
    expect(session.setToken).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    const field = screen.getByLabelText('Código de tu aplicación');
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute('inputmode', 'numeric');

    vi.mocked(authService.finishSecondStep).mockRejectedValueOnce(
      new EntryError('El código no es correcto', 'SECOND_STEP_WRONG')
    );
    send('Código de tu aplicación', '111111');
    expect(await screen.findByRole('alert')).toHaveTextContent('El código no es correcto');
    expect(field).toHaveValue('');

    vi.mocked(authService.finishSecondStep).mockResolvedValueOnce(ana);
    send('Código de tu aplicación', '222222');
    await vi.waitFor(() => expect(session.setToken).toHaveBeenCalledWith('t'));
    expect(authService.finishSecondStep).toHaveBeenLastCalledWith(
      'vale',
      '222222',
      expect.any(AbortSignal)
    );
  });

  it('el de rescate se escribe con el teclado de letras', async () => {
    await askCode();
    fireEvent.click(screen.getByRole('button', { name: 'Usar un código de rescate' }));
    expect(screen.getByLabelText('Código de rescate')).toHaveAttribute('inputmode', 'text');
    vi.mocked(authService.finishSecondStep).mockResolvedValueOnce(ana);
    send('Código de rescate', 'AAAA-BBBB-CCCC-DDDD');
    await vi.waitFor(() => expect(session.setToken).toHaveBeenCalledWith('t'));
  });

  it('Volver cancela el código que se estaba comprobando: no entra después', async () => {
    const container = await askCode();
    let finish!: (data: typeof ana) => void;
    vi.mocked(authService.finishSecondStep).mockReturnValueOnce(
      new Promise(resolve => {
        finish = resolve;
      })
    );
    send('Código de tu aplicación', '111111');
    await vi.waitFor(() => expect(authService.finishSecondStep).toHaveBeenCalled());
    const signal = vi.mocked(authService.finishSecondStep).mock.lastCall![2]!;
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    expect(signal.aborted).toBe(true);
    await act(async () => finish(ana));
    expect(session.setToken).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    // Y se puede volver a empezar
    fireEvent.submit(container.querySelector('.form-box.login form')!);
    expect(await screen.findByRole('heading', { name: 'Segundo paso' })).toBeInTheDocument();
  });

  it('si caduca, vuelve a la contraseña con el aviso y sin ella escrita', async () => {
    const container = await askCode();
    vi.mocked(authService.finishSecondStep).mockRejectedValueOnce(
      new EntryError('Ha pasado demasiado tiempo', 'SECOND_STEP_EXPIRED')
    );
    send('Código de tu aplicación', '111111');
    await vi.waitFor(() =>
      expect(container.querySelector('.form-box.login [name=password]')).toHaveValue('')
    );
    expect(container.querySelector('.form-box.login [name=email]')).toHaveValue('ana@example.test');
    expect(screen.getByRole('alert')).toHaveTextContent('Ha pasado demasiado tiempo');
  });
});
