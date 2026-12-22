import React from 'react';
import { render, fireEvent, act, screen } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { beforeEach, it, expect, vi } from 'vitest';
import Login from '../Login';
import { authService } from '../../services/auth';
vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ setToken: vi.fn(), setUser: vi.fn() }),
}));
vi.mock('../../services/auth', () => ({
  authService: { isAuthenticated: () => false, login: vi.fn(), register: vi.fn() },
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
it('L1 registro bloqueado y correo conservado al volver a entrar', async () => {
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
it('una contraseña que no cumple se avisa en el formulario y no se envía', () => {
  const { container } = render(
    <MemoryRouter initialEntries={['/login?mode=register']}>
      <Login />
    </MemoryRouter>
  );
  fireEvent.change(screen.getByLabelText('Contraseña', { selector: '.register input' }), {
    target: { value: 'corta' },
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
