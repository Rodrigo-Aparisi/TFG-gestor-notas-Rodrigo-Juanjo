import { beforeEach, expect, it, jest } from '@jest/globals';
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ResetPassword from '../ResetPassword';
import { captureResetToken, clearResetToken } from '../../services/resetToken';
const mockNavigate = jest.fn();
const mockPost = jest.fn<Promise<{ data: { valid: boolean } }>, [string, { token: string }]>();
jest.mock(
  'react-router-dom',
  () => ({
    MemoryRouter: ({ children }: { children: React.ReactNode }) =>
      require('react').createElement(require('react').Fragment, null, children),
    Link: ({ children, to }: { children: React.ReactNode; to: string }) =>
      require('react').createElement('a', { href: to }, children),
    useNavigate: () => mockNavigate,
    useParams: () => ({}),
  }),
  { virtual: true }
);
jest.mock('../../services/api', () => ({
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
