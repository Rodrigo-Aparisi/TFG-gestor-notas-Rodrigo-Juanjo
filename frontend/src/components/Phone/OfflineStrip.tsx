import React from 'react';
import { FaMobileAlt } from 'react-icons/fa';
import { useLocked, useOffline } from '../../hooks/usePhone';
import { LOCKED } from './uploads';
import '../../styles/phone.css';

/** Lo que no se puede hacer sin conexión en una pantalla. Nada mientras la hay. */
export function OfflineStrip({
  title = 'Sin conexión',
  detail,
}: {
  title?: string;
  detail: string;
}) {
  const offline = useOffline();
  const locked = useLocked();
  return (
    <div role="status">
      {offline && (
        <div className="phone-strip">
          <FaMobileAlt aria-hidden="true" />
          <span>
            {locked ? LOCKED : title}
            <small>{locked ? 'Desbloquéalo y vuelve a abrir la app.' : detail}</small>
          </span>
        </div>
      )}
    </div>
  );
}
