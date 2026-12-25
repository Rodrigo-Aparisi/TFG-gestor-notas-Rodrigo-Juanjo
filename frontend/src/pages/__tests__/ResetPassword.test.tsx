import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ResetPassword from '../ResetPassword';
import { passkeysOn } from '../../services/passkeySupport';
import { captureResetToken, clearResetToken, getResetToken } from '../../services/resetToken';
const mockNavigate = vi.fn();
const mockPost =
  vi.fn<
    (
      url: string,
      body: { token: string; newPassword?: string }
    ) => Promise<{ data: { valid?: boolean; message?: string; reloginRequired?: boolean } }>
  >();
const mockClose = vi.fn();
vi.mock('../../services/sessionLifecycle', () => ({ closeSession: () => mockClose() }));
vi.mock('react-router-dom', async () => {
  const { createElement, Fragment } = await import('react');
  return {
    MemoryRouter: ({ children }: { children: React.ReactNode }) =>
      createElement(Fragment, null, children),
    Link: ({ children, to }: { children: React.ReactNode; to: string }) =>
      createElement('a', { href: to }, children),
    useNavigate: () => mockNavigate,
    useParams: () => ({}),
  };
});
vi.mock('../../services/api', () => ({
  __esModule: true,
  default: {
    post: (...args: Parameters<typeof mockPost>) => mockPost(...args),
  },
}));
vi.mock('../../services/passkeySupport', () => ({ passkeysOn: vi.fn(async () => false) }));
beforeEach(() => {
  mockPost.mockReset();
  mockClose.mockImplementation(() => undefined);
  mockNavigate.mockImplementation(() => undefined);
  mockPost.mockResolvedValue({ data: { valid: true } });

  mockNavigate.mockClear();
  clearResetToken();
  window.history.replaceState(null, '', '/reset-password#token=sintetico');
  captureResetToken();
});
it.each(['carga', 'fallo'])('mantiene un encabezado principal durante %s', async state => {
  if (state === 'carga') mockPost.mockReturnValue(new Promise(() => {}));
  else mockPost.mockRejectedValue({ response: { status: 503 } });
  mount();
  if (state === 'fallo') await screen.findByRole('alert');
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
});

it('valida por cuerpo y muestra formulario', async () => {
  mockPost.mockResolvedValue({ data: { valid: true } });
  render(
    <MemoryRouter>
      <ResetPassword />
    </MemoryRouter>
  );
  await screen.findByText('Crear nueva contraseña');
  expect(mockPost).toHaveBeenCalledWith('/password/validate-token', { token: 'sintetico' });
  expect(window.location.hash).toBe('');
});
it.each([429, 503])('distingue fallo %s del enlace inválido', async status => {
  mockPost.mockRejectedValue({ response: { status } });
  render(
    <MemoryRouter>
      <ResetPassword />
    </MemoryRouter>
  );
  await waitFor(() => expect(screen.queryByText('Verificando enlace...')).toBeNull());
  expect(screen.queryByText('Enlace inválido')).toBeNull();
  expect(screen.getByRole('button', { name: 'Reintentar' })).not.toBeNull();
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});
function mount() {
  render(
    <MemoryRouter>
      <ResetPassword />
    </MemoryRouter>
  );
}
function submit(password = 'Nueva123') {
  fireEvent.change(screen.getByPlaceholderText('Ingresa tu nueva contraseña'), {
    target: { value: password },
  });
  fireEvent.change(screen.getByPlaceholderText('Confirma tu nueva contraseña'), {
    target: { value: password },
  });
  fireEvent.submit(screen.getByRole('button', { name: 'Actualizar contraseña' }).closest('form')!);
}
it('validación 400 elimina la credencial y muestra enlace inválido', async () => {
  mockPost.mockRejectedValue({ response: { status: 400, data: { code: 'RESET_INVALID' } } });
  mount();
  await screen.findByText('Enlace inválido');
  expect(getResetToken()).toBe('');
});
it.each<[number, string]>([
  [400, 'Enlace inválido'],
  [429, 'Demasiados intentos. Espera antes de reintentar.'],
  [503, 'No se pudo restablecer la contraseña. Inténtalo de nuevo.'],
])('confirmación %s ofrece su estado específico', async (status, message) => {
  mount();
  await screen.findByText('Crear nueva contraseña');
  mockPost.mockRejectedValue({
    response: {
      status,
      data: { code: status === 400 ? 'RESET_INVALID' : undefined, error: { message: 'objeto' } },
    },
  });
  submit();
  await screen.findByText(message);
  expect(screen.queryByText('[object Object]')).toBeNull();
  expect(mockClose).not.toHaveBeenCalled();
  expect(getResetToken()).toBe(status === 400 ? '' : 'sintetico');
});
it('confirmación 400 sin RESET_INVALID conserva el token y el formulario', async () => {
  mount();
  await screen.findByText('Crear nueva contraseña');
  mockPost.mockRejectedValue({ response: { status: 400, data: { error: 'texto del servidor' } } });
  await act(async () => {
    submit();
  });
  expect(getResetToken()).toBe('sintetico');
  expect(screen.getByText('Crear nueva contraseña')).not.toBeNull();
  expect(
    screen.getByRole('button', { name: 'Actualizar contraseña' }).closest('form')
  ).not.toBeNull();
  expect(
    screen.getByText(
      'La contraseña debe tener al menos 8 caracteres e incluir una mayúscula, una minúscula y un número.'
    )
  ).not.toBeNull();
  expect(screen.queryByText('texto del servidor')).toBeNull();
  expect(mockClose).not.toHaveBeenCalled();
});
it('enseña los mismos requisitos que al crear la cuenta mientras se escribe', async () => {
  mount();
  const field = await screen.findByLabelText('Nueva contraseña');
  expect(screen.queryByText('Requisitos de seguridad:')).toBeNull();
  fireEvent.change(field, { target: { value: 'nueva' } });
  expect(screen.getByText('Requisitos de seguridad:')).toBeInTheDocument();
  fireEvent.change(field, { target: { value: 'Nueva123' } });
  expect(screen.getByText('Contraseña válida')).toBeInTheDocument();
});
it('avisa si la contraseña nueva es la de siempre y deja probar otra', async () => {
  mount();
  await screen.findByText('Crear nueva contraseña');
  mockPost.mockRejectedValue({ response: { status: 400, data: { code: 'PASSWORD_UNCHANGED' } } });
  submit();
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'La contraseña nueva debe ser distinta de la actual.'
  );
  expect(screen.getByRole('button', { name: 'Actualizar contraseña' })).toBeEnabled();
  expect(getResetToken()).toBe('sintetico');
});
it.each([
  [
    'sin mayúscula ni número',
    'abcdefgh',
    'La contraseña debe incluir al menos una letra mayúscula',
  ],
  ['corta con emojis', 'Ab1😀😀😀', 'La contraseña debe tener al menos 8 caracteres'],
])('rechaza una contraseña %s antes de enviar el POST', async (_name, password, message) => {
  mount();
  await screen.findByText('Crear nueva contraseña');
  mockPost.mockClear();
  await act(async () => {
    submit(password);
  });
  expect(mockPost).not.toHaveBeenCalled();
  expect(screen.getByText(message)).not.toBeNull();
  expect(getResetToken()).toBe('sintetico');
  expect(mockClose).not.toHaveBeenCalled();
});
it('reintentar validación temporal conserva el token y recupera el formulario', async () => {
  mockPost.mockRejectedValueOnce({ response: { status: 503 } });
  mount();
  fireEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));
  await screen.findByText('Crear nueva contraseña');
  expect(mockPost).toHaveBeenLastCalledWith('/password/validate-token', { token: 'sintetico' });
});
it('éxito cierra sesión, borra el token y exige login sin emitir otra sesión', async () => {
  mount();
  await screen.findByText('Crear nueva contraseña');
  mockPost.mockResolvedValue({
    data: { message: 'Contraseña actualizada correctamente', reloginRequired: true },
  });
  await act(async () => {
    submit();
  });
  expect(mockClose).toHaveBeenCalledTimes(1);
  expect(getResetToken()).toBe('');
  expect(mockPost).toHaveBeenLastCalledWith('/password/reset', {
    token: 'sintetico',
    newPassword: 'Nueva123',
  });
  expect(mockNavigate).toHaveBeenCalledWith('/login', {
    replace: true,
    state: { message: 'Contraseña actualizada. Inicia sesión de nuevo.' },
  });
  expect(mockPost.mock.calls.filter(([url]) => url === '/auth/logout')).toHaveLength(0);
});

it.each([true, false])('avisa de que se quitan las passkeys solo si existen: %s', async on => {
  vi.mocked(passkeysOn).mockResolvedValue(on);
  mount();
  await screen.findByLabelText('Nueva contraseña');
  await act(async () => {});
  expect(screen.queryAllByText(/se quitarán las passkeys/)).toHaveLength(on ? 1 : 0);
});
