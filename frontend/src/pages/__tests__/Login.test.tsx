import React from 'react';
import { render, fireEvent, act, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, it, expect, vi } from 'vitest';
import Login from '../Login';
import { authService } from '../../services/auth';
vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ setToken: vi.fn(), setUser: vi.fn() }),
}));
vi.mock('../../services/auth', () => ({
  authService: { isAuthenticated: () => false, login: vi.fn(), register: vi.fn() },
}));
beforeEach(() => {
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
