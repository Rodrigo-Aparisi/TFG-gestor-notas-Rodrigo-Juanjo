import { useEffect, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent } from 'react';
import toast, { ToastBar, type Toast } from 'react-hot-toast';

type Axis = 'x' | 'y';
/** Antes de esto es un toque con el pulso temblón, no un gesto. */
const SLOP = 10;
/** Lo que hay que arrastrar para que se vaya; hacia arriba está el borde y hay menos sitio. */
const FAR = { x: 60, y: 30 };

/** Un aviso que se quita deslizándolo a un lado o hacia arriba, con el dedo o con el ratón. */
export function SwipeToast({ item }: { item: Toast }) {
  const press = useRef<{ pointer: number; x: number; y: number }>();
  /** Hacia dónde va el gesto; sin él, esta pulsación aún puede ser un clic en su botón. */
  const axis = useRef<Axis>();
  const [moved, setMoved] = useState(0);
  const [held, setHeld] = useState(false);
  const [gone, setGone] = useState(false);

  // Un aviso con el mismo id puede volver mientras el anterior se va: tiene que verse.
  useEffect(() => {
    if (!item.visible) return;
    setGone(false);
    setMoved(0);
  }, [item.visible]);

  const distance = (event: PointerEvent) => {
    const { x, y } = press.current!;
    // Hacia abajo no se va: ahí está la página.
    return axis.current === 'x' ? event.clientX - x : Math.min(0, event.clientY - y);
  };
  const mine = (event: PointerEvent) => press.current?.pointer === event.pointerId;
  const back = () => {
    press.current = undefined;
    setHeld(false);
    setMoved(0);
  };

  return (
    <div
      className="swipe-toast"
      data-held={held || undefined}
      style={{
        transform: moved
          ? `translate${axis.current === 'x' ? 'X' : 'Y'}(${gone ? moved * 2 : moved}px)`
          : undefined,
        opacity: gone ? 0 : undefined,
      }}
      onPointerDown={event => {
        if (event.button !== 0 || press.current || gone) return;
        press.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
        axis.current = undefined;
      }}
      onPointerMove={event => {
        if (!mine(event)) return;
        if (!axis.current) {
          const across = Math.abs(event.clientX - press.current!.x);
          const along = Math.abs(event.clientY - press.current!.y);
          if (Math.max(across, along) < SLOP) return;
          axis.current = across >= along ? 'x' : 'y';
          // Desde aquí sigue al dedo aunque se salga. Antes no: se comería el clic del botón.
          event.currentTarget.setPointerCapture(event.pointerId);
          setHeld(true);
        }
        setMoved(distance(event));
      }}
      onPointerUp={event => {
        if (!mine(event)) return;
        if (!axis.current || Math.abs(distance(event)) < FAR[axis.current]) return back();
        press.current = undefined;
        setHeld(false);
        setGone(true);
        toast.dismiss(item.id);
      }}
      onPointerCancel={event => {
        if (mine(event)) back();
      }}
      onPointerLeave={event => {
        // Sin gesto en marcha nadie avisará de que se ha soltado fuera.
        if (mine(event) && !axis.current) back();
      }}
      onClickCapture={(event: MouseEvent) => {
        // Soltar encima del botón después de arrastrar no es pulsarlo (con el teclado, detail es 0).
        if (axis.current && event.detail !== 0) {
          event.preventDefault();
          event.stopPropagation();
        }
        axis.current = undefined;
      }}
    >
      <ToastBar toast={item} position={item.position ?? 'top-center'} />
    </div>
  );
}
