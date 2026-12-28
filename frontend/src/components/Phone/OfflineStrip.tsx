import React from 'react';
import { FaMobileAlt } from 'react-icons/fa';
import { useLocked, useOffline } from '../../hooks/usePhone';
import { REOPEN_APP } from '../../utils/errorMessages';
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
            <small>{locked ? REOPEN_APP : detail}</small>
          </span>
        </div>
      )}
    </div>
  );
}
