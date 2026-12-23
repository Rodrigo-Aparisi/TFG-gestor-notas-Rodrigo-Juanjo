/**
 * NotesContext Tests
 *
 * Tests for the notes context provider and useNotesContext hook
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NotesProvider, useNotesContext } from '../NotesContext';

// Create mock context value
const createMockContextValue = (overrides = {}) => ({
  markedNotes: [],
  activeGroup: 'all',
  groups: [],
  openNote: vi.fn(),
  handleDeleteNote: vi.fn().mockResolvedValue(undefined),
  handleToggleMark: vi.fn().mockResolvedValue(undefined),
  handleTogglePin: vi.fn().mockResolvedValue(undefined),
  handleExportNote: vi.fn(),
  sharingNoteId: null,
  setSharingNoteId: vi.fn(),
  ...overrides,
});

// Test component that uses the notes context
const TestComponent: React.FC = () => {
  const {
    activeGroup,
    markedNotes,
    openNote,
    handleDeleteNote,
    handleToggleMark,
    handleTogglePin,
  } = useNotesContext();

  return (
    <div>
      <span data-testid="activeGroup">{activeGroup}</span>
      <span data-testid="markedCount">{markedNotes.length}</span>
      <button data-testid="delete-btn" onClick={() => handleDeleteNote('note-1')}>
        Delete
      </button>
      <button data-testid="mark-btn" onClick={() => handleToggleMark('note-1')}>
        Mark
      </button>
      <button data-testid="pin-btn" onClick={() => handleTogglePin('note-1')}>
        Pin
      </button>
      <button data-testid="open-btn" onClick={() => openNote('note-1')}>
        Open
      </button>
    </div>
  );
};

describe('NotesContext', () => {
  it('should provide context values to children', () => {
    const mockValue = createMockContextValue({
      activeGroup: 'work',
      markedNotes: ['note-1', 'note-2'],
    });

    render(
      <NotesProvider value={mockValue}>
        <TestComponent />
      </NotesProvider>
    );

    expect(screen.getByTestId('activeGroup')).toHaveTextContent('work');
    expect(screen.getByTestId('markedCount')).toHaveTextContent('2');
  });

  it('should call handleDeleteNote when delete button is clicked', async () => {
    const user = userEvent.setup();
    const mockValue = createMockContextValue();

    render(
      <NotesProvider value={mockValue}>
        <TestComponent />
      </NotesProvider>
    );

    await user.click(screen.getByTestId('delete-btn'));

    expect(mockValue.handleDeleteNote).toHaveBeenCalledWith('note-1');
    expect(mockValue.handleDeleteNote).toHaveBeenCalledTimes(1);
  });

  it('should call handleToggleMark when mark button is clicked', async () => {
    const user = userEvent.setup();
    const mockValue = createMockContextValue();

    render(
      <NotesProvider value={mockValue}>
        <TestComponent />
      </NotesProvider>
    );

    await user.click(screen.getByTestId('mark-btn'));

    expect(mockValue.handleToggleMark).toHaveBeenCalledWith('note-1');
    expect(mockValue.handleToggleMark).toHaveBeenCalledTimes(1);
  });

  it('should call handleTogglePin when pin button is clicked', async () => {
    const user = userEvent.setup();
    const mockValue = createMockContextValue();

    render(
      <NotesProvider value={mockValue}>
        <TestComponent />
      </NotesProvider>
    );

    await user.click(screen.getByTestId('pin-btn'));

    expect(mockValue.handleTogglePin).toHaveBeenCalledWith('note-1');
    expect(mockValue.handleTogglePin).toHaveBeenCalledTimes(1);
  });

  it('should call openNote when open button is clicked', async () => {
    const user = userEvent.setup();
    const mockValue = createMockContextValue();

    render(
      <NotesProvider value={mockValue}>
        <TestComponent />
      </NotesProvider>
    );

    await user.click(screen.getByTestId('open-btn'));

    expect(mockValue.openNote).toHaveBeenCalledExactlyOnceWith('note-1');
  });

  it('should provide groups to children', () => {
    const mockGroups = [
      { id: 'group-1', name: 'Work', color: '#ff0000' },
      { id: 'group-2', name: 'Personal', color: '#00ff00' },
    ];

    const mockValue = createMockContextValue({
      groups: mockGroups,
    });

    // Test component that displays groups
    const GroupTestComponent: React.FC = () => {
      const { groups } = useNotesContext();
      return (
        <div>
          <span data-testid="groups-count">{groups.length}</span>
          {groups.map((g: { id: string; name: string }) => (
            <span key={g.id} data-testid={`group-${g.id}`}>
              {g.name}
            </span>
          ))}
        </div>
      );
    };

    render(
      <NotesProvider value={mockValue}>
        <GroupTestComponent />
      </NotesProvider>
    );

    expect(screen.getByTestId('groups-count')).toHaveTextContent('2');
    expect(screen.getByTestId('group-group-1')).toHaveTextContent('Work');
    expect(screen.getByTestId('group-group-2')).toHaveTextContent('Personal');
  });

  it('should throw error when useNotesContext is used outside provider', () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => {
      render(<TestComponent />);
    }).toThrow('useNotesContext must be used within a NotesProvider');

    consoleSpy.mockRestore();
  });
});
