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
  /** Dejarlo ahí siempre, aunque lo que la abrió siga en la página. */
  preferReturn?: boolean;
  /** En el móvil, una hoja desde abajo en vez de ocupar toda la pantalla. */
  sheet?: boolean;
  children: React.ReactNode;
}

/** El fondo oscuro de una ventana. Pulsarlo la cierra. */
export function DialogBackdrop({
  className = '',
  onClose,
  children,
}: {
  className?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const pressedOutside = useRef(false);
  return createPortal(
    <div
      className={`dialog-backdrop ${className}`.trim()}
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
      {children}
    </div>,
    document.body
  );
}

/** Ventana centrada sobre la página, que sigue detrás sin moverse. */
const Dialog: React.FC<DialogProps> = ({
  title,
  onClose,
  returnFocus,
  preferReturn,
  sheet,
  children,
}) => {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  useLayerFocus(panel, true, onClose, 1, returnFocus, { preferReturn });

  return (
    <DialogBackdrop className={sheet ? 'dialog-sheet' : ''} onClose={onClose}>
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
    </DialogBackdrop>
  );
};

export default Dialog;
