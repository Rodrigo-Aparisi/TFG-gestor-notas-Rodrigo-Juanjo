import * as confirmDialogs from '../../utils/confirmDialog';
import React, { useState } from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, it, expect, vi } from 'vitest';
import { GroupOwnershipControls } from '../../components/UserGroups/GroupOwnershipControls';
import api from '../../services/api';
import { GroupMember } from '../../types';
import { openGroupMenu } from '../../components/__tests__/openMenu';
import { tokenStore } from '../../services/tokenStore';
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
  vi.spyOn(confirmDialogs, 'confirmDialog').mockResolvedValue(true);
});
it('G1 propietario cede y sale con contraseña', async () => {
  render(<View />);
  openGroupMenu('Salir del grupo');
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
  openGroupMenu('Salir del grupo');
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/user-groups/g/leave', {}));
  expect(confirmDialogs.confirmDialog).toHaveBeenCalledWith(
    expect.objectContaining({ message: '¿Quieres salir de este grupo?' })
  );
});

it.each(['grupo', 'sesión'])('no sale si cambia el %s antes de responder', async change => {
  let answer!: (value: boolean) => void;
  vi.mocked(confirmDialogs.confirmDialog).mockImplementation(
    () =>
      new Promise(resolve => {
        answer = resolve;
      })
  );
  const control = (groupId: string) => (
    <GroupOwnershipControls
      groupId={groupId}
      isOwner={false}
      members={members}
      target={null}
      onTarget={vi.fn()}
      afterChange={after}
    />
  );
  const view = render(control('g'));
  openGroupMenu('Salir del grupo');
  if (change === 'grupo') view.rerender(control('otro'));
  else act(() => tokenStore.clear());
  await act(async () => answer(true));
  expect(api.post).not.toHaveBeenCalled();
  expect(after).not.toHaveBeenCalled();
});
it('G1 propietario solo recibe el flujo de eliminar', () => {
  render(<View alone />);
  openGroupMenu('Salir del grupo');
  expect(screen.getByRole('dialog', { name: 'Eliminar grupo' })).toBeVisible();
});
it('G1 fallo conserva diálogo y limpia contraseña', async () => {
  vi.mocked(api.post).mockRejectedValue(new Error('fallo'));
  render(<View />);
  openGroupMenu('Salir del grupo');
  fireEvent.change(screen.getByLabelText('Contraseña actual'), { target: { value: 'Clave123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ceder y salir' }));
  await screen.findByRole('alert');
  expect(screen.getByLabelText('Contraseña actual')).toHaveValue('');
  expect(after).not.toHaveBeenCalled();
});
