import { LocalIcon } from '../LocalIcon';
import React from 'react';
import { ActionMenu } from '../ActionMenu';
import { Group } from '../../types';
import { choosableFolders } from '../../utils/folders';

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
  const otherGroups = choosableFolders(groups).filter(group => group.id !== activeGroup);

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
          Nueva carpeta
        </button>

        {/* Menú desplegable para añadir a carpetas que ya existen */}
        {otherGroups.length > 0 && (
          <div className="bulk-dropdown">
            <ActionMenu
              label="Añadir a carpeta"
              icon={
                <>
                  <LocalIcon className="fas fa-folder-plus" /> Añadir a carpeta
                </>
              }
              items={otherGroups.map(group => ({
                label: group.name,
                onSelect: () => onAddToGroup(group.id),
              }))}
            />
          </div>
        )}

        {/* Sacar de la carpeta que se está viendo */}
        {!['main', 'trash', 'inbox'].includes(activeGroup) && (
          <button
            className="remove-from-group-button"
            onClick={() => onRemoveFromGroup(activeGroup)}
            title="Quitar de esta carpeta"
          >
            <LocalIcon className="fas fa-folder-minus" />
            Quitar de la carpeta
          </button>
        )}

        <button
          className="bulk-delete-button btn-danger"
          onClick={onDeleteMarkedNotes}
          title="Eliminar notas seleccionadas"
        >
          <LocalIcon className="fas fa-trash" />
          Eliminar
        </button>
      </div>
    </div>
  );
};

export default BulkActionsMenu;
