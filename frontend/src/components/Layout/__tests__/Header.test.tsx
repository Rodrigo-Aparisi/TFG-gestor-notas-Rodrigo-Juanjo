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

// react-router-dom simulado.
const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const { createElement } = await import('react');
  return {
    useNavigate: () => mockNavigate,
    Link: ({ to, children, ...rest }: { to: string; children?: React.ReactNode }) =>
      createElement('a', { href: to, ...rest }, children),
  };
});

const mockLogout = vi.fn();
vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', username: 'ana_prueba', email: 'ana@example.test' },
    isAuthenticated: true,
    logout: mockLogout,
  }),
}));

// La ventana de la semana pide los recordatorios al abrirse
vi.mock('../../../services/api', () => ({
  calendarService: { getReminders: vi.fn().mockResolvedValue({ reminders: [] }) },
}));

it('abre la vista semanal dentro de una sola caja', async () => {
  const { container } = render(<Header />);

  await userEvent.click(screen.getByRole('button', { name: 'Vista semanal' }));

  expect(await screen.findByRole('heading', { name: 'Vista Semanal' })).toBeInTheDocument();
  expect(container.querySelectorAll('.week-view-popup-container')).toHaveLength(1);
});

describe('Header logout', () => {
  beforeEach(() => {
    mockNavigate.mockReset();
    mockLogout.mockReset();
  });

  it('navigates to /login only after logout has finished', async () => {
    let finishLogout: () => void = () => {};
    mockLogout.mockReturnValue(
      new Promise<void>(resolve => {
        finishLogout = resolve;
      })
    );
    const user = userEvent.setup();
    render(<Header />);

    await user.click(screen.getByRole('menuitem', { name: 'Cerrar Sesión' }));

    expect(mockLogout).toHaveBeenCalledTimes(1);
    expect(mockNavigate).not.toHaveBeenCalled();

    await act(async () => {
      finishLogout();
    });
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/login'));
  });
});
