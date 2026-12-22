import React from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, it, expect, vi } from 'vitest';
import { AccountDeletion } from '../AccountDeletion';
import { accountService } from '../../services/accountService';
vi.mock('../../services/accountService', () => ({
  accountService: { previewDeletion: vi.fn(), deleteUserAccount: vi.fn() },
}));
const deleted = vi.fn();
beforeEach(() => {
  vi.mocked(accountService.previewDeletion).mockResolvedValue({ pendingGroups: [] });
  vi.mocked(accountService.deleteUserAccount).mockResolvedValue({
    message: 'Cuenta eliminada correctamente',
  });
  deleted.mockResolvedValue(undefined);
});
async function preview() {
  fireEvent.change(screen.getByLabelText('Contraseña actual para la baja'), {
    target: { value: 'Clave-B13-1A' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Revisar baja de cuenta' }));
  await waitFor(() => expect(accountService.previewDeletion).toHaveBeenCalledOnce());
}
const confirm = () =>
  fireEvent.change(screen.getByLabelText('Escribe ELIMINAR'), { target: { value: 'ELIMINAR' } });
it('lista grupos propios con enlace y política de contribuciones', async () => {
  vi.mocked(accountService.previewDeletion).mockResolvedValue({
    pendingGroups: [{ id: 'g', name: 'Equipo', actions: ['transferir', 'eliminar'] }],
  });
  render(<AccountDeletion userId="u" onDeleted={deleted} />);
  await preview();
  expect(await screen.findByRole('link', { name: 'Transferir o eliminar Equipo' })).toHaveAttribute(
    'href',
    '/groups?group=g'
  );
  expect(screen.getByText(/Cuenta eliminada/)).toBeVisible();
  expect(accountService.deleteUserAccount).not.toHaveBeenCalled();
});
it('contraseña incorrecta no muestra acciones ajenas ni borra', async () => {
  vi.mocked(accountService.previewDeletion).mockRejectedValue({
    isAxiosError: true,
    response: { data: { error: { code: 'REAUTH_FAILED' } } },
  });
  render(<AccountDeletion userId="u" onDeleted={deleted} />);
  await preview();
  expect(await screen.findByRole('alert')).toHaveTextContent('Contraseña incorrecta');
  expect(accountService.deleteUserAccount).not.toHaveBeenCalled();
});
it('exige confirmación explícita después de revisar', async () => {
  render(<AccountDeletion userId="u" onDeleted={deleted} />);
  await preview();
  expect(await screen.findByRole('button', { name: 'Confirmar baja de cuenta' })).toBeDisabled();
});
it('borra y espera cierre antes de dar por terminado el flujo', async () => {
  let finish: () => void = () => {};
  deleted.mockImplementation(
    () =>
      new Promise<void>(resolve => {
        finish = resolve;
      })
  );
  render(<AccountDeletion userId="u" onDeleted={deleted} />);
  await preview();
  await screen.findByLabelText('Escribe ELIMINAR');
  confirm();
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar baja de cuenta' }));
  await waitFor(() => expect(deleted).toHaveBeenCalledOnce());
  expect(screen.getByRole('button', { name: 'Confirmar baja de cuenta' })).toBeDisabled();
  expect(accountService.deleteUserAccount).toHaveBeenCalledWith('u', 'Clave-B13-1A');
  await act(async () => {
    finish();
  });
});
it('una propiedad adquirida tras preview vuelve a mostrar acciones sin cerrar sesión', async () => {
  vi.mocked(accountService.deleteUserAccount).mockRejectedValue({
    isAxiosError: true,
    response: {
      status: 409,
      data: {
        code: 'OWNED_GROUPS_PENDING',
        pendingGroups: [{ id: 'g', name: 'Nuevo', actions: ['transferir', 'eliminar'] }],
      },
    },
  });
  render(<AccountDeletion userId="u" onDeleted={deleted} />);
  await preview();
  await screen.findByLabelText('Escribe ELIMINAR');
  confirm();
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar baja de cuenta' }));
  expect(await screen.findByRole('link', { name: 'Transferir o eliminar Nuevo' })).toBeVisible();
  expect(deleted).not.toHaveBeenCalled();
});
it('cambiar contraseña obliga a revisar otra vez', async () => {
  render(<AccountDeletion userId="u" onDeleted={deleted} />);
  await preview();
  await screen.findByLabelText('Escribe ELIMINAR');
  fireEvent.change(screen.getByLabelText('Contraseña actual para la baja'), {
    target: { value: 'otra' },
  });
  expect(
    screen.queryByRole('button', { name: 'Confirmar baja de cuenta' })
  ).not.toBeInTheDocument();
});
it('desmontar descarta preview tardío de otra identidad', async () => {
  let finish: (value: { pendingGroups: [] }) => void = () => {};
  vi.mocked(accountService.previewDeletion).mockImplementation(
    () =>
      new Promise(resolve => {
        finish = resolve;
      })
  );
  const view = render(<AccountDeletion userId="u" onDeleted={deleted} />);
  await preview();
  view.unmount();
  finish({ pendingGroups: [] });
  await Promise.resolve();
  expect(deleted).not.toHaveBeenCalled();
});
it('dice que ELIMINAR va en mayúsculas', async () => {
  render(<AccountDeletion userId="u" onDeleted={deleted} />);
  await preview();
  expect(await screen.findByLabelText('Escribe ELIMINAR')).toHaveAccessibleDescription(
    'En mayúsculas, tal como aparece aquí.'
  );
});
