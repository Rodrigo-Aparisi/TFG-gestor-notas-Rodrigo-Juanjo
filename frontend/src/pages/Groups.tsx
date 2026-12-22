import { getFriendlyErrorMessage } from '../utils/errorMessages';
import { useGroupInvitations } from '../hooks/useGroupInvitations';
import { IncomingInvitations } from '../components/UserGroups/IncomingInvitations';
import { attachments, attachmentMessage } from '../services/attachments';
import { isSessionClosedError } from '../services/tokenStore';
import React, { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import toast from 'react-hot-toast';
import '../styles/groups.css';
import { useAuth } from '../contexts/AuthContext';
import { useUserGroups } from '../hooks/useUserGroups';
import { GroupNote, ApiErrorResponse } from '../types';
import UserGroupSidebar from '../components/UserGroups/UserGroupSidebar';
import GroupNotesGrid from '../components/UserGroups/GroupNotesGrid';
import GroupOfMembersList from '../components/UserGroups/GroupOfMembersList';
import CreateGroupModal from '../components/UserGroups/CreateGroupModal';
import AddMemberModal from '../components/UserGroups/AddMemberModal';
import CreateGroupNoteForm from '../components/UserGroups/CreateGroupNoteForm';
import { GroupOwnershipControls } from '../components/UserGroups/GroupOwnershipControls';
import GroupTabs from '../components/UserGroups/GroupTabs';
import { useTextareaResize } from '../hooks/useTextareaResize';
import api from '../services/api';
import { exportAsPDF } from '../utils/exportHelpers';

const Groups: React.FC = () => {
  const location = useLocation();
  const { user } = useAuth();
  const { autoResizeTextarea } = useTextareaResize();
  const {
    userGroups = [],
    selectedGroup,
    groupNotes = [],
    loading,
    groupsLoading,
    groupsError,
    notesLoading,
    notesError,
    fetchGroupNotes,
    newUserGroup,
    showCreateGroupModal,
    showAddMemberModal,
    newNote,
    editingNote,
    createGroup,
    addGroupMember,
    fetchUserGroups,
    removeGroupMember,
    refreshGroupState,
    createGroupNote,
    updateGroupNote,
    saveGroupNote,
    handleNoteChange,
    deleteGroupNote,
    selectGroup,
    togglePinGroupNote,
    toggleMarkGroupNote,
    setUserNewGroup,
    setShowCreateGroupModal,
    setShowAddMemberModal,
    setNewNote,
    setEditingNote,
  } = useUserGroups();

  useEffect(() => {
    const id = new URLSearchParams(location.search).get('group');
    if (id && selectedGroup?.id !== id && userGroups.some(g => g.id === id)) void selectGroup(id);
  }, [location.search, selectedGroup?.id, userGroups, selectGroup]);

  const [transferTarget, setTransferTarget] = useState<string | null>(null);
  useEffect(() => setTransferTarget(null), [selectedGroup?.id]);

  const [activeTab, setActiveTab] = useState<'notes' | 'members'>('notes');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [focusedNoteId, setFocusedNoteId] = useState<string | null>(null);

  // Estados para los modales y campos de edición
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [showDescriptionModal, setShowDescriptionModal] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupDescription, setNewGroupDescription] = useState('');

  // Determinar si el usuario actual es propietario o administrador del grupo seleccionado
  const isOwnerOrAdmin = React.useMemo(() => {
    if (!selectedGroup?.members || !user?.id) {
      return false;
    }

    // Buscar directamente al usuario en los miembros del grupo
    const userMember = selectedGroup.members.find(member => member.user_id === user.id);

    if (userMember) {
      // El usuario es propietario o admin
      if (userMember.role === 'owner' || userMember.role === 'admin') {
        return true;
      }
    }

    return false;
  }, [selectedGroup?.members, user?.id]);
  const invitations = useGroupInvitations(
    user?.id,
    selectedGroup?.id,
    isOwnerOrAdmin,
    fetchUserGroups
  );

  // Sincronizar campos de edición cuando cambia el grupo seleccionado
  useEffect(() => {
    if (selectedGroup) {
      setNewGroupName(selectedGroup.name);
      setNewGroupDescription(selectedGroup.description || '');
    }
  }, [selectedGroup]);

  const handleEditNote = (note: GroupNote) => {
    setEditingNoteId(note.id);
    setFocusedNoteId(note.id);
    setEditingNote({ [note.id]: note });
  };

  const handleUpdateNoteSubmit = async () => {
    if (!editingNoteId) return;
    const success = await updateGroupNote(editingNoteId);
    if (success) {
      setEditingNoteId(null);
      setFocusedNoteId(null);
    }
  };

  const handleAddMember = async (recipientUserId: string) => {
    if (!selectedGroup) return false;
    const success = await addGroupMember({ groupId: selectedGroup.id, recipientUserId });
    if (success) {
      setShowAddMemberModal(false);
      invitations.reload();
    }
    return success;
  };

  const handleRemoveMember = async (userId: string) => {
    if (!selectedGroup || !window.confirm('¿Confirmas la salida o retirada de este miembro?'))
      return;
    await removeGroupMember(selectedGroup.id, userId);
    await refreshGroupState(selectedGroup.id);
  };

  const handleDeleteNote = async (noteId: string) => {
    if (window.confirm('¿Estás seguro de que deseas eliminar esta nota?')) {
      await deleteGroupNote(noteId);
    }
  };

  const handleTogglePinNote = async (noteId: string, event?: React.MouseEvent) => {
    if (event) {
      event.stopPropagation();
    }
    if (selectedGroup) {
      await togglePinGroupNote(selectedGroup.id, noteId);
    }
  };

  const handleToggleMarkNote = async (noteId: string, event: React.MouseEvent) => {
    event.stopPropagation();
    if (!selectedGroup) return;
    await toggleMarkGroupNote(selectedGroup.id, noteId);
  };

  const handleGroupImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedGroup) return;
    try {
      const a = await attachments.upload({ kind: 'group', groupId: selectedGroup.id }, file);
      setNewNote(n => ({
        ...n,
        attachments: [...(n.attachments || []), a],
        images: [...(n.images || []), a.url],
      }));
    } catch (e) {
      if (isSessionClosedError(e)) return;
      toast.error(attachmentMessage(e));
    } finally {
      e.target.value = '';
    }
  };

  const handleNoteImageUpload = async (e: React.ChangeEvent<HTMLInputElement>, noteId: string) => {
    const file = e.target.files?.[0];
    if (!file || !selectedGroup) return;
    try {
      const t = { kind: 'group' as const, groupId: selectedGroup.id, id: noteId };
      const a = await attachments.upload(t, file);
      await attachments.add(t, a.id);
      await selectGroup(selectedGroup.id);
      toast.success('Imagen añadida');
    } catch (e) {
      if (isSessionClosedError(e)) return;
      toast.error(attachmentMessage(e));
    } finally {
      e.target.value = '';
    }
  };

  const handleDeleteNoteImage = async (noteId: string, attachmentId: string) => {
    if (!selectedGroup) return;
    try {
      await attachments.remove(
        { kind: 'group', groupId: selectedGroup.id, id: noteId },
        attachmentId
      );
      await selectGroup(selectedGroup.id);
      toast.success('Imagen eliminada');
    } catch (e) {
      if (isSessionClosedError(e)) return;
      toast.error(attachmentMessage(e));
    }
  };

  const handleEditPermissions = async (memberId: string, newRole: string) => {
    if (!selectedGroup) return;

    try {
      // Obtener el user_id del miembro que se está editando
      const memberToEdit = selectedGroup.members.find(m => m.id === memberId);
      if (!memberToEdit) return;

      // Verificar si el usuario está intentando editar sus propios permisos
      if (memberToEdit.user_id === user?.id) {
        toast.error('No puedes editar tus propios permisos');
        return;
      }

      const response = await api.put(
        `/user-groups/${selectedGroup.id}/members/${memberToEdit.user_id}/role`,
        { role: newRole }
      );

      if (response.status === 200 || response.data.success) {
        // Recargar el grupo para obtener los datos actualizados
        selectGroup(selectedGroup.id);

        toast.success('Permisos actualizados correctamente');
      }
    } catch (error: unknown) {
      console.error('Error al actualizar permisos:');
      const message = getFriendlyErrorMessage(error, 'Error al actualizar permisos');
      toast.error(
        message.includes('own permissions') ? 'No puedes editar tus propios permisos' : message
      );
    }
  };

  // Función para manejar la edición del nombre del grupo
  const handleEditGroupName = (_groupId: string) => {
    if (!selectedGroup) return;

    // Verificar si el usuario tiene permisos
    if (isOwnerOrAdmin) {
      setNewGroupName(selectedGroup.name);
      setShowRenameModal(true);
    } else {
      toast.error('No tienes permisos para editar este grupo');
    }
  };

  // Función para manejar la edición de la descripción del grupo
  const handleEditGroupDescription = (_groupId: string) => {
    if (!selectedGroup) return;

    // Verificar si el usuario tiene permisos
    if (isOwnerOrAdmin) {
      setNewGroupDescription(selectedGroup.description || '');
      setShowDescriptionModal(true);
    } else {
      toast.error('No tienes permisos para editar este grupo');
    }
  };

  // Función para cambiar el nombre del grupo
  const handleRenameGroup = async () => {
    if (!selectedGroup) return;

    try {
      // Validar que el nuevo nombre no esté vacío
      if (!newGroupName || newGroupName.trim() === '') {
        toast.error('El nombre del grupo no puede estar vacío');
        return false;
      }

      // Llamada a la API para actualizar el nombre del grupo
      const response = await api.put(`/user-groups/${selectedGroup.id}/rename`, {
        name: newGroupName,
      });

      if (response.status === 200 || response.data.success) {
        // Recargar el grupo para obtener los datos actualizados
        selectGroup(selectedGroup.id);

        toast.success('Nombre del grupo actualizado correctamente');
        setShowRenameModal(false);
        return true;
      }

      return false;
    } catch (error: unknown) {
      console.error('Error al cambiar el nombre del grupo:');
      const apiError = error as ApiErrorResponse;

      if (apiError.response?.status === 403) {
        toast.error('No tienes permisos para cambiar el nombre del grupo');
      } else {
        toast.error('Error al cambiar el nombre del grupo');
      }

      return false;
    }
  };

  // Función para cambiar la descripción del grupo
  const handleUpdateGroupDescription = async () => {
    if (!selectedGroup) return;

    try {
      // Llamada a la API para actualizar la descripción del grupo
      const response = await api.put(`/user-groups/${selectedGroup.id}/description`, {
        description: newGroupDescription,
      });

      if (response.status === 200 || response.data.success) {
        // Recargar el grupo para obtener los datos actualizados
        selectGroup(selectedGroup.id);

        toast.success('Descripción del grupo actualizada correctamente');
        setShowDescriptionModal(false);
        return true;
      }

      return false;
    } catch (error: unknown) {
      console.error('Error al cambiar la descripción del grupo:');
      const apiError = error as ApiErrorResponse;

      if (apiError.response?.status === 403) {
        toast.error('No tienes permisos para cambiar la descripción del grupo');
      } else {
        toast.error('Error al cambiar la descripción del grupo');
      }

      return false;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>, noteId: string) => {
    // Implementar funcionalidades como atajos de teclado
    // Por ejemplo: Ctrl+S para guardar
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
      e.preventDefault();
      updateGroupNote(noteId);
    }
  };

  const insertList = (noteId: string, type: 'bullet' | 'number') => {
    const note = editingNote[noteId];
    if (!note) return;

    const textarea = document.querySelector(
      `textarea[data-note-id="${noteId}"]`
    ) as HTMLTextAreaElement;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const content = note.content || '';
    const prefix = type === 'bullet' ? '• ' : '1. ';

    const newContent =
      content.substring(0, start) +
      prefix +
      content.substring(start, end) +
      '\n' +
      content.substring(end);

    handleNoteChange(noteId, 'content', newContent);

    // Reposicionar el cursor después de la inserción
    setTimeout(() => {
      textarea.focus();
      textarea.selectionStart = start + prefix.length;
      textarea.selectionEnd = end + prefix.length;
    }, 0);
  };

  const handleExportNote = (format: string, noteId?: string) => {
    if (!noteId) return;

    const note = groupNotes.find(n => n.id === noteId);
    if (!note) return;

    let content = '';
    let filename = '';
    let mimeType = '';

    switch (format) {
      case 'txt':
        content = `${note.title || 'Sin título'}\n\n${note.content || ''}`;
        filename = `${note.title || 'nota'}.txt`;
        mimeType = 'text/plain';
        break;
      case 'pdf':
        void exportAsPDF(note.title || 'Sin título', note.content || '', {
          author: note.created_by_username || 'Usuario',
          images: note.images,
        });
        return;
      default:
        return;
    }

    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleFocusNote = (id: string, event: React.MouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    setFocusedNoteId(id);
    setEditingNoteId(id);

    // Si la nota no está en el estado de edición, añadirla
    if (!editingNote[id]) {
      const noteToEdit = groupNotes.find(note => note.id === id);
      if (noteToEdit) {
        setEditingNote({ ...editingNote, [id]: noteToEdit });
      }
    }
  };

  const handleFocusIndicatorClick = (event: React.MouseEvent, id: string) => {
    event.stopPropagation();

    // Guardar cambios si hay una nota en edición
    if (editingNoteId === id) {
      handleUpdateNoteSubmit();
    }

    setFocusedNoteId(null);
    setEditingNoteId(null);
  };

  return (
    <div className="groups-layout">
      <UserGroupSidebar
        groups={userGroups || []}
        activeGroup={selectedGroup?.id || ''}
        onGroupSelect={selectGroup}
        onEditGroupName={handleEditGroupName}
        onEditGroupDescription={handleEditGroupDescription}
      />

      <div className="overlay"></div>

      <div className="groups-main">
        <IncomingInvitations
          items={invitations.incoming}
          busy={invitations.busy}
          error={invitations.error}
          onAnswer={invitations.answer}
        />

        {groupsLoading && (
          <p role="status" aria-label="Carga de grupos">
            Cargando grupos...
          </p>
        )}
        {groupsError && (
          <div role="alert">
            <p>{groupsError}</p>
            <button
              type="button"
              aria-label="Reintentar grupos"
              onClick={() => void fetchUserGroups()}
            >
              Reintentar
            </button>
          </div>
        )}
        {!groupsLoading && !groupsError && userGroups.length === 0 && (
          <p>No hay grupos para mostrar</p>
        )}
        {notesLoading && (
          <p role="status" aria-label="Carga de notas del grupo">
            Cargando notas del grupo...
          </p>
        )}
        {notesError && (
          <div role="alert">
            <p>{notesError}</p>
            <button
              type="button"
              aria-label="Reintentar notas del grupo"
              onClick={() => {
                if (selectedGroup) void fetchGroupNotes(selectedGroup.id);
              }}
            >
              Reintentar
            </button>
          </div>
        )}

        {selectedGroup ? (
          <>
            <div className="group-header">
              <div>
                <h1>{selectedGroup.name}</h1>
                {selectedGroup.description && <p>{selectedGroup.description}</p>}
              </div>

              <div className="group-actions" style={{ display: 'flex' }}>
                {isOwnerOrAdmin && (
                  <button className="add-member-btn" onClick={() => setShowAddMemberModal(true)}>
                    Invitar miembro
                  </button>
                )}
              </div>
            </div>

            <GroupOwnershipControls
              key={selectedGroup.id}
              groupId={selectedGroup.id}
              isOwner={selectedGroup.is_owner === true}
              members={selectedGroup.members || []}
              target={transferTarget}
              onTarget={setTransferTarget}
              afterChange={() => refreshGroupState(selectedGroup.id)}
            />

            <GroupTabs activeTab={activeTab} onTabChange={setActiveTab} />

            {activeTab === 'notes' ? (
              <>
                <div style={{ marginBottom: '20px' }}>
                  <CreateGroupNoteForm
                    newNote={newNote}
                    isLoading={loading}
                    setNewNote={setNewNote}
                    handleCreateNote={createGroupNote}
                    handleImageUpload={handleGroupImageUpload}
                    autoResizeTextarea={autoResizeTextarea}
                  />
                </div>

                {((!notesLoading && !notesError) || groupNotes.length > 0) && (
                  <GroupNotesGrid
                    notes={groupNotes || []}
                    currentUserId={user?.id || ''}
                    isOwnerOrAdmin={isOwnerOrAdmin}
                    editingNote={editingNote}
                    focusedNoteId={focusedNoteId}
                    onEditNote={handleEditNote}
                    onDeleteNote={handleDeleteNote}
                    handleTogglePin={handleTogglePinNote}
                    handleToggleMark={handleToggleMarkNote}
                    handleNoteChange={handleNoteChange}
                    updateGroupNote={updateGroupNote}
                    saveGroupNote={saveGroupNote}
                    handleFocus={handleFocusNote}
                    handleFocusIndicatorClick={handleFocusIndicatorClick}
                    handleKeyDown={handleKeyDown}
                    insertList={insertList}
                    autoResizeTextarea={autoResizeTextarea}
                    handleImageUpload={handleNoteImageUpload}
                    handleDeleteImage={handleDeleteNoteImage}
                    handleExportNote={handleExportNote}
                  />
                )}
              </>
            ) : (
              <GroupOfMembersList
                invitations={invitations.managed}
                onRevokeInvitation={invitations.revoke}
                invitationBusy={invitations.busy}
                members={selectedGroup.members || []}
                currentUserId={user?.id || ''}
                isOwnerOrAdmin={isOwnerOrAdmin}
                onTransferOwnership={setTransferTarget}
                onRemoveMember={handleRemoveMember}
                onEditPermissions={handleEditPermissions}
              />
            )}
          </>
        ) : (
          <div className="no-group-selected">
            <h2>Selecciona un grupo o crea uno nuevo</h2>
            <button
              className="create-group-btn large"
              onClick={() => setShowCreateGroupModal(true)}
            >
              + Crear Nuevo Grupo
            </button>
          </div>
        )}
      </div>

      {/* Modales */}
      {showCreateGroupModal && (
        <CreateGroupModal
          newUserGroup={newUserGroup}
          setUserNewGroup={setUserNewGroup}
          onClose={() => setShowCreateGroupModal(false)}
          onCreateGroup={createGroup}
        />
      )}
      {showAddMemberModal && (
        <AddMemberModal
          groupId={selectedGroup?.id}
          onClose={() => setShowAddMemberModal(false)}
          onAddMember={handleAddMember}
        />
      )}

      {/* Modal para editar el grupo (nombre y descripción) */}
      {(showRenameModal || showDescriptionModal) && (
        <div className="modal-overlay">
          <div className="modal-content">
            <h2>Editar grupo</h2>
            <div className="form-group">
              <label htmlFor="group-name-edit">Nombre del grupo</label>
              <input
                id="group-name-edit"
                type="text"
                value={newGroupName}
                onChange={e => setNewGroupName(e.target.value)}
                placeholder="Nombre del grupo"
                className="form-control"
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="group-description-edit">Descripción (opcional)</label>
              <textarea
                id="group-description-edit"
                value={newGroupDescription}
                onChange={e => setNewGroupDescription(e.target.value)}
                placeholder="Descripción del grupo"
                className="form-control"
                rows={4}
              />
            </div>
            <div className="modal-actions">
              <button
                className="cancel-btn"
                onClick={() => {
                  setShowRenameModal(false);
                  setShowDescriptionModal(false);
                }}
              >
                Cancelar
              </button>
              <button
                className="confirm-btn"
                onClick={() => {
                  handleRenameGroup();
                  handleUpdateGroupDescription();
                  setShowRenameModal(false);
                  setShowDescriptionModal(false);
                }}
                disabled={!newGroupName.trim()}
              >
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Groups;
