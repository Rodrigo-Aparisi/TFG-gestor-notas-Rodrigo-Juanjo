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

// Jest 27 (react-scripts) no resuelve react-router-dom 7: mock virtual.
const mockNavigate = jest.fn();
jest.mock(
  'react-router-dom',
  () => ({
    useNavigate: () => mockNavigate,
    Link: ({ to, children, ...rest }: { to: string; children?: unknown }) =>
      require('react').createElement('a', { href: to, ...rest }, children),
  }),
  { virtual: true }
);

const mockLogout = jest.fn();
jest.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'user-1', username: 'ana_prueba', email: 'ana@example.test' },
    isAuthenticated: true,
    logout: mockLogout,
  }),
}));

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
