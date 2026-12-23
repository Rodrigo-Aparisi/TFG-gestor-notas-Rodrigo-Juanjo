import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import GroupOfMembersList from '../GroupOfMembersList';
import { GroupMember } from '../../../types';
it('G4 rol fallido mantiene el anterior', async () => {
  const change = vi.fn().mockResolvedValue(false);
  render(
    <GroupOfMembersList
      members={
        [
          { id: 'a', user_id: 'a', username: 'Ana', role: 'owner' },
          { id: 'b', user_id: 'b', username: 'Bea', role: 'member' },
        ] as GroupMember[]
      }
      currentUserId="a"
      isOwnerOrAdmin
      onRemoveMember={vi.fn()}
      onEditPermissions={change}
    />
  );
  fireEvent.click(screen.getByText('Editar Permisos'));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'admin' } });
  await waitFor(() => expect(change).toHaveBeenCalledWith('b', 'admin'));
  expect(screen.getByText('Miembro')).toBeVisible();
});
