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
