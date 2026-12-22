import * as confirmDialogs from '../../utils/confirmDialog';
import React from 'react';
import toast from 'react-hot-toast';
import { act, render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import NotePermissions from '../Notes/NotePermissions';
import { NotePermission } from '../../services/api';
import { tokenStore } from '../../services/tokenStore';
const row: NotePermission = {
  recipientUserId: 'u',
  username: 'Reader',
  canEdit: false,
  includeImages: false,
};
const mockList = vi.fn(
  async (_id: string, _signal?: AbortSignal): Promise<{ permissions: NotePermission[] }> => ({
    permissions: [],
  })
);
const mockSet = vi.fn(async (_n: string, _u: string, _p: unknown) => ({}));
const mockRevoke = vi.fn(async (_n: string, _u: string) => {});
vi.mock('../../services/api', () => ({
  noteService: {
    listNotePermissions: (n: string, s?: AbortSignal) => mockList(n, s),
    setNotePermission: (n: string, u: string, p: unknown) => mockSet(n, u, p),
    revokeNotePermission: (n: string, u: string) => mockRevoke(n, u),
  },
}));
beforeEach(() => {
  mockList.mockReset().mockResolvedValue({ permissions: [row] });
  mockSet.mockReset().mockResolvedValue({});
  mockRevoke.mockReset().mockResolvedValue(undefined);
  vi.spyOn(confirmDialogs, 'confirmDialog').mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
async function show() {
  render(<NotePermissions noteId="n" revision={0} />);
  await screen.findByText('Reader');
}
it('muestra la lista y los dos permisos efectivos', async () => {
  await show();
  expect((screen.getByLabelText('Permitir edición a Reader') as HTMLInputElement).checked).toBe(
    false
  );
  expect((screen.getByLabelText('Compartir imágenes con Reader') as HTMLInputElement).checked).toBe(
    false
  );
  expect(screen.queryByText(/example.test/)).toBeNull();
});
it('cambia cada permiso por id y vuelve a leerlo', async () => {
  await show();
  await act(async () => {
    fireEvent.click(screen.getByLabelText('Permitir edición a Reader'));
  });
  expect(mockSet).toHaveBeenLastCalledWith('n', 'u', { canEdit: true });
  await screen.findByText('Reader');
  await act(async () => {
    fireEvent.click(screen.getByLabelText('Compartir imágenes con Reader'));
  });
  expect(mockSet).toHaveBeenLastCalledWith('n', 'u', { includeImages: true });
  expect(mockList.mock.calls.length).toBeGreaterThanOrEqual(3);
});
it('cancelar revocación no muta', async () => {
  await show();
  vi.mocked(confirmDialogs.confirmDialog).mockResolvedValue(false);
  fireEvent.click(screen.getByRole('button', { name: 'Revocar acceso de Reader' }));
  expect(mockRevoke).not.toHaveBeenCalled();
  expect(screen.getByText('Reader')).toBeTruthy();
});
it('confirmar revocación elimina el destinatario tras éxito', async () => {
  await show();
  mockList.mockResolvedValue({ permissions: [] });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Revocar acceso de Reader' }));
  });
  expect(mockRevoke).toHaveBeenCalledWith('n', 'u');
  await screen.findByText('Sin destinatarios');
});

it.each(['nota', 'sesión', 'desmontaje'])(
  'una confirmación pendiente no revoca después de cambiar %s',
  async change => {
    let answer!: (value: boolean) => void;
    vi.mocked(confirmDialogs.confirmDialog).mockImplementation(
      () =>
        new Promise(resolve => {
          answer = resolve;
        })
    );
    const view = render(<NotePermissions noteId="n" revision={0} />);
    await screen.findByText('Reader');
    fireEvent.click(screen.getByRole('button', { name: 'Revocar acceso de Reader' }));
    expect(mockRevoke).not.toHaveBeenCalled();
    if (change === 'nota') view.rerender(<NotePermissions noteId="otra" revision={0} />);
    else if (change === 'sesión') act(() => tokenStore.clear());
    else view.unmount();
    await act(async () => answer(true));
    expect(mockRevoke).not.toHaveBeenCalled();
  }
);
it('un error conserva la lista y permite reintentar', async () => {
  await show();
  mockSet.mockRejectedValueOnce(new Error('señuelo privado'));
  await act(async () => {
    fireEvent.click(screen.getByLabelText('Permitir edición a Reader'));
  });
  expect(screen.getByRole('alert').textContent).toBe('No se pudieron cambiar los permisos.');
  expect(screen.getByText('Reader')).toBeTruthy();
  expect((screen.getByLabelText('Permitir edición a Reader') as HTMLInputElement).disabled).toBe(
    false
  );
});
it('cambiar de nota aborta y descarta la respuesta anterior; desmontar también aborta', async () => {
  let finish!: (r: { permissions: NotePermission[] }) => void;
  mockList.mockImplementationOnce(
    () =>
      new Promise(resolve => {
        finish = resolve;
      })
  );
  const view = render(<NotePermissions noteId="n" revision={0} />);
  view.rerender(<NotePermissions noteId="otra" revision={0} />);
  await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2));
  expect(mockList.mock.calls[0][1]?.aborted).toBe(true);
  await act(async () => {
    finish({ permissions: [{ ...row, username: 'Antigua' }] });
  });
  expect(screen.queryByText('Antigua')).toBeNull();
  view.unmount();
  expect(mockList.mock.calls[1][1]?.aborted).toBe(true);
});
const limited = {
  response: {
    status: 429,
    data: { error: { message: 'Demasiadas solicitudes. Espera un minuto.', code: 'LIMIT' } },
  },
};
it('al fallar un cambio dice la razón que da el servidor', async () => {
  await show();
  mockSet.mockRejectedValue(limited);
  fireEvent.click(screen.getByLabelText('Permitir edición a Reader'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Espera un minuto');
});
it('confirma el cambio de permisos y la retirada del acceso', async () => {
  const success = vi.spyOn(toast, 'success').mockReturnValue('');
  await show();
  await act(async () => {
    fireEvent.click(screen.getByLabelText('Permitir edición a Reader'));
  });
  expect(success).toHaveBeenLastCalledWith('Permisos de Reader actualizados');
  await screen.findByText('Reader');
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Revocar acceso de Reader' }));
  });
  expect(success).toHaveBeenLastCalledWith('Reader ya no tiene acceso a la nota');
});
