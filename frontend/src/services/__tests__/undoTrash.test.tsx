import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast, { Toaster } from 'react-hot-toast';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ToastLimit } from '../../components/ToastLimit';
import { noteService } from '../api';
import { undoTrash } from '../undoTrash';

vi.mock('../api', () => ({ noteService: { restoreNote: vi.fn() } }));

const pause = () => act(() => new Promise<void>(done => setTimeout(done, 20)));
let restored: () => void;

beforeEach(() => {
  vi.mocked(noteService.restoreNote).mockReturnValue(
    new Promise(done => {
      restored = () => done(undefined as never);
    })
  );
  render(
    <>
      <Toaster toastOptions={{ removeDelay: 0 }} />
      <ToastLimit />
    </>
  );
});
afterEach(() => act(() => toast.remove()));

it('dice que la nota ha vuelto', async () => {
  act(() => undoTrash(['x']));
  fireEvent.click(await screen.findByText('Deshacer'));
  await act(async () => restored());
  expect(await screen.findByText('Nota recuperada')).toBeInTheDocument();
});

it('si mientras vuelve una nota se tira otra, el "Deshacer" de la otra se queda', async () => {
  act(() => undoTrash(['x']));
  fireEvent.click(await screen.findByText('Deshacer'));
  await waitFor(() => expect(screen.queryByText('Deshacer')).toBeNull());
  act(() => undoTrash(['y', 'z']));
  await screen.findByText('Notas movidas a la papelera');
  await act(async () => restored());
  await pause();
  expect(screen.getByText('Deshacer')).toBeInTheDocument();
  expect(screen.queryByText('Nota recuperada')).toBeNull();
});
