import React from 'react';
import { FaEdit } from 'react-icons/fa';
import { Group } from '../../types';
import { GroupListItem } from '../Notes/GroupListItem';

interface UserGroupSidebarProps {
  canEditGroup?: (id: string) => boolean;
  // Groups.tsx le pasa UserGroup, que no tiene color ni noteIds.
  groups: Pick<Group, 'id' | 'name' | 'isDefault'>[];
  activeGroup: string;
  onGroupSelect: (groupId: string) => void;
  onEditGroup: (groupId: string) => void;
  /** Ya se sabe qué grupos hay: si no hay ninguno, se dice. */
  loaded: boolean;
}

const UserGroupSidebar: React.FC<UserGroupSidebarProps> = ({
  groups,
  canEditGroup,
  activeGroup,
  onGroupSelect,
  onEditGroup,
  loaded,
}) => (
  <div className="notes-sidebar">
    <h2 className="sidebar-title">
      <button type="button" onClick={() => onGroupSelect('')}>
        Mis Grupos
      </button>
    </h2>
    <ul className="group-list" aria-label="Grupos">
      {groups
        .filter(group => !group.isDefault && group.id !== 'trash')
        .map(group => (
          <GroupListItem
            key={group.id}
            name={group.name}
            active={activeGroup === group.id}
            onSelect={() => onGroupSelect(group.id)}
          >
            {canEditGroup?.(group.id) && (
              <button
                type="button"
                className="action-menu-button"
                onClick={() => onEditGroup(group.id)}
                title="Editar grupo"
                aria-label={`Editar grupo ${group.name}`}
              >
                <FaEdit />
              </button>
            )}
          </GroupListItem>
        ))}
      {loaded && groups.length === 0 && (
        <li className="group-list-empty quiet-text">No hay grupos para mostrar</li>
      )}
    </ul>
  </div>
);

export default UserGroupSidebar;
