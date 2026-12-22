import React from 'react';
import { Group } from '../../types';
import { ActionMenu, ActionMenuItem } from '../ActionMenu';
import { GroupListItem } from './GroupListItem';

interface GroupSidebarProps {
  /** Ya se sabe qué grupos hay: si no hay ninguno, se dice. */
  loaded?: boolean;
  children?: React.ReactNode;
  groups: Group[];
  activeGroup: string;
  onGroupSelect: (groupId: string) => void;
  onDeleteGroup: (groupId: string) => void;
  // Trash.tsx no los pasa.
  onMoveGroup?: (groupId: string, direction: 'up' | 'down') => void;
  onEditGroup?: (group: Group) => void;
}

const GroupSidebar: React.FC<GroupSidebarProps> = ({
  loaded,
  children,
  groups,
  activeGroup,
  onGroupSelect,
  onDeleteGroup,
  onMoveGroup,
  onEditGroup,
}) => {
  const own = groups.filter(group => !group.isDefault && group.id !== 'trash');

  const actions = (group: Group, index: number): ActionMenuItem[] => [
    ...(onEditGroup ? [{ label: 'Editar grupo', onSelect: () => onEditGroup(group) }] : []),
    ...(onMoveGroup && index > 0
      ? [{ label: 'Mover hacia arriba', onSelect: () => onMoveGroup(group.id, 'up') }]
      : []),
    ...(onMoveGroup && index < own.length - 1
      ? [{ label: 'Mover hacia abajo', onSelect: () => onMoveGroup(group.id, 'down') }]
      : []),
    { label: 'Eliminar grupo', danger: true, onSelect: () => onDeleteGroup(group.id) },
  ];

  return (
    <div className="notes-sidebar">
      {children}
      <ul className="group-list" aria-label="Grupos de notas">
        <GroupListItem
          name="Todas las notas"
          dot="group-color-main"
          active={activeGroup === 'main'}
          onSelect={() => onGroupSelect('main')}
        />
        {own.map((group, index) => (
          <GroupListItem
            key={group.id}
            name={group.name}
            color={group.color}
            active={activeGroup === group.id}
            onSelect={() => onGroupSelect(group.id)}
          >
            <ActionMenu label={`Acciones de ${group.name}`} items={actions(group, index)} />
          </GroupListItem>
        ))}
        <GroupListItem
          name="Papelera"
          dot="group-color-trash"
          active={activeGroup === 'trash'}
          onSelect={() => onGroupSelect('trash')}
        />
        {loaded && own.length === 0 && (
          <li className="group-list-empty quiet-text">No hay grupos personales</li>
        )}
      </ul>
    </div>
  );
};

export default GroupSidebar;
