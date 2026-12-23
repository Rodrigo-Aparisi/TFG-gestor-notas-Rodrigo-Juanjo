import { useCallback } from 'react';
import { noteService } from '../services/api';
import toast from 'react-hot-toast';

interface UseGroupActionsProps {
  markedNotes: string[];
  setMarkedNotes: React.Dispatch<React.SetStateAction<string[]>>;
  loadNotes: () => void;
  handleCreateGroup: (noteIds: string[]) => Promise<boolean | undefined>;
  handleAddNoteToGroup: (groupId: string, noteId: string) => Promise<unknown>;
  handleRemoveNoteFromGroup: (groupId: string, noteId: string) => Promise<unknown>;
  setShowGroupModal: React.Dispatch<React.SetStateAction<boolean>>;
  setNoteNewGroup: React.Dispatch<React.SetStateAction<{ name: string; color: string }>>;
}

interface UseGroupActionsReturn {
  handleSaveGroup: () => Promise<void>;
  handleAddNotesToGroup: (groupId: string) => Promise<void>;
  handleRemoveNotesFromGroup: (groupId: string) => Promise<void>;
}

/**
 * Custom hook for group-related actions in Notes page
 * Handles group creation and bulk note operations
 */
export const useGroupActions = ({
  markedNotes,
  setMarkedNotes,
  loadNotes,
  handleCreateGroup,
  handleAddNoteToGroup,
  handleRemoveNoteFromGroup,
  setShowGroupModal,
  setNoteNewGroup,
}: UseGroupActionsProps): UseGroupActionsReturn => {
  // Create group with currently marked notes
  const handleCreateGroupWithMarkedNotes = useCallback(async () => {
    const result = await handleCreateGroup(markedNotes);
    if (result) {
      const cleared = await Promise.allSettled(markedNotes.map(id => noteService.toggleMark(id)));
      setMarkedNotes(markedNotes.filter((_, i) => cleared[i].status === 'rejected'));
      await loadNotes();
      return true;
    }
    return false;
  }, [handleCreateGroup, markedNotes, setMarkedNotes, loadNotes]);

  const handleSaveGroup = useCallback(async () => {
    if (await handleCreateGroupWithMarkedNotes()) {
      setShowGroupModal(false);
      setNoteNewGroup({ name: '', color: '#f1c40f' });
    }
  }, [setShowGroupModal, setNoteNewGroup, handleCreateGroupWithMarkedNotes]);

  const applyNotes = useCallback(
    async (
      groupId: string,
      operation: (group: string, note: string) => Promise<unknown>,
      done: string
    ) => {
      const results = await Promise.allSettled(markedNotes.map(id => operation(groupId, id)));
      const succeeded = markedNotes.filter(
        (_, i) =>
          results[i].status === 'fulfilled' &&
          (results[i] as PromiseFulfilledResult<unknown>).value === true
      );
      const cleared = await Promise.allSettled(succeeded.map(id => noteService.toggleMark(id)));
      const unmarked = succeeded.filter((_, i) => cleared[i].status === 'fulfilled');
      setMarkedNotes(markedNotes.filter(id => !unmarked.includes(id)));
      const failed = markedNotes.length - succeeded.length;
      const verb = succeeded.length === 1 ? done : `${done}s`;
      const failure = failed === 1 ? 'no se pudo' : 'no se pudieron';
      const message = `${succeeded.length} ${verb}${failed ? `, ${failed} ${failure}` : ''}${cleared.some(r => r.status === 'rejected') ? '. No se pudieron quitar algunas marcas' : ''}`;
      if (failed || unmarked.length !== succeeded.length) toast.error(message);
      else toast.success(message);
      await loadNotes();
    },
    [markedNotes, setMarkedNotes, loadNotes]
  );
  const handleAddNotesToGroup = useCallback(
    (id: string) => applyNotes(id, handleAddNoteToGroup, 'añadida'),
    [applyNotes, handleAddNoteToGroup]
  );
  const handleRemoveNotesFromGroup = useCallback(
    (id: string) => applyNotes(id, handleRemoveNoteFromGroup, 'quitada'),
    [applyNotes, handleRemoveNoteFromGroup]
  );

  return {
    handleSaveGroup,
    handleAddNotesToGroup,
    handleRemoveNotesFromGroup,
  };
};

export default useGroupActions;
