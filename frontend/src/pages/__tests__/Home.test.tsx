/**
 * Home page tests
 *
 * Regresión L-05: el formulario de contacto se enviaba sin X-Requested-With y la defensa
 * CSRF del backend (requireXRequestedWith) respondía 403 CSRF_HEADER_MISSING.
 */

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Home from '../Home';

// Jest 27 (react-scripts) no resuelve react-router-dom 7: mock virtual.
jest.mock('react-router-dom', () => ({ useNavigate: () => jest.fn() }), { virtual: true });

const originalFetch = window.fetch;
const mockFetch = jest.fn();

describe('Home contact form', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    mockFetch.mockResolvedValue({
      ok: true,
      headers: { get: () => 'application/json' },
      json: async () => ({ message: 'Mensaje enviado' }),
    });
    window.fetch = mockFetch as unknown as typeof window.fetch;
  });

  afterAll(() => {
    window.fetch = originalFetch;
  });

  it('posts the message with the X-Requested-With header the CSRF guard requires', async () => {
    const user = userEvent.setup();
    render(<Home />);

    await user.type(screen.getByLabelText('Nombre'), 'Ana');
    await user.type(screen.getByLabelText('Email'), 'ana@example.test');
    await user.type(screen.getByLabelText('Mensaje'), 'Hola');
    await user.click(screen.getByRole('button', { name: 'Enviar Mensaje' }));

    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1));
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toMatch(/\/contact$/);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual(expect.objectContaining({ 'X-Requested-With': 'XMLHttpRequest' }));
    expect(JSON.parse(init.body)).toEqual({
      name: 'Ana',
      email: 'ana@example.test',
      message: 'Hola',
    });
  });
});
