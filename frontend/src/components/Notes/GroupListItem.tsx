import React from 'react';

interface GroupListItemProps {
  name: string;
  active: boolean;
  onSelect: () => void;
  /** Color que eligió el usuario para el grupo */
  color?: string;
  /** Clase del punto de los apartados fijos: todas las notas y papelera */
  dot?: string;
  /** Acciones del grupo, a la derecha del nombre */
  children?: React.ReactNode;
}

/** Un grupo de la lista lateral: un botón para abrirlo y, al lado, sus acciones. */
export function GroupListItem({
  name,
  active,
  onSelect,
  color,
  dot = '',
  children,
}: GroupListItemProps) {
  return (
    <li className={`group-item ${active ? 'active' : ''}`}>
      <button
        type="button"
        className="group-select"
        aria-current={active ? 'true' : undefined}
        onClick={onSelect}
      >
        {(color || dot) && (
          <span className={`group-color ${dot}`} style={color ? { backgroundColor: color } : {}} />
        )}
        <span className="group-name">{name}</span>
      </button>
      {children}
    </li>
  );
}
