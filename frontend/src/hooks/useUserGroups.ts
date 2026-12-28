import { useNoteDrafts } from './useNoteDrafts';
import { draftStore, DraftFields, isNewNoteId } from '../services/draftStore';
import { groupInvitations, invitationMessage } from '../services/groupInvitations';
import { isSessionClosedError } from '../services/tokenStore';
import { useState, useEffect, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { people } from '../services/people';
import { UserGroup, GroupNote, CreateGroupData, AddGroupMemberData } from '../types';
import { getFriendlyErrorMessage } from '../utils/errorMessages';
import { withSaved } from '../utils/savedNote';
import { addNoteImage, hasNoteImages, imagesSaved, waitingImages } from '../services/noteImages';
import { attachmentMessage } from '../services/attachments';
import { onNotesRestored } from '../services/undoTrash';

export const useUserGroups = () => {
  // Estados para grupos y miembros
  const [userGroups, setUserGroups] = useState<UserGroup[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<UserGroup | null>(null);

  // Estados para notas de grupo
  const [groupNotes, setGroupNotes] = useState<GroupNote[]>([]);

  // Estados para modales
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [showAddMemberModal, setShowAddMemberModal] = useState(false);

  // Estados para grupo nuevo
  const [newUserGroup, setUserNewGroup] = useState<CreateGroupData>({
    name: '',
    description: '',
  });

  // Estados de UI
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [groupsLoading, setGroupsLoading] = useState(true);
  const [groupsError, setGroupsError] = useState('');
  const [notesLoading, setNotesLoading] = useState(false);
  const [notesError, setNotesError] = useState('');

  const selectedId = useRef<string | null>(null);
  const notesRequest = useRef(0);

  // Obtener todos los grupos del usuario
  const fetchUserGroups = useCallback(async (background = false) => {
    if (!background) setGroupsLoading(true);
    setGroupsError('');
    try {
      const response = await api.get('/user-groups');

      // Asegúrate de que siempre sea un array, incluso si la API devuelve algo inesperado
      const groups = response.data?.groups || [];
      setUserGroups(Array.isArray(groups) ? groups : []);
      if (selectedId.current) {
        const current = groups.find((g: UserGroup) => g.id === selectedId.current) ?? null;
        setSelectedGroup(current);
        if (!current) {
          selectedId.current = null;
          notesRequest.current++;
          setGroupNotes([]);
          setNotesLoading(false);
          setNotesError('');
          toast.error('Ya no formas parte de este grupo');
        }
      }
    } catch {
      setGroupsError('No se pudieron cargar los grupos');
    } finally {
      if (!background) setGroupsLoading(false);
    }
  }, []);

  const refreshGroupState = useCallback(
    async (groupId: string, ownExit = false) => {
      if (ownExit) {
        setUserGroups(previous => previous.filter(group => group.id !== groupId));
        if (selectedId.current === groupId) {
          selectedId.current = null;
          notesRequest.current++;
          setSelectedGroup(null);
          setGroupNotes([]);
          setNotesLoading(false);
          setNotesError('');
        }
      }
      await fetchUserGroups(true);
    },
    [fetchUserGroups]
  );

  const fetchGroupNotes = useCallback(
    async (groupId: string) => {
      const request = ++notesRequest.current;
      setNotesLoading(true);
      setNotesError('');
      try {
        const response = await api.get(`/user-groups/${groupId}/notes`);
        if (request !== notesRequest.current || selectedId.current !== groupId) return;
        setGroupNotes(response.data?.notes || []);
      } catch (error) {
        if (request !== notesRequest.current || selectedId.current !== groupId) return;
        setNotesError('No se pudieron cargar las notas del grupo');
        const status = (error as { response?: { status?: number } }).response?.status;
        if (status === 403 || status === 404) await fetchUserGroups(true);
      } finally {
        if (request === notesRequest.current) setNotesLoading(false);
      }
    },
    [fetchUserGroups]
  );

  useEffect(() => {
    const refresh = () => {
      void fetchUserGroups(true);
    };
    window.addEventListener('focus', refresh);
    const interceptor = api.interceptors?.response.use(undefined, async error => {
      const status = error.response?.status;
      if ((status === 403 || status === 404) && error.config?.url?.includes('/user-groups/'))
        await fetchUserGroups(true);
      return Promise.reject(error);
    });
    return () => {
      window.removeEventListener('focus', refresh);
      if (interceptor !== undefined) api.interceptors.response.eject(interceptor);
    };
  }, [fetchUserGroups]);

  // Deshacer un cambio propuesto también cambia la nota del grupo.
  useEffect(
    () =>
      onNotesRestored(() => {
        if (selectedId.current) void fetchGroupNotes(selectedId.current);
      }),
    [fetchGroupNotes]
  );

  // Crear un nuevo grupo
  /** Devuelve el id del grupo creado; quien lo pide decide si lo abre. */
  const createGroup = useCallback(async (): Promise<string | false> => {
    if (!newUserGroup.name.trim()) {
      toast.error('El nombre del grupo es obligatorio');
      return false;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await api.post('/user-groups', newUserGroup);
      const { group } = response.data;
      setUserGroups(prev => [...prev, group]);
      setUserNewGroup({ name: '', description: '' });
      setShowCreateGroupModal(false);
      toast.success('Grupo creado correctamente');
      return group.id;
    } catch (err: unknown) {
      const message = getFriendlyErrorMessage(err, 'Error al crear el grupo');
      setError(message);
      toast.error(message);
      return false;
    } finally {
      setLoading(false);
    }
  }, [newUserGroup]);

  // Añadir un miembro al grupo
  const addGroupMember = useCallback(async (data: AddGroupMemberData) => {
    setLoading(true);
    setError(null);
    try {
      await groupInvitations.create(data.groupId, data.recipientUserId);
      toast.success('Invitación enviada');
      return true;
    } catch (err) {
      if (!isSessionClosedError(err)) {
        const message = invitationMessage(err);
        setError(message);
        toast.error(message);
      }
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  // Eliminar un miembro del grupo
  const removeGroupMember = useCallback(
    async (groupId: string, userId: string) => {
      setLoading(true);
      setError(null);
      try {
        await api.delete(`/user-groups/${groupId}/members/${userId}`);

        // Actualizar el grupo en la lista
        setUserGroups(prev =>
          prev.map(group =>
            group.id === groupId
              ? {
                  ...group,
                  members: (group.members || []).filter(m => m.user_id !== userId),
                }
              : group
          )
        );

        // Si es el grupo seleccionado, actualizarlo también
        if (selectedGroup?.id === groupId) {
          setSelectedGroup(prev =>
            prev
              ? {
                  ...prev,
                  members: (prev.members || []).filter(m => m.user_id !== userId),
                }
              : null
          );
        }

        toast.success('Miembro eliminado correctamente');
        return true;
      } catch (err: unknown) {
        const message = getFriendlyErrorMessage(err, 'Error al eliminar miembro del grupo');
        setError(message);
        toast.error(message);
        return false;
      } finally {
        setLoading(false);
      }
    },
    [selectedGroup]
  );

  // Cada guardado va al grupo desde el que se escribió, aunque mientras tanto se elija otro
  const groupId = selectedGroup?.id;
  /** Pone en la lista lo que ha devuelto el servidor, si sigue elegido el grupo de la nota. */
  const showSaved = (saved: GroupNote) => {
    if (selectedId.current !== groupId) return;
    setGroupNotes(previous => withSaved(previous, saved));
  };
  const saveGroupNote = async (
    id: string,
    fields: DraftFields,
    version?: number
  ): Promise<GroupNote> => {
    if (!groupId) throw new Error('Selecciona un grupo');
    const epoch = draftStore.epoch();
    const shown = () => epoch === draftStore.epoch() && selectedId.current === groupId;
    if (isNewNoteId(id)) {
      const attachmentIds = waitingImages(id);
      const response = await api.post(`/user-groups/${groupId}/notes`, {
        title: fields.title ?? '',
        content: fields.content ?? '',
        attachmentIds,
      });
      const note = response.data.note as GroupNote;
      imagesSaved(id, attachmentIds, note.id);
      if (shown())
        setGroupNotes(previous => [note, ...previous.filter(other => other.id !== note.id)]);
      return note;
    }
    const response = await api.put(`/user-groups/${groupId}/notes/${id}`, {
      ...fields,
      ...(version === undefined ? {} : { version }),
    });
    if (epoch === draftStore.epoch()) showSaved(response.data.note);
    return response.data.note;
  };
  const drafts = useNoteDrafts(saveGroupNote, `group:${groupId ?? ''}`);
  const closing = {
    hasImages: (id: string) =>
      hasNoteImages(id) || groupNotes.some(note => note.id === id && !!note.attachments?.length),
    trash: async (id: string) => {
      await api.delete(`/user-groups/${groupId}/notes/${id}`);
      if (selectedId.current === groupId)
        setGroupNotes(previous => previous.filter(note => note.id !== id));
    },
  };

  const handleAddImage = async (note: GroupNote, file: File) => {
    if (!groupId) return;
    try {
      const added = await addNoteImage(note, drafts, id => ({ kind: 'group', groupId, id }), file);
      if (!added) return;
      const { id, items } = added;
      if (items && selectedId.current === groupId)
        setGroupNotes(previous =>
          previous.map(other =>
            other.id === id
              ? { ...other, attachments: items, images: items.map(image => image.url) }
              : other
          )
        );
    } catch (e) {
      if (isSessionClosedError(e)) return;
      toast.error(attachmentMessage(e));
    }
  };

  const deleteGroupNote = useCallback(
    async (noteId: string) => {
      if (!selectedGroup) return false;

      setLoading(true);
      setError(null);
      try {
        await api.delete(`/user-groups/${selectedGroup.id}/notes/${noteId}`);
        draftStore.discard(`group:${selectedGroup.id}:${noteId}`);
        setGroupNotes(prev => prev.filter(note => note.id !== noteId));
        toast.success('Nota eliminada correctamente');
        return true;
      } catch (err: unknown) {
        const message = getFriendlyErrorMessage(err, 'Error al eliminar la nota del grupo');
        setError(message);
        toast.error(message);
        return false;
      } finally {
        setLoading(false);
      }
    },
    [selectedGroup]
  );

  // Fijar/desfijar una nota como importante
  const togglePinGroupNote = useCallback(async (groupId: string, noteId: string) => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.patch(`/user-groups/${groupId}/notes/${noteId}/pin`);

      const pinned = Boolean(response.data?.note?.is_pinned);
      setGroupNotes(prev =>
        prev.map(note => (note.id === noteId ? { ...note, is_pinned: pinned } : note))
      );

      toast.success(pinned ? 'Nota fijada' : 'Nota desfijada');
      return response.data;
    } catch (err: unknown) {
      const message = getFriendlyErrorMessage(err, 'Error al actualizar la nota');
      setError(message);
      toast.error(message);
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  // Seleccionar un grupo y cargar sus notas; con null no queda ninguno elegido
  const selectGroup = useCallback(
    async (groupId: string | null) => {
      const group = userGroups.find(g => g.id === groupId) || null;
      if (selectedId.current !== groupId) setGroupNotes([]);
      selectedId.current = group?.id ?? null;
      notesRequest.current++;
      setSelectedGroup(group);
      if (group) {
        await fetchGroupNotes(group.id);
      } else {
        setGroupNotes([]);
        setNotesLoading(false);
        setNotesError('');
        if (groupId) toast.error('Este grupo no existe o ya no formas parte de él');
      }
    },
    [userGroups, fetchGroupNotes]
  );

  // Los nombres de quienes tienen tareas en sus notas
  const members = selectedGroup?.members;
  useEffect(() => {
    people.set((members ?? []).map(({ user_id, username }) => ({ id: user_id, name: username })));
  }, [members]);
  useEffect(() => people.clear, []);

  // Cargar grupos al montar el componente
  useEffect(() => {
    fetchUserGroups();
  }, [fetchUserGroups]);

  return {
    userGroups,
    groupsLoading,
    groupsError,
    notesLoading,
    notesError,
    selectedGroup,
    groupNotes,
    loading,
    error,
    newUserGroup,
    showCreateGroupModal,
    showAddMemberModal,
    fetchUserGroups,
    refreshGroupState,
    fetchGroupNotes,
    createGroup,
    addGroupMember,
    removeGroupMember,
    drafts,
    showSaved,
    closing,
    handleAddImage,
    deleteGroupNote,
    selectGroup,
    togglePinGroupNote,
    setUserNewGroup,
    setShowCreateGroupModal,
    setShowAddMemberModal,
  };
};
