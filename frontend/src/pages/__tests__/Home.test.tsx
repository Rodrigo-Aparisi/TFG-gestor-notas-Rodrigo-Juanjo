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
import manifest from '../../../public/manifest.json';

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
it('"Comenzar ahora" lleva al registro, o a las notas si ya hay sesión', () => {
  render(<Home />);
  const start = screen.getByRole('button', { name: 'Comenzar a usar la aplicación' });
  fireEvent.click(start);
  expect(navigate).toHaveBeenLastCalledWith('/login?mode=register');
  localStorage.setItem('user', JSON.stringify({ id: 'u', username: 'Ana' }));
  try {
    fireEvent.click(start);
    expect(navigate).toHaveBeenLastCalledWith('/notes');
  } finally {
    localStorage.removeItem('user');
  }
});
it('con sesión, el final lleva a las notas en vez de pedir otra vez la cuenta', () => {
  localStorage.setItem('user', JSON.stringify({ id: 'u', username: 'Ana' }));
  try {
    render(<Home />);
    expect(screen.queryByRole('button', { name: 'Registrarse en la aplicación' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ir a mis notas' }));
    expect(navigate).toHaveBeenLastCalledWith('/notes');
  } finally {
    localStorage.removeItem('user');
  }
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

describe('portada y ficha de Olympus Scribe', () => {
  it('presenta a los autores con sus frases y sin estrellas', () => {
    const { container } = render(<Home />);
    expect(screen.getByRole('heading', { name: 'Quiénes la hacemos' })).toBeInTheDocument();
    const authors = [
      [
        'Juan José Muñoz',
        'Una herramienta perfecta para organizar mis ideas, proyectos, tareas y con la posibilidad de trabajar con compañeros.',
      ],
      [
        'Rodrigo Aparisi',
        'La mejor aplicación para mantener organizados todos mis proyectos. La interfaz es intuitiva y el sistema de recordatorios es excepcional.',
      ],
    ];
    for (const [name, quote] of authors) {
      const card = screen.getByText(name).closest('.testimonial-card');
      expect(card).toHaveTextContent(quote);
      expect(card).toHaveTextContent('Autor de Olympus Scribe');
    }
    expect(container.querySelector('.fa-star, .testimonial-rating')).toBeNull();
    expect(screen.queryByText('Lo que dicen nuestros usuarios')).not.toBeInTheDocument();
  });

  it('explica la privacidad y anima a registrarse sin inventar usuarios', () => {
    render(<Home />);
    expect(
      screen.getByText('Tus notas son privadas hasta que tú decides compartirlas')
    ).toBeInTheDocument();
    expect(screen.getByText('Crea tu cuenta y empieza a organizar tus notas')).toBeInTheDocument();
    expect(screen.queryByText(/miles de usuarios|solo tú puedes acceder/)).not.toBeInTheDocument();
  });

  it('Saber más desplaza a las características', async () => {
    const user = userEvent.setup();
    render(<Home />);
    const features = screen
      .getByRole('heading', { name: 'Características principales' })
      .closest('section')!;
    const contact = screen.getByRole('heading', { name: 'Contáctanos' }).closest('section')!;
    features.scrollIntoView = vi.fn();
    contact.scrollIntoView = vi.fn();
    await user.click(screen.getByRole('button', { name: 'Más información sobre la aplicación' }));
    expect(features.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth' });
    expect(contact.scrollIntoView).not.toHaveBeenCalled();
  });

  it('la ficha identifica Olympus Scribe', () => {
    expect(manifest.name).toBe('Olympus Scribe');
    expect(manifest.short_name).toBe('Olympus Scribe');
  });

  it('todos los iconos de la ficha existen en public', () => {
    const publicImages = import.meta.glob('../../../public/**/*.{svg,png,ico}', {
      query: '?url',
      import: 'default',
      eager: true,
    });
    expect(manifest.icons.length).toBeGreaterThan(0);
    for (const icon of manifest.icons) {
      expect(Object.keys(publicImages), icon.src).toContain(`../../../public${icon.src}`);
    }
  });
});
