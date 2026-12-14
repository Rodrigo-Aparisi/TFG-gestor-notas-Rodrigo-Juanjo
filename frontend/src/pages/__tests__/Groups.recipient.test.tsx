import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, jest } from '@jest/globals';
import Groups from '../Groups';
const mockAdd = jest.fn(async (_data: unknown) => true);
const mockClose = jest.fn();
jest.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'actor' } }) }));
jest.mock('../../hooks/useUserGroups', () => ({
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
jest.mock('../../components/UserGroups/AddMemberModal', () => ({
  __esModule: true,
  default: (props: { groupId?: string; onAddMember: (id: string) => void }) =>
    require('react').createElement(
      'button',
      { onClick: () => props.onAddMember('recipient') },
      'Confirmar ' + props.groupId
    ),
}));
jest.mock('../../components/UserGroups/GroupNotesGrid', () => () => null);
jest.mock('../../components/UserGroups/UserGroupSidebar', () => () => null);
jest.mock('../../components/UserGroups/CreateGroupNoteForm', () => () => null);
jest.mock('../../components/UserGroups/GroupOfMembersList', () => () => null);
jest.mock('../../components/UserGroups/GroupTabs', () => () => null);
beforeEach(() => {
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
