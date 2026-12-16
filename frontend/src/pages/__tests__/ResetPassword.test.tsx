import { beforeEach, expect, it, vi } from 'vitest';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ResetPassword from '../ResetPassword';
import { captureResetToken, clearResetToken } from '../../services/resetToken';
const mockNavigate = vi.fn();
const mockPost =
  vi.fn<(url: string, body: { token: string }) => Promise<{ data: { valid: boolean } }>>();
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
beforeEach(() => {
  mockPost.mockReset();
  mockNavigate.mockClear();
  clearResetToken();
  window.history.replaceState(null, '', '/reset-password#token=sintetico');
  captureResetToken();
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
