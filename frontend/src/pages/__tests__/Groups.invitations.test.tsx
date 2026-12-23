import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import Groups from '../Groups';
import { useAuth } from '../../contexts/AuthContext';
import { useUserGroups } from '../../hooks/useUserGroups';
import { useGroupInvitations } from '../../hooks/useGroupInvitations';
import GroupOfMembersList from '../../components/UserGroups/GroupOfMembersList';
import { invitationMessage } from '../../services/groupInvitations';
import { openGroupMenu } from '../../components/__tests__/openMenu';
vi.mock('../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useUserGroups', () => ({ useUserGroups: vi.fn() }));
vi.mock('../../hooks/useGroupInvitations', () => ({ useGroupInvitations: vi.fn() }));
vi.mock('../../components/Notes/SharedNotes', () => ({ default: () => null }));
const answer = vi.fn(),
  revoke = vi.fn();
const item = {
  id: 'i',
  group_id: 'g',
  group_name: 'Grupo',
  recipient_username: 'Bea',
  state: 'pendiente' as const,
  created_at: '2030-01-01',
  expires_at: '2030-01-08',
};
beforeEach(() => {
  answer.mockResolvedValue(undefined);
  revoke.mockResolvedValue(undefined);
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'actual' }, loading: false } as ReturnType<
    typeof useAuth
  >);
  vi.mocked(useUserGroups).mockReturnValue({
    userGroups: [],
    selectedGroup: null,
    groupNotes: [],
    loading: false,
    newUserGroup: { name: '', description: '' },
    drafts: { idOf: (id: string) => id },
    fetchUserGroups: vi.fn(),
    selectGroup: vi.fn(),
  } as unknown as ReturnType<typeof useUserGroups>);
  vi.mocked(useGroupInvitations).mockReturnValue({
    incoming: [item],
    managed: [item],
    busy: false,
    error: '',
    answer,
    revoke,
    reload: vi.fn(),
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});
it('Groups muestra aceptar y rechazar aunque no haya grupos', () => {
  render(
    <MemoryRouter>
      <Groups />
    </MemoryRouter>
  );
  fireEvent.click(screen.getByRole('button', { name: 'Aceptar invitación a Grupo' }));
  fireEvent.click(screen.getByRole('button', { name: 'Rechazar invitación a Grupo' }));
  expect(answer).toHaveBeenCalledWith('i', 'accept');
  expect(answer).toHaveBeenCalledWith('i', 'reject');
});
it('la lista muestra revocar solo al gestor', () => {
  const props = {
    members: [],
    currentUserId: 'actual',
    isOwnerOrAdmin: true,
    onRemoveMember: vi.fn(),
    onEditPermissions: vi.fn(),
    invitations: [item],
    onRevokeInvitation: revoke,
  };
  const view = render(<GroupOfMembersList {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Revocar invitación a Bea' }));
  expect(revoke).toHaveBeenCalledWith('i');
  view.rerender(<GroupOfMembersList {...props} isOwnerOrAdmin={false} />);
  expect(screen.queryByRole('button', { name: 'Revocar invitación a Bea' })).toBeNull();
  view.rerender(<GroupOfMembersList {...props} invitations={[]} />);
  expect(screen.queryByRole('region', { name: 'Invitaciones pendientes' })).toBeNull();
  // Si no se pudieron cargar, se dice en vez de esconder la sección.
  view.rerender(<GroupOfMembersList {...props} invitations={[]} invitationError="No cargaron" />);
  expect(screen.getByRole('alert')).toHaveTextContent('No cargaron');
});
it('identidad local antigua no habilita controles de gestor', () => {
  localStorage.setItem('user', JSON.stringify({ id: 'antiguo' }));
  const current = vi.mocked(useUserGroups)();
  vi.mocked(useUserGroups).mockReturnValue({
    ...current,
    userGroups: [{ id: 'g', name: 'Grupo', members: [] }],
    selectedGroup: {
      id: 'g',
      name: 'Grupo',
      owner_id: 'antiguo',
      members: [
        { id: 'm1', user_id: 'antiguo', username: 'Antes', role: 'owner' },
        { id: 'm2', user_id: 'actual', username: 'Ahora', role: 'member' },
      ],
    },
  } as unknown as ReturnType<typeof useUserGroups>);
  render(
    <MemoryRouter initialEntries={['/groups?group=g']}>
      <Groups />
    </MemoryRouter>
  );
  expect(screen.queryByRole('button', { name: 'Invitar miembro' })).toBeNull();
  openGroupMenu();
  expect(screen.queryByRole('menuitem', { name: 'Eliminar grupo' })).toBeNull();
  expect(useGroupInvitations).toHaveBeenCalledWith('actual', 'g', false, current.fetchUserGroups);
});
it('los cinco conflictos tienen mensajes españoles cerrados', () => {
  for (const [code, message] of Object.entries({
    INVITATION_PENDING: 'Ya hay una invitación pendiente',
    INVITATION_EXPIRED: 'La invitación ha vencido',
    INVITATION_REVOKED: 'La invitación fue revocada',
    INVITATION_ANSWERED: 'La invitación ya fue respondida',
    INVITATION_UNAUTHORIZED: 'El invitador ya no tiene autorización',
  })) {
    expect(invitationMessage({ isAxiosError: true, response: { data: { code } } })).toBe(message);
  }
  expect(invitationMessage(new Error('SEÑUELO'))).not.toContain('SEÑUELO');
});

it('la bandeja presenta INVITATION_PENDING sin copiar el mensaje del servidor', () => {
  vi.mocked(useGroupInvitations).mockReturnValue({
    incoming: [item],
    managed: [],
    busy: false,
    answer,
    revoke,
    reload: vi.fn(),
    error: invitationMessage({
      isAxiosError: true,
      response: { data: { code: 'INVITATION_PENDING', message: 'SEÑUELO_PRIVADO' } },
    }),
  });
  render(
    <MemoryRouter>
      <Groups />
    </MemoryRouter>
  );
  expect(screen.getByRole('alert').textContent).toBe('Ya hay una invitación pendiente');
  expect(screen.queryByText('SEÑUELO_PRIVADO')).toBeNull();
});

it('una invitación aceptada desaparece cuando ya no estás en el grupo', () => {
  const accepted = { ...item, state: 'aceptada' as const };
  const current = vi.mocked(useGroupInvitations)('u', undefined, false, vi.fn());
  vi.mocked(useGroupInvitations).mockReturnValue({ ...current, incoming: [accepted] });
  render(
    <MemoryRouter>
      <Groups />
    </MemoryRouter>
  );
  expect(screen.queryByRole('region', { name: 'Invitaciones recibidas' })).toBeNull();
});
