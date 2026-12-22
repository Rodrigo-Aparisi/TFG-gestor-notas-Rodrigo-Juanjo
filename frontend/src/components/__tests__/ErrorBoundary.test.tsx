import React from 'react';
import { render, screen } from '@testing-library/react';
import ErrorBoundary from '../ErrorBoundary';

it('mantiene la pantalla cuando no hay un fallo', () => {
  render(
    <ErrorBoundary>
      <p>Notas</p>
    </ErrorBoundary>
  );
  expect(screen.getByText('Notas')).toBeInTheDocument();
});

it('un fallo de pintado ofrece recargar sin revelar el texto del error', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  function Broken(): React.ReactNode {
    throw new Error('TEXTO_PRIVADO');
  }
  try {
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>
    );
    expect(screen.getByRole('alert')).toHaveTextContent('No se pudo mostrar la página');
    expect(screen.getByRole('button', { name: 'Recargar' })).toBeInTheDocument();
    expect(screen.queryByText(/TEXTO_PRIVADO/)).toBeNull();
  } finally {
    log.mockRestore();
  }
});
