import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import toast, { Toaster } from 'react-hot-toast';
import { afterEach, expect, it } from 'vitest';
import { ToastLimit } from '../ToastLimit';

afterEach(() => act(() => toast.remove()));

it('el aviso nuevo sustituye al anterior', async () => {
  render(
    <>
      <Toaster toastOptions={{ removeDelay: 0 }} />
      <ToastLimit />
    </>
  );
  act(() => void toast.error('No se pudo guardar'));
  expect(await screen.findByText('No se pudo guardar')).toBeInTheDocument();
  act(() => void toast.success('Nota guardada'));
  expect(await screen.findByText('Nota guardada')).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText('No se pudo guardar')).toBeNull());
  expect(screen.getByText('Nota guardada')).toBeInTheDocument();
});

it('un aviso que vuelve con su mismo id mientras se iba cuenta como el nuevo', async () => {
  render(
    <>
      <Toaster />
      <ToastLimit />
    </>
  );
  const moved = () => toast('Nota movida', { id: 'papelera' });
  const pause = () => act(() => new Promise<void>(done => setTimeout(done, 20)));
  act(() => void moved());
  await pause();
  // "Deshacer" quita el suyo y enseña otro; el primero aún está en la lista cuando se repite.
  act(() => {
    toast.dismiss('papelera');
    toast.success('Nota recuperada');
  });
  await pause();
  act(() => void moved());
  await waitFor(() => expect(screen.queryByText('Nota recuperada')).toBeNull(), { timeout: 2000 });
  expect(screen.getByText('Nota movida')).toBeInTheDocument();
});
