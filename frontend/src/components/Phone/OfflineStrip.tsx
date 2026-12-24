import React from 'react';
import { FaMobileAlt } from 'react-icons/fa';
import { usePhone } from '../../hooks/usePhone';
import '../../styles/phone.css';

/** Lo que no se puede hacer sin conexión en una pantalla. Nada mientras la hay. */
export function OfflineStrip({
  title = 'Sin conexión',
  detail,
}: {
  title?: string;
  detail: string;
}) {
  const { mode, progress } = usePhone();
  const offline = mode === 'on' && progress?.reachable === false;
  return (
    <div role="status">
      {offline && (
        <div className="phone-strip">
          <FaMobileAlt aria-hidden="true" />
          <span>
            {title}
            <small>{detail}</small>
          </span>
        </div>
      )}
    </div>
  );
}
