import { afterEach, expect, it, vi } from 'vitest';
import React, { Suspense } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { lazyPage } from './lazyPage';

const reload = vi.fn();
const originalLocation = window.location;

function renderPage(Page: React.ComponentType) {
  return render(
    <Suspense fallback={<p>Cargando</p>}>
      <Page />
    </Suspense>
  );
}

function stubReload() {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...originalLocation, reload },
  });
}

afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
});

it('si el fragmento no carga, muestra el aviso y no recarga sola', async () => {
  stubReload();
  const Page = lazyPage(() =>
    Promise.reject(new Error('Failed to fetch dynamically imported module'))
  );
  renderPage(Page);
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Hay una versión nueva de la aplicación. Guarda tus cambios y recarga la página.'
  );
  expect(reload).not.toHaveBeenCalled();
});

it('el botón Recargar recarga una vez', async () => {
  stubReload();
  const Page = lazyPage(() =>
    Promise.reject(new Error('Failed to fetch dynamically imported module'))
  );
  renderPage(Page);
  fireEvent.click(await screen.findByRole('button', { name: 'Recargar' }));
  expect(reload).toHaveBeenCalledTimes(1);
});

it('si el fragmento carga, muestra la página', async () => {
  const Page = lazyPage(() => Promise.resolve({ default: () => <h1>Página real</h1> }));
  renderPage(Page);
  expect(await screen.findByRole('heading', { name: 'Página real' })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
