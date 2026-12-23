import { useAuth } from '../../contexts/AuthContext';
import { useGroupInvitations } from '../../hooks/useGroupInvitations';
vi.mock('../../hooks/useGroupInvitations', () => ({ useGroupInvitations: vi.fn() }));
import { beforeEach, expect, it, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import Groups from '../Groups';
import { MemoryRouter } from 'react-router-dom';
const mockExportAsPDF = vi.fn();
let mockUnsaved: Record<string, string> = {};
vi.mock('../../utils/exportHelpers', () => ({
  cancelPrint: vi.fn(),
  exportAsPDF: (...args: unknown[]) => mockExportAsPDF(...args),
}));
vi.mock('../../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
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
    selectGroup: vi.fn(),
    newUserGroup: { name: '', description: '' },
    drafts: {
      idOf: (id: string) => id,
      valueOf: (note: Record<string, string>, field: string) => mockUnsaved[field] ?? note[field],
    },
  }),
}));
vi.mock('../../components/UserGroups/GroupNotesGrid', async () => {
  const { createElement } = await import('react');
  return {
    __esModule: true,
    default: (props: { onExport: (format: string, id: string) => void }) =>
      createElement('button', { onClick: () => props.onExport('pdf', 'n') }, 'PDF de grupo'),
  };
});
vi.mock('../../components/UserGroups/GroupOfMembersList', () => ({ default: () => null }));
vi.mock('../../components/UserGroups/GroupTabs', () => ({ default: () => null }));
beforeEach(() => {
  mockUnsaved = {};
  vi.mocked(useAuth).mockReturnValue({ user: { id: 'u' } } as ReturnType<typeof useAuth>);
  vi.mocked(useGroupInvitations).mockReturnValue({
    incoming: [],
    managed: [],
    busy: false,
    error: '',
    answer: vi.fn().mockResolvedValue(undefined),
    revoke: vi.fn().mockResolvedValue(undefined),
    reload: vi.fn(),
  });
});
it('el callback entregado por Groups al menú usa impresión segura', () => {
  render(
    <MemoryRouter initialEntries={['/groups?group=g']}>
      <Groups />
    </MemoryRouter>
  );
  fireEvent.click(screen.getByText('PDF de grupo'));
  expect(mockExportAsPDF).toHaveBeenCalledWith('<script>t</script>', 'contador = 0', {
    author: 'Autor',
    images: [],
  });
});
it('exporta también lo escrito que aún no se ha guardado', () => {
  mockUnsaved = { content: 'recién escrito' };
  render(
    <MemoryRouter initialEntries={['/groups?group=g']}>
      <Groups />
    </MemoryRouter>
  );
  fireEvent.click(screen.getByText('PDF de grupo'));
  expect(mockExportAsPDF).toHaveBeenLastCalledWith(
    '<script>t</script>',
    'recién escrito',
    expect.anything()
  );
});
