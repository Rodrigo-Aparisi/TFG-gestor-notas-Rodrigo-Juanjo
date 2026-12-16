import { expect, it, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import Groups from '../Groups';
const mockExportAsPDF = vi.fn();
vi.mock('../../utils/exportHelpers', () => ({
  exportAsPDF: (...args: unknown[]) => mockExportAsPDF(...args),
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u' } }) }));
vi.mock('../../hooks/useUserGroups', () => ({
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
vi.mock('../../components/UserGroups/GroupNotesGrid', async () => {
  const { createElement } = await import('react');
  return {
    __esModule: true,
    default: (props: { handleExportNote: (format: string, id: string) => void }) =>
      createElement(
        'button',
        { onClick: () => props.handleExportNote('pdf', 'n') },
        'PDF de grupo'
      ),
  };
});
vi.mock('../../components/UserGroups/UserGroupSidebar', () => ({ default: () => null }));
vi.mock('../../components/UserGroups/CreateGroupNoteForm', () => ({ default: () => null }));
vi.mock('../../components/UserGroups/GroupOfMembersList', () => ({ default: () => null }));
vi.mock('../../components/UserGroups/GroupTabs', () => ({ default: () => null }));
it('el callback entregado por Groups al menú usa impresión segura', () => {
  render(<Groups />);
  fireEvent.click(screen.getByText('PDF de grupo'));
  expect(mockExportAsPDF).toHaveBeenCalledWith('<script>t</script>', 'contador = 0', {
    author: 'Autor',
    images: [],
  });
});
