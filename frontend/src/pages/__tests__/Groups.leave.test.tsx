import React, { useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, it, expect, vi } from 'vitest';
import { GroupOwnershipControls } from '../../components/UserGroups/GroupOwnershipControls';
import api from '../../services/api';
import { GroupMember } from '../../types';
vi.mock('../../services/api', () => ({ default: { post: vi.fn(), delete: vi.fn() } }));
const after = vi.fn();
const members = [
  { user_id: 'a', username: 'Ana', role: 'owner' },
  { user_id: 'b', username: 'Bea', role: 'member' },
] as GroupMember[];
function View({ owner = true, alone = false }) {
  const [target, onTarget] = useState<string | null>(null);
  return (
    <GroupOwnershipControls
      groupId="g"
      isOwner={owner}
      members={alone ? members.slice(0, 1) : members}
      target={target}
      onTarget={onTarget}
      afterChange={after}
    />
  );
}
beforeEach(() => {
  vi.mocked(api.post).mockResolvedValue({});
  after.mockResolvedValue(undefined);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
it('G1 propietario cede y sale con contraseña', async () => {
  render(<View />);
  fireEvent.click(screen.getByRole('button', { name: 'Salir del grupo' }));
  fireEvent.change(screen.getByLabelText('Contraseña actual'), { target: { value: 'Clave123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ceder y salir' }));
  await waitFor(() =>
    expect(api.post).toHaveBeenCalledWith('/user-groups/g/leave', {
      successorId: 'b',
      password: 'Clave123',
    })
  );
  expect(after).toHaveBeenCalledOnce();
  expect(screen.queryByDisplayValue('Clave123')).toBeNull();
});
it('G1 miembro sale con mensaje propio y sin contraseña', async () => {
  render(<View owner={false} />);
  fireEvent.click(screen.getByRole('button', { name: 'Salir del grupo' }));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/user-groups/g/leave', {}));
  expect(window.confirm).toHaveBeenCalledWith('¿Quieres salir de este grupo?');
});
it('G1 propietario solo recibe el flujo de eliminar', () => {
  render(<View alone />);
  fireEvent.click(screen.getByRole('button', { name: 'Salir del grupo' }));
  expect(screen.getByRole('dialog', { name: 'Eliminar grupo' })).toBeVisible();
});
it('G1 fallo conserva diálogo y limpia contraseña', async () => {
  vi.mocked(api.post).mockRejectedValue(new Error('fallo'));
  render(<View />);
  fireEvent.click(screen.getByRole('button', { name: 'Salir del grupo' }));
  fireEvent.change(screen.getByLabelText('Contraseña actual'), { target: { value: 'Clave123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ceder y salir' }));
  await screen.findByRole('alert');
  expect(screen.getByLabelText('Contraseña actual')).toHaveValue('');
  expect(after).not.toHaveBeenCalled();
});
