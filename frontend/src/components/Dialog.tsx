import React, { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useLayerFocus } from '../hooks/useUIEffects';
import { LocalIcon } from './LocalIcon';
import '../styles/dialog.css';

interface DialogProps {
  title: string;
  onClose: () => void;
  /** Dónde dejar el foco al cerrar si lo que abrió la ventana ya no está. */
  returnFocus?: () => HTMLElement | null;
  children: React.ReactNode;
}

/** Ventana centrada sobre la página, que sigue detrás sin moverse. */
const Dialog: React.FC<DialogProps> = ({ title, onClose, returnFocus, children }) => {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const pressedOutside = useRef(false);
  useLayerFocus(panel, true, onClose, 1, returnFocus);

  return createPortal(
    <div
      className="dialog-backdrop"
      onMouseDown={event => {
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onClick={event => {
        // En React, los clics de un portal llegan también a quien lo pinta
        event.stopPropagation();
        // Seleccionar texto y soltar fuera no es pulsar fuera
        if (event.target === event.currentTarget && pressedOutside.current) onClose();
      }}
    >
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={panel}
        tabIndex={-1}
      >
        <div className="dialog-header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="dialog-close" aria-label="Cerrar" onClick={onClose}>
            <LocalIcon className="fas fa-times" />
          </button>
        </div>
        <div className="dialog-body">{children}</div>
      </div>
    </div>,
    document.body
  );
};

export default Dialog;
