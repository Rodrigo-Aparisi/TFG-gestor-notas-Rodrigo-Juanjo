import { LocalIcon } from '../LocalIcon';
import React from 'react';
import { ActionMenu } from '../ActionMenu';
import { Group } from '../../types';

interface BulkActionsMenuProps {
  markedNotes: string[];
  groups: Group[];
  activeGroup: string;
  onClear: () => void;
  onShowGroupModal: () => void;
  onDeleteMarkedNotes: () => void;
  onAddToGroup: (groupId: string) => void;
  onRemoveFromGroup: (groupId: string) => void;
}

const BulkActionsMenu: React.FC<BulkActionsMenuProps> = ({
  markedNotes,
  groups,
  activeGroup,
  onClear,
  onShowGroupModal,
  onDeleteMarkedNotes,
  onAddToGroup,
  onRemoveFromGroup,
}) => {
  if (markedNotes.length === 0) return null;

  // Filtrar grupos que no sean el grupo activo ni especiales
  const otherGroups = groups.filter(g => !g.isDefault && g.id !== 'trash' && g.id !== activeGroup);

  return (
    <div className="bulk-actions-menu visible">
      <div className="left-section">
        <span>
          {markedNotes.length}{' '}
          {markedNotes.length === 1 ? 'nota seleccionada' : 'notas seleccionadas'}
        </span>
        <button type="button" className="clear-marks-button" onClick={onClear}>
          Cancelar selección
        </button>
      </div>
      <div className="right-section">
        <button
          className="create-group-button"
          onClick={onShowGroupModal}
          disabled={markedNotes.length === 0}
        >
          <LocalIcon className="fas fa-layer-group" />
          Crear grupo
        </button>

        {/* Menú desplegable para añadir a grupos existentes */}
        {otherGroups.length > 0 && (
          <div className="bulk-dropdown">
            <ActionMenu
              label="Añadir a grupo"
              icon={
                <>
                  <LocalIcon className="fas fa-folder-plus" /> Añadir a grupo
                </>
              }
              items={otherGroups.map(group => ({
                label: group.name,
                onSelect: () => onAddToGroup(group.id),
              }))}
            />
          </div>
        )}

        {/* Opción para eliminar del grupo actual si estamos en un grupo */}
        {activeGroup !== 'main' && activeGroup !== 'trash' && (
          <button
            className="remove-from-group-button"
            onClick={() => onRemoveFromGroup(activeGroup)}
            title="Eliminar del grupo actual"
          >
            <LocalIcon className="fas fa-folder-minus" />
            Eliminar del grupo
          </button>
        )}

        <button
          className="bulk-delete-button btn-danger"
          onClick={onDeleteMarkedNotes}
          title="Eliminar notas seleccionadas"
        >
          <LocalIcon className="fas fa-trash" />
          Eliminar seleccionadas
        </button>
      </div>
    </div>
  );
};

export default BulkActionsMenu;
