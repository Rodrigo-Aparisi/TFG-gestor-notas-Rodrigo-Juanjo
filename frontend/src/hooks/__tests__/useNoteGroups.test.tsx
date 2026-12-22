import { renderHook, act } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import toast from 'react-hot-toast';
import { useGroupActions } from '../useGroupActions';
import { noteService } from '../../services/api';
vi.mock('../../services/api', () => ({
  noteService: { toggleMark: vi.fn().mockResolvedValue({}) },
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
it.each(['handleAddNotesToGroup', 'handleRemoveNotesFromGroup'] as const)(
  'N2 %s cuenta resultados y solo desmarca los logrados en servidor',
  async action => {
    const setMarkedNotes = vi.fn();
    const operation = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const { result } = renderHook(() =>
      useGroupActions({
        markedNotes: ['a', 'b'],
        setMarkedNotes,
        loadNotes: vi.fn(),
        handleCreateGroup: vi.fn(),
        handleUpdateGroup: vi.fn(),
        handleAddNoteToGroup: operation,
        handleRemoveNoteFromGroup: operation,
        setShowGroupModal: vi.fn(),
        setNoteNewGroup: vi.fn(),
        newNoteGroup: { name: '', color: '' },
        handleDeleteMarkedNotes: vi.fn(),
      })
    );
    await act(async () => {
      await result.current[action]('g');
    });
    expect(noteService.toggleMark).toHaveBeenCalledExactlyOnceWith('a');
    expect(setMarkedNotes).toHaveBeenCalledWith(['b']);
    expect(
      [...vi.mocked(toast.error).mock.calls, ...vi.mocked(toast.success).mock.calls]
        .flat()
        .join(' ')
    ).toContain('1 no se pudo');
  }
);

it('G9 un resultado completo no anuncia fallos inexistentes', async () => {
  vi.mocked(noteService.toggleMark).mockResolvedValue({});
  const { result } = renderHook(() =>
    useGroupActions({
      markedNotes: ['a', 'b', 'c'],
      setMarkedNotes: vi.fn(),
      loadNotes: vi.fn(),
      handleCreateGroup: vi.fn(),
      handleUpdateGroup: vi.fn(),
      handleAddNoteToGroup: vi.fn().mockResolvedValue(true),
      handleRemoveNoteFromGroup: vi.fn(),
      setShowGroupModal: vi.fn(),
      setNoteNewGroup: vi.fn(),
      newNoteGroup: { name: '', color: '' },
      handleDeleteMarkedNotes: vi.fn(),
    })
  );
  await act(async () => {
    await result.current.handleAddNotesToGroup('g');
  });
  expect(toast.success).toHaveBeenCalledExactlyOnceWith('3 añadidas');
  expect(toast.error).not.toHaveBeenCalled();
});

it.each([
  [['a'], [true], '1 añadida'],
  [['a', 'b', 'c'], [true, false, false], '1 añadida, 2 no se pudieron'],
])('cuenta %j en singular y en plural', async (markedNotes, results, message) => {
  vi.mocked(noteService.toggleMark).mockResolvedValue({});
  const add = vi.fn();
  results.forEach(value => add.mockResolvedValueOnce(value));
  const { result } = renderHook(() =>
    useGroupActions({
      markedNotes,
      setMarkedNotes: vi.fn(),
      loadNotes: vi.fn(),
      handleCreateGroup: vi.fn(),
      handleUpdateGroup: vi.fn(),
      handleAddNoteToGroup: add,
      handleRemoveNoteFromGroup: vi.fn(),
      setShowGroupModal: vi.fn(),
      setNoteNewGroup: vi.fn(),
      newNoteGroup: { name: '', color: '' },
      handleDeleteMarkedNotes: vi.fn(),
    })
  );
  await act(async () => {
    await result.current.handleAddNotesToGroup('g');
  });
  const calls = [...vi.mocked(toast.error).mock.calls, ...vi.mocked(toast.success).mock.calls];
  expect(calls.flat()).toContain(message);
});
