import { useNoteDrafts } from './useNoteDrafts';
import { draftStore, DraftFields } from '../services/draftStore';
import { groupInvitations, invitationMessage } from '../services/groupInvitations';
import { isSessionClosedError } from '../services/tokenStore';
import { useState, useEffect, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import api from '../services/api';
import {
  UserGroup,
  GroupNote,
  CreateGroupData,
  AddGroupMemberData,
  CreateGroupNoteData,
} from '../types';
import { getFriendlyErrorMessage } from '../utils/errorMessages';
import { exportAsPDF as exportAsPDFHelper } from '../utils/exportHelpers';

export const useUserGroups = () => {
  // Estados para grupos y miembros
  const [userGroups, setUserGroups] = useState<UserGroup[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<UserGroup | null>(null);

  // Estados para notas de grupo
  const [groupNotes, setGroupNotes] = useState<GroupNote[]>([]);
  const [newNote, setNewNote] = useState<CreateGroupNoteData>({
    title: '',
    content: '',
  });
  const [editingNote, setEditingNote] = useState<Record<string, GroupNote>>({});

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

  // Crear un nuevo grupo
  const createGroup = useCallback(async () => {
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
      // El grupo nuevo se abre solo, y sin las notas del que estuviera abierto.
      selectedId.current = group.id;
      notesRequest.current++;
      setSelectedGroup(group);
      setGroupNotes([]);
      setNotesLoading(false);
      setNotesError('');
      setUserNewGroup({ name: '', description: '' });
      setShowCreateGroupModal(false);
      toast.success('Grupo creado correctamente');
      return true;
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

  // Crear una nota en un grupo
  const createGroupNote = useCallback(async () => {
    if (!selectedGroup) return false;
    if (!newNote.title.trim()) {
      toast.error('El título es obligatorio');
      return false;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await api.post(`/user-groups/${selectedGroup.id}/notes`, {
        title: newNote.title,
        content: newNote.content,
        attachmentIds: (newNote.attachments || []).map(a => a.id),
      });
      setGroupNotes(prev => [...prev, response.data.note]);
      setNewNote({ title: '', content: '' });
      toast.success('Nota creada correctamente');
      return true;
    } catch (err: unknown) {
      const message = getFriendlyErrorMessage(err, 'Error al crear la nota en el grupo');
      setError(message);
      toast.error(message);
      return false;
    } finally {
      setLoading(false);
    }
  }, [selectedGroup, newNote]);

  const saveGroupNote = useCallback(
    async (id: string, fields: DraftFields): Promise<GroupNote> => {
      if (!selectedGroup) throw new Error('Selecciona un grupo');
      const epoch = draftStore.epoch();
      const response = await api.put(`/user-groups/${selectedGroup.id}/notes/${id}`, fields);
      if (epoch === draftStore.epoch())
        setGroupNotes(previous =>
          previous.map(note =>
            note.id === id
              ? {
                  ...note,
                  ...response.data.note,
                  attachments: response.data.note.attachments ?? note.attachments,
                }
              : note
          )
        );
      return response.data.note;
    },
    [selectedGroup]
  );
  const drafts = useNoteDrafts(saveGroupNote, `group:${selectedGroup?.id ?? ''}`);

  // Manejar cambios en una nota
  const handleNoteChange = useCallback(
    (noteId: string, field: keyof GroupNote, value: string | boolean | string[] | null) => {
      if ((field === 'title' || field === 'content') && typeof value === 'string') {
        const original = groupNotes.find(n => n.id === noteId);
        if (original) drafts.setField(original, field, value);
        return;
      }
      setEditingNote(prev => {
        const note = prev[noteId] || groupNotes.find(n => n.id === noteId);
        if (!note) return prev;

        return {
          ...prev,
          [noteId]: {
            ...(prev[noteId] || note),
            [field]: value,
          },
        };
      });
    },
    [groupNotes, drafts]
  );

  const updateGroupNote = async (id: string, _field?: keyof GroupNote) => {
    const note = groupNotes.find(n => n.id === id);
    if (!note) return false;
    await drafts.commit(note);
    return drafts.state(id) === 'saved' || drafts.state(id) === 'idle';
  };

  // Marcar/desmarcar una nota como importante
  const deleteGroupNote = useCallback(
    async (noteId: string) => {
      if (!selectedGroup) return false;

      setLoading(true);
      setError(null);
      try {
        await api.delete(`/user-groups/${selectedGroup.id}/notes/${noteId}`);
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

  // Exportar una nota
  const handleExportNote = useCallback(
    (format: string, noteId?: string) => {
      if (!noteId) return;

      const note = groupNotes.find(n => n.id === noteId);
      if (!note) return;

      if (format === 'pdf') {
        void exportAsPDFHelper(note.title || 'Sin título', note.content || '', {
          author: note.created_by_username || 'Usuario',
          images: note.images,
        });
      } else if (format === 'txt') {
        exportAsTXT(note);
      }
    },
    [groupNotes]
  );

  // Función para exportar como TXT
  const exportAsTXT = (note: GroupNote) => {
    const content = `${note.title || 'Sin título'}\n\nPor: ${note.created_by_username || 'Usuario'}\n\n${note.content || ''}`;
    const blob = new Blob([content], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);

    const element = document.createElement('a');
    element.href = url;
    element.download = `${note.title || 'nota'}.txt`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    URL.revokeObjectURL(url);

    toast.success('Nota exportada como TXT');
  };

  // Insertar lista en una nota
  const insertList = useCallback(
    (noteId: string, type: 'bullet' | 'number') => {
      const originalNote = groupNotes.find(note => note.id === noteId);

      if (!originalNote) return;

      const content = drafts.valueOf(originalNote, 'content') + '\n';
      let newContent = content;

      if (type === 'bullet') {
        newContent += '• Elemento 1\n• Elemento 2\n• Elemento 3';
      } else {
        newContent += '1. Elemento 1\n2. Elemento 2\n3. Elemento 3';
      }

      handleNoteChange(noteId, 'content', newContent);
    },
    [drafts, groupNotes, handleNoteChange]
  );

  // Manejar teclas especiales
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>, noteId: string) => {
      // Tab para indentación
      if (e.key === 'Tab') {
        e.preventDefault();

        const target = e.currentTarget;
        const start = target.selectionStart;
        const end = target.selectionEnd;
        const value = target.value;

        // Insertar tabulación
        target.value = value.substring(0, start) + '    ' + value.substring(end);

        // Mover el cursor
        target.selectionStart = target.selectionEnd = start + 4;

        // Actualizar contenido
        handleNoteChange(noteId, 'content', target.value);
      }

      // Auto-listas
      if (e.key === 'Enter') {
        const target = e.currentTarget;
        const value = target.value;
        const start = target.selectionStart;

        // Obtener la línea actual
        const currentLine = value.substring(0, start).split('\n').pop() || '';

        // Detectar listas
        const bulletMatch = currentLine.match(/^(\s*)([•*-])\s(.+)$/);
        const numberMatch = currentLine.match(/^(\s*)(\d+)\.?\s(.+)$/);

        if (bulletMatch) {
          e.preventDefault();

          const [, indent, bullet] = bulletMatch;
          const newItem = `\n${indent}${bullet} `;

          // Insertar nuevo elemento
          target.value = value.substring(0, start) + newItem + value.substring(start);

          // Mover el cursor
          target.selectionStart = target.selectionEnd = start + newItem.length;

          // Actualizar contenido
          handleNoteChange(noteId, 'content', target.value);
        } else if (numberMatch) {
          e.preventDefault();

          const [, indent, number] = numberMatch;
          const nextNumber = parseInt(number) + 1;
          const newItem = `\n${indent}${nextNumber}. `;

          // Insertar nuevo elemento
          target.value = value.substring(0, start) + newItem + value.substring(start);

          // Mover el cursor
          target.selectionStart = target.selectionEnd = start + newItem.length;

          // Actualizar contenido
          handleNoteChange(noteId, 'content', target.value);
        }
      }
    },
    [handleNoteChange]
  );

  // Seleccionar un grupo y cargar sus notas
  const selectGroup = useCallback(
    async (groupId: string) => {
      const group = userGroups.find(g => g.id === groupId) || null;
      if (selectedId.current !== groupId) setGroupNotes([]);
      selectedId.current = group?.id ?? null;
      notesRequest.current++;
      setSelectedGroup(group);
      if (group) {
        await fetchGroupNotes(groupId);
      } else {
        setGroupNotes([]);
        toast.error('Este grupo no existe o ya no formas parte de él');
      }
    },
    [userGroups, fetchGroupNotes]
  );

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
    newNote,
    editingNote,
    fetchUserGroups,
    refreshGroupState,
    fetchGroupNotes,
    createGroup,
    addGroupMember,
    removeGroupMember,
    createGroupNote,
    updateGroupNote,
    saveGroupNote,
    handleNoteChange,
    deleteGroupNote,
    selectGroup,
    togglePinGroupNote,
    handleExportNote,
    insertList,
    handleKeyDown,
    setUserNewGroup,
    setShowCreateGroupModal,
    setShowAddMemberModal,
    setNewNote,
    setEditingNote,
  };
};
