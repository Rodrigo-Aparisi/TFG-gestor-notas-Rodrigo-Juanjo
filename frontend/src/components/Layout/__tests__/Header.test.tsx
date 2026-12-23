/** La cabecera que ve quien no ha entrado. Con sesión está Navigation. */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Header from '../Header';

const show = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Header />
    </MemoryRouter>
  );

it('ofrece entrar, menos en la propia página de entrar', () => {
  const { unmount } = show('/');
  expect(screen.getByRole('button', { name: 'Iniciar Sesión' })).toBeInTheDocument();
  unmount();
  show('/login');
  expect(screen.queryByRole('button', { name: 'Iniciar Sesión' })).toBeNull();
});
