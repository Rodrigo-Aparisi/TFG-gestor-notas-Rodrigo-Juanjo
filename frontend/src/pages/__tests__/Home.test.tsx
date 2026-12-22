/**
 * Home page tests
 *
 * Regresión L-05: el formulario de contacto se enviaba sin X-Requested-With y la defensa
 * CSRF del backend (requireXRequestedWith) respondía 403 CSRF_HEADER_MISSING.
 */

import React from 'react';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Home from '../Home';
import { NO_CONNECTION } from '../../utils/errorMessages';

// react-router-dom simulado.
const navigate = vi.fn();
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));

const originalFetch = window.fetch;
const mockFetch = vi.fn();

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

  const answer = (status: number, data: unknown, type = 'application/json') => ({
    ok: status < 400,
    status,
    headers: { get: () => type },
    json: async () => data,
  });

  const send = () => {
    fireEvent.change(screen.getByLabelText('Nombre'), {
      target: { value: 'Ana' },
    });
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'ana@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Mensaje'), {
      target: { value: 'Hola' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar Mensaje' }));
  };

  it.each([
    [
      'demasiados envíos',
      answer(429, {
        error: {
          message: 'Demasiadas solicitudes. Inténtalo más tarde.',
          code: 'RATE_LIMITED',
        },
      }),
      'Demasiadas solicitudes. Inténtalo más tarde.',
    ],
    [
      'un campo mal',
      answer(400, {
        error: { message: 'Validación fallida', code: 'VALIDATION_ERROR' },
        errors: [{ field: 'message', message: 'El mensaje es demasiado largo' }],
      }),
      'El mensaje es demasiado largo.',
    ],
    [
      'una respuesta que no es de la web',
      answer(502, null, 'text/html'),
      'No se pudo enviar el mensaje. Inténtalo de nuevo en unos minutos.',
    ],
  ])('dice el motivo con %s', async (_case, response, text) => {
    mockFetch.mockResolvedValue(response);
    render(<Home />);
    send();
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
  });

  it('dice que no hay conexión si la petición no sale', async () => {
    mockFetch.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<Home />);
    send();
    expect(await screen.findByRole('alert')).toHaveTextContent(NO_CONNECTION);
  });

  it('el aviso del segundo envío no se borra con el reloj del primero', async () => {
    vi.useFakeTimers();
    try {
      mockFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      render(<Home />);
      await act(async () => send());
      act(() => {
        vi.advanceTimersByTime(4000);
      });
      await act(async () => send());
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(screen.getByRole('alert')).toHaveTextContent('¡Mensaje enviado correctamente!');
    } finally {
      vi.useRealTimers();
    }
  });
});

it('H1 registrarse enlaza al registro', () => {
  render(<Home />);
  fireEvent.click(screen.getByRole('button', { name: 'Registrarse en la aplicación' }));
  expect(navigate).toHaveBeenCalledWith('/login?mode=register');
});
it('H1 carrusel reanuda al salir el ratón', () => {
  vi.useFakeTimers();
  try {
    const { container } = render(<Home />);
    const card = container.querySelector('.testimonial-card')!;
    fireEvent.mouseEnter(card);
    fireEvent.mouseLeave(card);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(container.querySelectorAll('.testimonial-card')[1]).toHaveClass('active');
  } finally {
    vi.useRealTimers();
  }
});
