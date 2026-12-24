import { useEffect, useRef } from 'react';
import type { MouseEvent, PointerEvent, TouchEvent } from 'react';

const HOLD = 450;

/**
 * Mantener pulsado un botón, o el botón derecho del ratón (y la tecla de menú), hace otra cosa que
 * pulsarlo. Devuelve lo que se le pone al botón, con su clic.
 */
export function useHold(onPress: () => void, onHold: () => void) {
  const timer = useRef<number>();
  /** Esta pulsación ya ha hecho lo suyo: al soltar no cuenta como un clic. */
  const held = useRef(false);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);

  const hold = () => {
    stop();
    if (held.current) return;
    held.current = true;
    onHold();
  };
  return {
    onPointerDown: (event: PointerEvent) => {
      stop();
      held.current = false;
      if (event.button === 0) timer.current = window.setTimeout(hold, HOLD);
    },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    // Al levantar el dedo, el navegador imita un clic donde esté: ya sería fuera de la hoja, y la cierra.
    onTouchEnd: (event: TouchEvent) => {
      if (held.current && event.cancelable) event.preventDefault();
    },
    onContextMenu: (event: MouseEvent) => {
      event.preventDefault();
      hold();
    },
    onClick: (event: MouseEvent) => {
      stop();
      const done = held.current;
      held.current = false;
      // Con el teclado no hay pulsación previa que descontar (detail es 0).
      if (!done || event.detail === 0) onPress();
    },
  };
}
