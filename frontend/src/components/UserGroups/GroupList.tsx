import React from 'react';
import { FaEdit } from 'react-icons/fa';
import { Link } from 'react-router-dom';
import { UserGroup } from '../../types';

interface GroupListProps {
  groups: UserGroup[];
  canEditGroup: (id: string) => boolean;
  onEditGroup: (id: string) => void;
  /** Ya se sabe qué grupos hay: si no hay ninguno, se dice. */
  loaded: boolean;
}

/** Los grupos de los que formo parte, cada uno con su dirección. */
const GroupList: React.FC<GroupListProps> = ({ groups, canEditGroup, onEditGroup, loaded }) => {
  if (loaded && groups.length === 0)
    return (
      <p className="quiet-text">
        No hay grupos para mostrar. En un grupo puedes compartir notas con otras personas.
      </p>
    );
  return (
    <ul className="group-cards" aria-label="Grupos">
      {groups.map(({ id, name, description, members = [] }) => (
        <li key={id} className="group-card">
          <div className="group-card-text">
            <Link to={`/groups?group=${encodeURIComponent(id)}`}>{name}</Link>
            {description && <p>{description}</p>}
            <p className="quiet-text">
              {members.length} {members.length === 1 ? 'miembro' : 'miembros'}
            </p>
          </div>
          {canEditGroup(id) && (
            <button
              type="button"
              className="action-menu-button"
              onClick={() => onEditGroup(id)}
              title="Editar grupo"
              aria-label={`Editar grupo ${name}`}
            >
              <FaEdit />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
};

export default GroupList;
