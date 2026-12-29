import { useLayerFocus } from '../hooks/useUIEffects';
import { getFriendlyErrorMessage } from '../utils/errorMessages';
import { OfflineStrip } from '../components/Phone/OfflineStrip';
import { useBackOnline, useOffline } from '../hooks/usePhone';
import { useGroupInvitations } from '../hooks/useGroupInvitations';
import { IncomingInvitations } from '../components/UserGroups/IncomingInvitations';
import { attachments, attachmentMessage } from '../services/attachments';
import { imageRemoved } from '../services/noteImages';
import { isSessionClosedError, tokenStore } from '../services/tokenStore';
import { confirmDialog } from '../utils/confirmDialog';
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import '../styles/groups.css';
import { useAuth } from '../contexts/AuthContext';
import { LocalIcon } from '../components/LocalIcon';
import { useHeldOrder } from '../hooks/useHeldOrder';
import { useOpenedNote } from '../hooks/useOpenedNote';
import { useOpenNote } from '../hooks/useOpenNote';
import { useUserGroups } from '../hooks/useUserGroups';
import { GroupNote } from '../types';
import GroupList from '../components/UserGroups/GroupList';
import SharedNotes from '../components/Notes/SharedNotes';
import GroupNotesGrid from '../components/UserGroups/GroupNotesGrid';
import NotesSkeleton from '../components/Notes/NotesSkeleton';
import GroupOfMembersList from '../components/UserGroups/GroupOfMembersList';
import CreateGroupModal from '../components/UserGroups/CreateGroupModal';
import AddMemberModal from '../components/UserGroups/AddMemberModal';
import GroupEditor from '../components/UserGroups/GroupEditor';
import { GroupOwnershipControls } from '../components/UserGroups/GroupOwnershipControls';
import { ProposalsStrip } from '../components/Proposals/ProposalsStrip';
import GroupTabs from '../components/UserGroups/GroupTabs';
import api from '../services/api';
import { cancelPrint, exportAsPDF } from '../utils/exportHelpers';
import { noteAsText, noteTitle } from '../utils/noteTitle';

const blankGroupNote = (id: string): GroupNote => ({
  id,
  title: '',
  content: '',
  user_id: '',
  created_by_username: '',
  group_id: '',
  is_pinned: false,
  is_marked: false,
  color: null,
  created_at: '',
  updated_at: '',
});

const Groups: React.FC = () => {
  /** El grupo abierto lo dice la dirección; sin él, se ve la portada. */
  const groupId = new URLSearchParams(useLocation().search).get('group');
  const navigate = useNavigate();
  const { user } = useAuth();
  const offline = useOffline();
  const {
    userGroups = [],
    selectedGroup: chosen,
    groupNotes = [],
    groupsLoading,
    groupsError,
    notesLoading,
    notesError,
    fetchGroupNotes,
    newUserGroup,
    showCreateGroupModal,
    showAddMemberModal,
    createGroup,
    addGroupMember,
    fetchUserGroups,
    removeGroupMember,
    refreshGroupState,
    deleteGroupNote,
    selectGroup,
    togglePinGroupNote,
    setUserNewGroup,
    setShowCreateGroupModal,
    setShowAddMemberModal,
    drafts,
    showSaved,
    closing,
    handleAddImage,
  } = useUserGroups();
  const selectedGroup = chosen && chosen.id === groupId ? chosen : null;
  const current = useRef({ group: selectedGroup, notes: groupNotes, live: true });
  current.current = { group: selectedGroup, notes: groupNotes, live: true };
  useEffect(() => {
    current.current.live = true;
    return () => {
      current.current.live = false;
    };
  }, []);
  useEffect(() => () => cancelPrint(), [selectedGroup?.id]);

  const asked = useRef<string | null>(null);
  const entered = useRef<string | null>(null);
  useEffect(() => {
    if (groupsLoading || groupsError) return;
    if (asked.current !== groupId) {
      asked.current = groupId;
      entered.current = null;
      void selectGroup(groupId);
      // Quien lo elige ya ha avisado de que no existe.
      if (groupId && !userGroups.some(group => group.id === groupId))
        navigate('/groups', { replace: true });
    } else if (selectedGroup) {
      entered.current = selectedGroup.id;
    } else if (groupId && entered.current === groupId) {
      // He salido, me han retirado o ya no existe.
      navigate('/groups', { replace: true });
    }
  }, [groupId, selectedGroup, userGroups, selectGroup, navigate, groupsLoading, groupsError]);

  // Al entrar o salir de un grupo desaparece el enlace pulsado: el foco va al título nuevo.
  const heading = useRef<HTMLHeadingElement>(null);
  const place = groupId ? (selectedGroup?.id ?? null) : '';
  const placed = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (place === null || placed.current === place) return;
    if (placed.current !== null && document.activeElement === document.body)
      heading.current?.focus();
    placed.current = place;
  }, [place]);

  // La nota abierta es del grupo elegido: sin grupo no hay nota que enseñar.
  const openNote = useOpenNote();
  const opened = useOpenedNote({
    openNote: groupId ? openNote : { ...openNote, id: null },
    idOf: drafts.idOf,
    notes: selectedGroup ? groupNotes : [],
    blank: blankGroupNote,
    ready: !!selectedGroup && !groupsError && !notesLoading && !notesError,
  });
  const shownNotes = useHeldOrder(
    groupNotes,
    groupNotes,
    !!opened && !notesLoading,
    selectedGroup?.id ?? '',
    true
  );

  const [transferRequest, setTransferRequest] = useState(0);
  const [transferTarget, setTransferTarget] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'notes' | 'members'>('notes');
  // Antes de pintar el grupo: con useEffect, un toque rápido en "Miembros" se perdía.
  useLayoutEffect(() => {
    setTransferTarget(null);
    setActiveTab('notes');
  }, [selectedGroup?.id]);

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

  useBackOnline(() => {
    void fetchUserGroups();
    invitations.reload();
    if (selectedGroup) void fetchGroupNotes(selectedGroup.id);
  });

  const handleCreateGroup = async () => {
    const id = await createGroup();
    if (id && current.current.live) navigate(`/groups?group=${encodeURIComponent(id)}`);
    return !!id;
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
      message:
        'Se borra para todo el grupo y para siempre, con su historial. Las notas de grupo no pasan por la papelera.',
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

  const handleTogglePinNote = async (noteId: string) => {
    if (selectedGroup) {
      await togglePinGroupNote(selectedGroup.id, noteId);
    }
  };

  const handleDeleteNoteImage = async (noteId: string, attachmentId: string) => {
    if (!selectedGroup) return;
    try {
      await attachments.remove(
        { kind: 'group', groupId: selectedGroup.id, id: noteId },
        attachmentId
      );
      imageRemoved(noteId, attachmentId);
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

  const handleExportNote = (format: string, noteId?: string) => {
    if (!noteId) return;

    const saved = groupNotes.find(n => n.id === noteId);
    if (!saved) return;

    // Lo que se ve, también si aún no se ha guardado
    const note = {
      ...saved,
      title: drafts.valueOf(saved, 'title'),
      content: drafts.valueOf(saved, 'content'),
    };

    let content = '';
    let filename = '';
    let mimeType = '';

    switch (format) {
      case 'txt':
        content = noteAsText(note);
        filename = `${noteTitle(note)}.txt`;
        mimeType = 'text/plain';
        break;
      case 'pdf':
        void exportAsPDF(note.title, note.content || '', {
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
      <div className="groups-main">
        {groupId ? (
          <>
            <Link to="/groups" className="back-link">
              <LocalIcon className="fas fa-chevron-left" />
              Volver a Compartido
            </Link>
            {!selectedGroup && <h1 className="sr-only">Compartido</h1>}
          </>
        ) : (
          <>
            <h1 ref={heading} tabIndex={-1} className="shared-title">
              Compartido
            </h1>
            <div hidden={offline}>
              <IncomingInvitations
                // Una aceptada solo cuenta mientras sigues en el grupo.
                items={invitations.incoming.filter(
                  i => i.state !== 'aceptada' || userGroups.some(g => g.id === i.group_id)
                )}
                busy={invitations.busy}
                error={invitations.error}
                onAnswer={invitations.answer}
              />
            </div>
          </>
        )}

        {groupsLoading && (
          <p role="status" className="sr-only" aria-label="Carga de grupos">
            Cargando grupos...
          </p>
        )}
        <OfflineStrip
          title="Compartido necesita conexión"
          detail="Ahí escriben más personas, y sin conexión verías algo que quizá ya no es así."
        />
        {groupsError && !offline && (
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
        {selectedGroup && notesLoading && (
          <p role="status" className="sr-only" aria-label="Carga de notas del grupo">
            Cargando notas del grupo...
          </p>
        )}
        {selectedGroup && notesError && !offline && (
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

        {selectedGroup && (
          <>
            <div className="group-header">
              <div>
                <h1 ref={heading} tabIndex={-1}>
                  {selectedGroup.name}
                </h1>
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
                <ProposalsStrip group={selectedGroup.id} />
                <div className="create-note-area">
                  <button
                    type="button"
                    className="new-note-button btn-primary"
                    onClick={openNote.create}
                  >
                    Nueva nota del grupo
                  </button>
                </div>

                {notesLoading && groupNotes.length === 0 && <NotesSkeleton />}
                {((!notesLoading && !notesError) || groupNotes.length > 0) && (
                  <GroupNotesGrid
                    notes={shownNotes}
                    onOpen={openNote.open}
                    onDelete={id => void handleDeleteNote(id)}
                    onTogglePin={id => void handleTogglePinNote(id)}
                    onExport={handleExportNote}
                  />
                )}
              </>
            ) : (
              <GroupOfMembersList
                invitations={invitations.managed}
                onRevokeInvitation={invitations.revoke}
                invitationBusy={invitations.busy}
                invitationError={invitations.error}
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
        )}
        {!groupId && (
          <>
            <div className="shared-part" hidden={offline}>
              <div className="shared-part-title">
                <h2>Grupos</h2>
                <button
                  type="button"
                  className="create-group-btn btn-primary"
                  onClick={() => setShowCreateGroupModal(true)}
                >
                  Crear grupo
                </button>
              </div>
              <GroupList
                groups={userGroups}
                canEditGroup={canEditGroup}
                onEditGroup={handleEditGroup}
                loaded={!groupsLoading && !groupsError}
              />
            </div>
            <SharedNotes offline={offline} />
          </>
        )}
      </div>

      {selectedGroup && opened && openNote.key && (
        <GroupEditor
          note={opened}
          editorKey={openNote.key}
          groupName={selectedGroup.name}
          members={selectedGroup.members}
          drafts={drafts}
          closing={closing}
          onClose={openNote.close}
          onAddImage={handleAddImage}
          onDeleteImage={handleDeleteNoteImage}
          onTogglePin={id => void handleTogglePinNote(id)}
          onRestored={showSaved}
          onExport={handleExportNote}
          onDelete={id => void handleDeleteNote(id)}
        />
      )}

      {/* Modales */}
      {showCreateGroupModal && (
        <CreateGroupModal
          newUserGroup={newUserGroup}
          setUserNewGroup={setUserNewGroup}
          onClose={() => setShowCreateGroupModal(false)}
          onCreateGroup={handleCreateGroup}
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
