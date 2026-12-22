import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, it, expect, vi } from 'vitest';
import { GroupOwnershipControls } from '../GroupOwnershipControls';
import GroupOfMembersList from '../GroupOfMembersList';
import { groupOwnership, ownershipMessage } from '../../../services/groupOwnership';
import { GroupMember } from '../../../types';
import { openGroupMenu } from '../../__tests__/openMenu';
vi.mock('../../../services/groupOwnership', () => ({
  groupOwnership: { transfer: vi.fn(), remove: vi.fn() },
  ownershipMessage: vi.fn(),
}));
const changed = vi.fn(),
  choose = vi.fn();
const members = [
  { id: 'm1', user_id: 'a', username: 'Ana', role: 'owner' },
  { id: 'm2', user_id: 'b', username: 'Bea', role: 'member' },
] as GroupMember[];
beforeEach(() => {
  vi.mocked(groupOwnership.transfer).mockResolvedValue(undefined);
  vi.mocked(groupOwnership.remove).mockResolvedValue(undefined);
  vi.mocked(ownershipMessage).mockReturnValue('Contraseña incorrecta');
  changed.mockResolvedValue(undefined);
  choose.mockImplementation(() => {});
});
function View({ owner = true }: { owner?: boolean }) {
  const [target, setTarget] = useState<string | null>(null);
  return (
    <GroupOwnershipControls
      groupId="g"
      isOwner={owner}
      members={members}
      target={target}
      onTarget={setTarget}
      afterChange={changed}
    />
  );
}
const fill = () =>
  fireEvent.change(screen.getByLabelText('Contraseña actual'), {
    target: { value: 'Clave-B13-1A' },
  });
it('Escape cierra la ventana de propiedad y devuelve el foco al menú', () => {
  render(<View />);
  openGroupMenu('Transferir propiedad');
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: 'Más acciones del grupo' })).toHaveFocus();
  expect(groupOwnership.transfer).not.toHaveBeenCalled();
});
it('transfiere con miembro y contraseña y recarga autoridad', async () => {
  render(<View />);
  openGroupMenu('Transferir propiedad');
  fill();
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar transferencia' }));
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
  expect(groupOwnership.transfer).toHaveBeenCalledWith('g', 'b', 'Clave-B13-1A');
});
it('contraseña incorrecta mantiene el diálogo sin cambiar roles', async () => {
  vi.mocked(groupOwnership.transfer).mockRejectedValue({
    response: { data: { error: { code: 'REAUTH_FAILED' } } },
  });
  render(<View />);
  openGroupMenu('Transferir propiedad');
  fill();
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar transferencia' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Contraseña incorrecta');
  expect(changed).not.toHaveBeenCalled();
});
it('sin confirmación no borra el contenido de otros miembros', () => {
  render(<View />);
  openGroupMenu('Eliminar grupo');
  fill();
  expect(screen.getByRole('button', { name: 'Confirmar eliminación del grupo' })).toBeDisabled();
  expect(groupOwnership.remove).not.toHaveBeenCalled();
});
it('borra con confirmación y contraseña', async () => {
  render(<View />);
  openGroupMenu('Eliminar grupo');
  fill();
  fireEvent.click(
    screen.getByLabelText('Confirmo que se elimina el contenido de todos los miembros')
  );
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar eliminación del grupo' }));
  await waitFor(() => expect(groupOwnership.remove).toHaveBeenCalledWith('g', 'Clave-B13-1A'));
  expect(changed).toHaveBeenCalledOnce();
});
it('admin no ve controles reservados al propietario', () => {
  render(<View owner={false} />);
  openGroupMenu();
  expect(screen.getByRole('menuitem', { name: 'Salir del grupo' })).toBeVisible();
  expect(screen.queryByText('Transferir propiedad')).not.toBeInTheDocument();
  expect(screen.queryByText('Eliminar grupo')).not.toBeInTheDocument();
});
it('la lista permite elegir un miembro activo para transferir', () => {
  render(
    <GroupOfMembersList
      members={members}
      currentUserId="a"
      isOwnerOrAdmin
      onRemoveMember={choose}
      onEditPermissions={choose}
      onTransferOwnership={choose}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Transferir a Bea' }));
  expect(choose).toHaveBeenCalledWith('b');
});
it('desmontar impide aplicar una transferencia tardía a otro grupo', async () => {
  let finish: () => void = () => {};
  vi.mocked(groupOwnership.transfer).mockImplementation(
    () =>
      new Promise<void>(resolve => {
        finish = resolve;
      })
  );
  const view = render(<View />);
  openGroupMenu('Transferir propiedad');
  fill();
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar transferencia' }));
  view.unmount();
  finish();
  await Promise.resolve();
  expect(changed).not.toHaveBeenCalled();
});
it.each([
  ['Transferir propiedad', 'Confirmar transferencia', 'El grupo pertenece ahora a Bea'],
  ['Eliminar grupo', 'Confirmar eliminación del grupo', 'Grupo eliminado'],
])('%s confirma que se ha hecho', async (open, confirm, message) => {
  const success = vi.spyOn(toast, 'success').mockReturnValue('');
  render(<View />);
  openGroupMenu(open);
  fill();
  const box = screen.queryByLabelText('Confirmo que se elimina el contenido de todos los miembros');
  if (box) fireEvent.click(box);
  fireEvent.click(screen.getByRole('button', { name: confirm }));
  await waitFor(() => expect(success).toHaveBeenCalledWith(message));
  success.mockRestore();
});
