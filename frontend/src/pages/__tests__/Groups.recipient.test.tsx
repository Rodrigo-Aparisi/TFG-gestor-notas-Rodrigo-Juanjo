import { useAuth } from '../../contexts/AuthContext';
import { useGroupInvitations } from '../../hooks/useGroupInvitations';
vi.mock('../../hooks/useGroupInvitations', () => ({ useGroupInvitations: vi.fn() }));
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import Groups from '../Groups';
import { useLocation } from 'react-router-dom';
vi.mock('react-router-dom', () => ({ useLocation: vi.fn() }));
const mockAdd = vi.fn<(_data: unknown) => Promise<boolean>>();
const mockClose = vi.fn();
vi.mock('../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../hooks/useUserGroups', () => ({
  useUserGroups: () => ({
    userGroups: [],
    selectedGroup: { id: 'g', name: 'Sintético', members: [] },
    groupNotes: [],
    loading: false,
    newUserGroup: { name: '', description: '' },
    newNote: { title: '', content: '', images: [] },
    editingNote: {},
    showAddMemberModal: true,
    addGroupMember: (data: unknown) => mockAdd(data),
    setShowAddMemberModal: (value: boolean) => mockClose(value),
  }),
}));
vi.mock('../../components/UserGroups/AddMemberModal', async () => {
  const { createElement } = await import('react');
  return {
    __esModule: true,
    default: (props: { groupId?: string; onAddMember: (id: string) => void }) =>
      createElement(
        'button',
        { onClick: () => props.onAddMember('recipient') },
        'Confirmar ' + props.groupId
      ),
  };
});
vi.mock('../../components/UserGroups/GroupNotesGrid', () => ({ default: () => null }));
vi.mock('../../components/UserGroups/UserGroupSidebar', () => ({ default: () => null }));
vi.mock('../../components/UserGroups/CreateGroupNoteForm', () => ({ default: () => null }));
vi.mock('../../components/UserGroups/GroupOfMembersList', () => ({ default: () => null }));
vi.mock('../../components/UserGroups/GroupTabs', () => ({ default: () => null }));
beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'actor' } } as ReturnType<typeof useAuth>);
  vi.mocked(useGroupInvitations).mockReturnValue({
    incoming: [],
    managed: [],
    busy: false,
    error: '',
    answer: vi.fn().mockResolvedValue(undefined),
    revoke: vi.fn().mockResolvedValue(undefined),
    reload: vi.fn(),
  });

  vi.mocked(useLocation).mockReturnValue({
    pathname: '/groups',
    search: '',
    hash: '',
    state: null,
    key: 'test',
  });
  mockAdd.mockReset().mockResolvedValue(true);
  mockClose.mockClear();
});
it('Groups pasa ámbito y recipientUserId y espera éxito antes de cerrar', async () => {
  render(<Groups />);
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar g' }));
  await waitFor(() =>
    expect(mockAdd).toHaveBeenCalledWith({ groupId: 'g', recipientUserId: 'recipient' })
  );
  expect(mockClose).toHaveBeenCalledWith(false);
});
