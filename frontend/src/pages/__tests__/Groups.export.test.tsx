import { expect, it, jest } from '@jest/globals';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import Groups from '../Groups';
const mockExportAsPDF = jest.fn();
jest.mock('../../utils/exportHelpers', () => ({
  exportAsPDF: (...args: unknown[]) => mockExportAsPDF(...args),
}));
jest.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));
jest.mock('../../hooks/useUserGroups', () => ({
  useUserGroups: () => ({
    userGroups: [{ id: 'g', name: 'Grupo', members: [] }],
    selectedGroup: { id: 'g', name: 'Grupo', members: [] },
    groupNotes: [
      {
        id: 'n',
        title: '<script>t</script>',
        content: 'contador = 0',
        images: [],
        created_by_username: 'Autor',
      },
    ],
    loading: false,
    newUserGroup: { name: '', description: '' },
    newNote: { title: '', content: '', images: [] },
    editingNote: {},
  }),
}));
jest.mock('../../components/UserGroups/GroupNotesGrid', () => ({
  __esModule: true,
  default: (props: { handleExportNote: (format: string, id: string) => void }) =>
    require('react').createElement(
      'button',
      { onClick: () => props.handleExportNote('pdf', 'n') },
      'PDF de grupo'
    ),
}));
jest.mock('../../components/UserGroups/UserGroupSidebar', () => () => null);
jest.mock('../../components/UserGroups/CreateGroupNoteForm', () => () => null);
jest.mock('../../components/UserGroups/GroupOfMembersList', () => () => null);
jest.mock('../../components/UserGroups/GroupTabs', () => () => null);
it('el callback entregado por Groups al menú usa impresión segura', () => {
  render(<Groups />);
  fireEvent.click(screen.getByText('PDF de grupo'));
  expect(mockExportAsPDF).toHaveBeenCalledWith('<script>t</script>', 'contador = 0', {
    author: 'Autor',
    images: [],
  });
});
