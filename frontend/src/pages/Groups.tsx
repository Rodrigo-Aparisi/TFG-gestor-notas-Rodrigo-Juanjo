import { useLayerFocus } from '../hooks/useUIEffects';
import { getFriendlyErrorMessage } from '../utils/errorMessages';
import { useGroupInvitations } from '../hooks/useGroupInvitations';
import { IncomingInvitations } from '../components/UserGroups/IncomingInvitations';
import { attachments, attachmentMessage } from '../services/attachments';
import { isSessionClosedError, tokenStore } from '../services/tokenStore';
import { confirmDialog } from '../utils/confirmDialog';
import React, { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import toast from 'react-hot-toast';
import '../styles/groups.css';
import { useAuth } from '../contexts/AuthContext';
import { useUserGroups } from '../hooks/useUserGroups';
import { GroupNote } from '../types';
import UserGroupSidebar from '../components/UserGroups/UserGroupSidebar';
import GroupNotesGrid from '../components/UserGroups/GroupNotesGrid';
import NotesSkeleton from '../components/Notes/NotesSkeleton';
import GroupOfMembersList from '../components/UserGroups/GroupOfMembersList';
import CreateGroupModal from '../components/UserGroups/CreateGroupModal';
import AddMemberModal from '../components/UserGroups/AddMemberModal';
import CreateGroupNoteForm from '../components/UserGroups/CreateGroupNoteForm';
import { GroupOwnershipControls } from '../components/UserGroups/GroupOwnershipControls';
import GroupTabs from '../components/UserGroups/GroupTabs';
import { useTextareaResize } from '../hooks/useTextareaResize';
import api from '../services/api';
import { cancelPrint, exportAsPDF } from '../utils/exportHelpers';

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
    setUserNewGroup,
    setShowCreateGroupModal,
    setShowAddMemberModal,
    setNewNote,
    setEditingNote,
  } = useUserGroups();
  const current = useRef({ group: selectedGroup, notes: groupNotes, live: true });
  current.current = { group: selectedGroup, notes: groupNotes, live: true };
  useEffect(() => {
    current.current.live = true;
    return () => {
      current.current.live = false;
    };
  }, []);
  useEffect(() => () => cancelPrint(), [selectedGroup?.id]);

  const entered = useRef(false);
  useEffect(() => {
    if (entered.current || groupsLoading || groupsError) return;
    entered.current = true;
    const id = new URLSearchParams(location.search).get('group');
    if (id) void selectGroup(id);
  }, [location.search, selectGroup, groupsLoading, groupsError]);

  const [transferRequest, setTransferRequest] = useState(0);
  const [transferTarget, setTransferTarget] = useState<string | null>(null);
  useEffect(() => setTransferTarget(null), [selectedGroup?.id]);

  const [activeTab, setActiveTab] = useState<'notes' | 'members'>('notes');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [focusedNoteId, setFocusedNoteId] = useState<string | null>(null);

  // Estados para los modales y campos de edición
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [savingGroup, setSavingGroup] = useState(false);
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
    if (!selectedGroup) return;
    const epoch = tokenStore.epoch();
    const accepted = await confirmDialog({
      title: 'Retirar miembro',
      message: '¿Confirmas la salida o retirada de este miembro?',
      confirmText: 'Retirar miembro',
      danger: true,
    });
    if (
      !accepted ||
      epoch !== tokenStore.epoch() ||
      !current.current.live ||
      current.current.group?.id !== selectedGroup.id ||
      !current.current.group?.members?.some(member => member.user_id === userId)
    )
      return;
    await removeGroupMember(selectedGroup.id, userId);
    await refreshGroupState(selectedGroup.id);
  };

  const handleDeleteNote = async (noteId: string) => {
    const epoch = tokenStore.epoch();
    const accepted = await confirmDialog({
      title: 'Eliminar nota',
      message: '¿Estás seguro de que deseas eliminar esta nota?',
      confirmText: 'Eliminar',
      danger: true,
    });
    if (
      accepted &&
      epoch === tokenStore.epoch() &&
      current.current.live &&
      current.current.group?.id === selectedGroup?.id &&
      current.current.notes.some(note => note.id === noteId)
    ) {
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
        await refreshGroupState(selectedGroup.id);
        toast.success('Permisos actualizados correctamente');
        return true;
      }
    } catch (error: unknown) {
      console.error('Error al actualizar permisos:');
      const message = getFriendlyErrorMessage(error, 'Error al actualizar permisos');
      toast.error(
        message.includes('own permissions') ? 'No puedes editar tus propios permisos' : message
      );
      return false;
    }
  };

  const canEditGroup = (id: string) =>
    userGroups
      .find(g => g.id === id)
      ?.members?.some(m => m.user_id === user?.id && (m.role === 'owner' || m.role === 'admin')) ===
    true;
  const handleEditGroup = (id: string) => {
    const group = userGroups.find(g => g.id === id);
    if (!group || !canEditGroup(id)) return;
    setEditingGroupId(id);
    setNewGroupName(group.name);
    setNewGroupDescription(group.description || '');
    setShowRenameModal(true);
  };
  const handleSaveGroup = async () => {
    if (!editingGroupId || !newGroupName.trim() || savingGroup) return;
    setSavingGroup(true);
    try {
      await api.put(`/user-groups/${editingGroupId}`, {
        name: newGroupName.trim(),
        description: newGroupDescription,
      });
      await refreshGroupState(editingGroupId);
      setShowRenameModal(false);
      toast.success('Grupo actualizado correctamente');
    } catch (error) {
      toast.error(getFriendlyErrorMessage(error, 'No se pudo actualizar el grupo'));
    } finally {
      setSavingGroup(false);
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

    if (focusedNoteId !== id) {
      setFocusedNoteId(id);
      setEditingNoteId(id);
      return;
    }

    // Guardar cambios si hay una nota en edición
    if (editingNoteId === id) {
      handleUpdateNoteSubmit();
    }

    setFocusedNoteId(null);
    setEditingNoteId(null);
  };

  const renameRef = useRef<HTMLDivElement>(null);
  const renameDraft = useRef({
    name: newGroupName,
    description: newGroupDescription,
    id: editingGroupId,
  });
  renameDraft.current = {
    name: newGroupName,
    description: newGroupDescription,
    id: editingGroupId,
  };
  const closeRename = async () => {
    const epoch = tokenStore.epoch();
    const asked = renameDraft.current;
    const original = userGroups.find(group => group.id === asked.id);
    if (
      original &&
      (asked.name !== original.name || asked.description !== (original.description ?? ''))
    ) {
      if (
        !(await confirmDialog({
          title: 'Descartar cambios',
          message: '¿Descartar los cambios del grupo? Se perderá lo que has escrito.',
          confirmText: 'Descartar',
          danger: true,
        }))
      )
        return;
    }
    if (
      !current.current.live ||
      epoch !== tokenStore.epoch() ||
      renameDraft.current.name !== asked.name ||
      renameDraft.current.description !== asked.description ||
      renameDraft.current.id !== asked.id
    )
      return;
    setShowRenameModal(false);
  };
  useLayerFocus(renameRef, showRenameModal, () => void closeRename());

  return (
    <div className="groups-layout">
      {!selectedGroup && <h1 className="sr-only">Grupos</h1>}
      <UserGroupSidebar
        groups={userGroups || []}
        activeGroup={selectedGroup?.id || ''}
        onGroupSelect={selectGroup}
        onEditGroup={handleEditGroup}
        canEditGroup={canEditGroup}
        loaded={!groupsLoading && !groupsError}
      />

      <div className="overlay"></div>

      <div className="groups-main">
        <button
          className="create-group-btn btn-primary"
          onClick={() => setShowCreateGroupModal(true)}
        >
          + Crear Nuevo Grupo
        </button>
        <IncomingInvitations
          // Una aceptada solo cuenta mientras sigues en el grupo.
          items={invitations.incoming.filter(
            i => i.state !== 'aceptada' || userGroups.some(g => g.id === i.group_id)
          )}
          busy={invitations.busy}
          error={invitations.error}
          onAnswer={invitations.answer}
        />

        {groupsLoading && (
          <p role="status" className="sr-only" aria-label="Carga de grupos">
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
        {notesLoading && (
          <p role="status" className="sr-only" aria-label="Carga de notas del grupo">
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

              <div className="group-actions">
                {isOwnerOrAdmin && (
                  <button className="add-member-btn" onClick={() => setShowAddMemberModal(true)}>
                    Invitar miembro
                  </button>
                )}
              </div>
              <GroupOwnershipControls
                key={selectedGroup.id}
                groupId={selectedGroup.id}
                isOwner={selectedGroup.is_owner === true}
                members={selectedGroup.members || []}
                transferRequest={transferRequest}
                target={transferTarget}
                onTarget={setTransferTarget}
                afterChange={ownExit => refreshGroupState(selectedGroup.id, ownExit)}
              />
            </div>

            <GroupTabs activeTab={activeTab} onTabChange={setActiveTab} />

            {activeTab === 'notes' ? (
              <>
                <div className="create-note-area">
                  <CreateGroupNoteForm
                    key={selectedGroup.id}
                    newNote={newNote}
                    isLoading={loading}
                    setNewNote={setNewNote}
                    handleCreateNote={createGroupNote}
                    handleImageUpload={handleGroupImageUpload}
                    autoResizeTextarea={autoResizeTextarea}
                  />
                </div>

                {notesLoading && groupNotes.length === 0 && <NotesSkeleton />}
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
                onTransferOwnership={id => {
                  setTransferTarget(id);
                  setTransferRequest(n => n + 1);
                }}
                onRemoveMember={handleRemoveMember}
                onEditPermissions={handleEditPermissions}
              />
            )}
          </>
        ) : (
          <div className="no-group-selected">
            <h2>Selecciona un grupo o crea uno nuevo</h2>
            <p>En un grupo puedes compartir notas con otras personas.</p>
            <button type="button" onClick={() => setShowCreateGroupModal(true)}>
              Crear grupo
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
      {showRenameModal && (
        <div className="modal-overlay">
          <div
            ref={renameRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="rename-group-title"
            tabIndex={-1}
            className="modal-content"
          >
            <h2 id="rename-group-title">Editar grupo</h2>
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
                disabled={savingGroup}
                onClick={() => void closeRename()}
              >
                Cancelar
              </button>
              <button
                className="btn-primary"
                onClick={() => void handleSaveGroup()}
                disabled={!newGroupName.trim() || savingGroup}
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
