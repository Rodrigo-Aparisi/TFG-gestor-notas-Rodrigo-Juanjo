/**
 * Header tests
 *
 * "Cerrar Sesión" espera a que logout (que avisa al backend) termine antes de ir a /login:
 * si navegara antes, Login vería aún la sesión y redirigiría de vuelta a /notes.
 */

import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Header from '../Header';
import { draftStore } from '../../../services/draftStore';

// react-router-dom simulado.
const mockNavigate = vi.fn();
let mockPath = '/notes';
vi.mock('react-router-dom', async () => {
  const { createElement } = await import('react');
  return {
    useNavigate: () => mockNavigate,
    useLocation: () => ({ pathname: mockPath }),
    Link: ({ to, children, ...rest }: { to: string; children?: React.ReactNode }) =>
      createElement('a', { href: to, ...rest }, children),
  };
});

const mockLogout = vi.fn();
let mockIsAuthenticated = true;
vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', username: 'ana_prueba', email: 'ana@example.test' },
    isAuthenticated: mockIsAuthenticated,
    logout: mockLogout,
  }),
}));

// La ventana de la semana pide los recordatorios al abrirse
vi.mock('../../../services/api', () => ({
  calendarService: { getReminders: vi.fn().mockResolvedValue({ reminders: [] }) },
}));

it('abre la vista semanal dentro de una sola caja', async () => {
  const { baseElement } = render(<Header />);

  await userEvent.click(screen.getByRole('button', { name: 'Vista semanal' }));

  expect(await screen.findByRole('heading', { name: 'Vista Semanal' })).toBeInTheDocument();
  expect(baseElement.querySelectorAll('.week-view-popup-container')).toHaveLength(1);
});

describe('Header: dónde estás', () => {
  afterEach(() => {
    mockPath = '/notes';
    mockIsAuthenticated = true;
  });

  it.each([
    ['/notes', 'Ir a notas'],
    ['/trash', 'Ir a notas'],
    ['/groups', 'Ir a grupos'],
    ['/reminders', 'Ir a recordatorios'],
  ])('en %s marca solo «%s»', (path, name) => {
    mockPath = path;
    const { container } = render(<Header />);

    const marked = container.querySelectorAll('[aria-current="page"]');
    expect(marked).toHaveLength(1);
    expect(marked[0]).toBe(screen.getByRole('button', { name }));
  });

  it('sin sesión ofrece entrar, menos en la propia página de entrar', () => {
    mockIsAuthenticated = false;
    mockPath = '/';
    const { unmount } = render(<Header />);
    expect(screen.getByRole('button', { name: 'Iniciar Sesión' })).toBeInTheDocument();
    unmount();

    mockPath = '/login';
    render(<Header />);
    expect(screen.queryByRole('button', { name: 'Iniciar Sesión' })).toBeNull();
  });
});

describe('Header logout', () => {
  beforeEach(() => {
    mockNavigate.mockReset();
    mockLogout.mockReset();
  });

  it('navigates to /login only after logout has finished', async () => {
    let finishLogout: () => void = () => {};
    mockLogout.mockReturnValue(
      new Promise<boolean>(resolve => {
        finishLogout = () => resolve(true);
      })
    );
    const user = userEvent.setup();
    render(<Header />);

    await user.click(screen.getByRole('button', { name: 'Menú de usuario' }));
    await user.click(screen.getByRole('menuitem', { name: 'Cerrar Sesión' }));

    expect(mockLogout).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();

    await act(async () => {
      finishLogout();
    });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/login'));
  });

  it('cancelar no navega aunque el guardado deje de estar pendiente', async () => {
    let answer!: (closed: boolean) => void;
    mockLogout.mockReturnValue(
      new Promise<boolean>(resolve => {
        answer = resolve;
      })
    );
    render(<Header />);
    await userEvent.click(screen.getByRole('button', { name: 'Menú de usuario' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Cerrar Sesión' }));
    await act(async () => {
      draftStore.clear();
      answer(false);
    });
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});

it('Escape cierra el menú del móvil aunque el foco siga en su botón', async () => {
  render(<Header />);
  const toggle = screen.getByRole('button', { name: 'Abrir menú' });
  toggle.focus();
  await userEvent.keyboard('{Enter}');
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await userEvent.keyboard('{Escape}');
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(toggle).toHaveFocus();
});
