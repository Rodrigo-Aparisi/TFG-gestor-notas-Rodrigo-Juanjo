import { useState, useCallback } from 'react';
import { noteService } from '../services/api';
import toast from 'react-hot-toast';
import { Group } from '../types';

interface UseGroupActionsProps {
  markedNotes: string[];
  setMarkedNotes: React.Dispatch<React.SetStateAction<string[]>>;
  loadNotes: () => void;
  handleCreateGroup: (noteIds: string[]) => Promise<boolean | undefined>;
  handleUpdateGroup: (groupId: string, data: { name: string; color: string }) => Promise<boolean>;
  handleAddNoteToGroup: (groupId: string, noteId: string) => Promise<unknown>;
  handleRemoveNoteFromGroup: (groupId: string, noteId: string) => Promise<unknown>;
  setShowGroupModal: React.Dispatch<React.SetStateAction<boolean>>;
  setNoteNewGroup: React.Dispatch<React.SetStateAction<{ name: string; color: string }>>;
  newNoteGroup: { name: string; color: string };
  handleDeleteMarkedNotes: () => Promise<void>;
}

interface UseGroupActionsReturn {
  editingGroup: Group | null;
  setEditingGroup: React.Dispatch<React.SetStateAction<Group | null>>;
  handleEditGroup: (group: Group, event: React.MouseEvent) => void;
  handleSaveGroup: () => Promise<void>;
  handleDeleteMarkedNotesWithClear: () => Promise<void>;
  handleAddNotesToGroup: (groupId: string) => Promise<void>;
  handleRemoveNotesFromGroup: (groupId: string) => Promise<void>;
}

/**
 * Custom hook for group-related actions in Notes page
 * Handles group creation, editing, and bulk note operations
 */
export const useGroupActions = ({
  markedNotes,
  setMarkedNotes,
  loadNotes,
  handleCreateGroup,
  handleUpdateGroup,
  handleAddNoteToGroup,
  handleRemoveNoteFromGroup,
  setShowGroupModal,
  setNoteNewGroup,
  newNoteGroup,
  handleDeleteMarkedNotes,
}: UseGroupActionsProps): UseGroupActionsReturn => {
  const [editingGroup, setEditingGroup] = useState<Group | null>(null);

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

  // Open edit modal for a group
  const handleEditGroup = useCallback(
    (group: Group, event: React.MouseEvent) => {
      event.stopPropagation();
      setEditingGroup(group);
      setNoteNewGroup({ name: group.name, color: group.color });
      setShowGroupModal(true);
    },
    [setNoteNewGroup, setShowGroupModal]
  );

  // Save group (create or update)
  const handleSaveGroup = useCallback(async () => {
    if (editingGroup) {
      // Editing existing group
      try {
        const result = await handleUpdateGroup(editingGroup.id, {
          name: newNoteGroup.name,
          color: newNoteGroup.color,
        });

        if (result) {
          setEditingGroup(null);
          setShowGroupModal(false);
          setNoteNewGroup({ name: '', color: '#f1c40f' });
        }
      } catch {
        console.error('Error updating group:');
        toast.error('Error al actualizar el grupo');
      }
    } else {
      // Creating new group
      const result = await handleCreateGroupWithMarkedNotes();
      if (result) {
        setShowGroupModal(false);
        setNoteNewGroup({ name: '', color: '#f1c40f' });
      }
    }
  }, [
    editingGroup,
    handleUpdateGroup,
    newNoteGroup,
    setShowGroupModal,
    setNoteNewGroup,
    handleCreateGroupWithMarkedNotes,
  ]);

  // Delete marked notes and clear selection
  const handleDeleteMarkedNotesWithClear = useCallback(async () => {
    try {
      await handleDeleteMarkedNotes();
      setMarkedNotes([]);
    } catch {
      console.error('Error deleting marked notes:');
    }
  }, [handleDeleteMarkedNotes, setMarkedNotes]);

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
    editingGroup,
    setEditingGroup,
    handleEditGroup,
    handleSaveGroup,
    handleDeleteMarkedNotesWithClear,
    handleAddNotesToGroup,
    handleRemoveNotesFromGroup,
  };
};

export default useGroupActions;
